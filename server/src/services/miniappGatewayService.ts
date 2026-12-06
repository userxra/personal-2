import type {
  DocumentFile,
  MiniappInternetResponse,
  MiniappData,
  MiniappDocuments,
  MiniappFiles,
  MiniappDocumentScope,
  MiniappPermission,
  MiniappUsage,
  MiniappWallpaper,
  StorageInfo,
} from '../../../shared/types.js';
import * as folderRepo from '../data/folderRepo.js';
import * as documentRepo from '../data/documentRepo.js';
import * as repo from '../data/miniappRepo.js';
import * as users from '../data/userRepo.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import * as catalogRepo from '../data/miniappCatalogRepo.js';
import { logger } from '../lib/logger.js';
import { webRequest, WebRequestError } from '../lib/webRequest.js';
import { isKernelApp, isKernelPermission, isReservedAppId } from '../permissions.js';
import { notifyChange, type Ctx } from './context.js';
import { miniappUsage } from './activityService.js';
import { listDocuments as listOwnDocuments, openDocument, toDocument } from './documentService.js';
import { MAX_DEPTH } from './folderService.js';
import * as files from './miniappFileService.js';
import {
  deleteData,
  deleteWallpaper,
  getData,
  getState,
  isAllowed,
  isSystemApp,
  listWallpapers,
  MAX_JSON,
  MAX_WALLPAPERS,
  openWallpaper,
  openWallpaperFile,
  putData,
  requireAllowed,
  setConsent,
  setInstall,
  setWallpaper,
  uploadWallpaper,
  WALLPAPER_APP,
} from './miniappService.js';
import { catalog } from './miniappReviewService.js';

/**
 * Everything a miniapp can reach beyond its own data, each behind one permission. `appId` is the
 * app asking (the toolkit sends its own id; an app can't choose it). The owner must have the app
 * on their account. A reviewer trying an app in Review (`preview`) may read with whatever the
 * app asks for, before anything is granted, but never write.
 */
export interface Caller {
  appId: string;
  /** A reviewer's trial run (reads only). */
  preview: boolean;
}

/** Another app's data: a miniapp's, never a kernel app's. */
function requireMiniapp(otherId: string) {
  if (isReservedAppId(otherId))
    throw new AppError(403, 'MINIAPP_PERMISSION', 'Kernel apps are part of the site');
}

/**
 * The caller holds `permission`: a kernel app always (inside `requireAllowed`), a miniapp as
 * reviewed and allowed. A trial run in Review only reads.
 */
async function allow(ctx: Ctx, caller: Caller, permission: MiniappPermission, write = false) {
  if (caller.preview) {
    if (write)
      throw new AppError(403, 'MINIAPP_PREVIEW', 'A trial run in Review never changes anything');
    // Kernel permissions are tried only by an app already published as a system app.
    if (isKernelPermission(permission) && !isSystemApp((await catalog())[caller.appId]))
      throw new AppError(
        403,
        'MINIAPP_PERMISSION',
        'Kernel permissions are only for system apps, also in a trial run',
        { permission },
      );
    return;
  }
  await requireAllowed(ctx.userId, caller.appId, permission);
}

/** `account.profile` */
export async function profile(ctx: Ctx, caller: Caller) {
  await allow(ctx, caller, 'account.profile');
  const user = await users.findById(ctx.userId);
  if (!user) throw notFound('No such account');
  return { displayName: user.displayName, memberSince: user.createdAt };
}

/**
 * `system.apps`: what was reviewed, and what is on this account (ids; names are in the app), with
 * the approved version, what it asked for and was granted, what the owner allowed and picked,
 * whether it is a system app, and whether this account reviews apps.
 */
export async function apps(ctx: Ctx, caller: Caller, canReview: boolean) {
  await allow(ctx, caller, 'system.apps');
  const [reviewed, all] = await Promise.all([catalog(), repo.listApps(ctx.userId)]);
  const installed = all.filter((a) => !isReservedAppId(a.id));
  return {
    apps: [...new Set([...Object.keys(reviewed), ...installed.map((a) => a.id)])].map((id) => {
      const mine = installed.find((a) => a.id === id);
      const entry = reviewed[id];
      return {
        id,
        status: entry?.status ?? null,
        version: entry?.version ?? null,
        decidedVersion: entry?.decidedVersion ?? null,
        requested: entry?.requested ?? [],
        granted: entry?.granted ?? [],
        system: isSystemApp(entry),
        installed: !!mine?.enabled || isSystemApp(entry),
        hasData: !!mine?.hasData,
        updatedAt: mine?.updatedAt ?? null,
        onHome: !!mine?.onHome,
        consent: mine?.enabled ? (mine.consent ?? {}) : {},
        documentScope: mine?.enabled ? mine.documentScope : { folders: [], files: [] },
      };
    }),
    canReview,
  };
}

/** `system.usage.miniapps` */
export async function usage(
  ctx: Ctx,
  caller: Caller,
  from: string,
  to: string,
): Promise<MiniappUsage> {
  await allow(ctx, caller, 'system.usage.miniapps');
  return miniappUsage(ctx, from, to);
}

/** `kernel.appData`: another app's data. */
export async function readAppData(ctx: Ctx, caller: Caller, otherId: string): Promise<MiniappData> {
  await allow(ctx, caller, 'kernel.appData');
  requireMiniapp(otherId);
  return getData(ctx, otherId, true);
}

export async function writeAppData(
  ctx: Ctx,
  caller: Caller,
  otherId: string,
  data: unknown,
  rev: number | null,
) {
  await allow(ctx, caller, 'kernel.appData', true);
  requireMiniapp(otherId);
  return putData(ctx, otherId, data, rev);
}

// ---------------------------------------------------------------- app.files

/** `app.files`: the app's own files (Documents / AppData / <app id>). */
export async function listFiles(ctx: Ctx, caller: Caller): Promise<MiniappFiles> {
  await allow(ctx, caller, 'app.files');
  return files.listFiles(ctx, caller.appId);
}

/** Checked before an upload's bytes are read. */
export const checkFiles = (ctx: Ctx, caller: Caller, write: boolean) =>
  allow(ctx, caller, 'app.files', write);

export async function uploadFile(
  ctx: Ctx,
  caller: Caller,
  file: { buffer: Buffer; originalname: string; mimetype: string },
): Promise<DocumentFile> {
  await allow(ctx, caller, 'app.files', true);
  return files.uploadFile(ctx, caller.appId, file);
}

export async function openFile(
  ctx: Ctx,
  caller: Caller,
  fileId: string,
  which: 'file' | 'thumb',
  range?: { start: number; end?: number },
) {
  await allow(ctx, caller, 'app.files');
  return files.openFile(ctx, caller.appId, fileId, which, range);
}

export async function deleteFile(ctx: Ctx, caller: Caller, fileId: string): Promise<void> {
  await allow(ctx, caller, 'app.files', true);
  await files.deleteFile(ctx, caller.appId, fileId);
}

// ---------------------------------------------------------------- documents

/** At most this many folders and files can be picked for one app. */
export const MAX_PICKED = 100;

/**
 * The owner's own folders: not managed, and not inside a managed folder (Entries, AppData).
 * Those are each feature's own and never shown to an app.
 */
async function ownFolders(uid: string) {
  const all = await folderRepo.listAll(uid);
  const byId = new Map(all.map((f) => [f.id, f]));
  const managed = (f: folderRepo.FolderRecord) => {
    let at: folderRepo.FolderRecord | undefined = f;
    for (let depth = 0; at && depth <= MAX_DEPTH; depth++) {
      if (at.reservedFor) return true;
      at = at.parentId ? byId.get(at.parentId) : undefined;
    }
    return false;
  };
  return new Map(all.filter((f) => !managed(f)).map((f) => [f.id, f]));
}

/**
 * What the app may read: `all` (`documents.all`: every own file, read only) or `picked`
 * (`documents.read`: only the folders, with everything inside them, and the files the owner
 * picked for it in Settings). A reviewer's trial run reads nothing picked.
 */
async function documentAccess(ctx: Ctx, caller: Caller) {
  const own = await ownFolders(ctx.userId);
  if (!caller.preview && (await isAllowed(ctx.userId, caller.appId, 'documents.all')))
    return { scope: 'all' as const, own, folders: new Set<string>(), files: new Set<string>() };
  await allow(ctx, caller, 'documents.read');
  const picked = caller.preview ? null : (await repo.get(ctx.userId, caller.appId))?.documentScope;
  return {
    scope: 'picked' as const,
    own,
    folders: new Set((picked?.folders ?? []).filter((id) => own.has(id))),
    files: new Set(picked?.files ?? []),
  };
}

type Access = Awaited<ReturnType<typeof documentAccess>>;

/** The picked folder `folderId` is in (itself or an ancestor), or null. */
function pickedRoot(a: Access, folderId: string | null): string | null {
  for (let at = folderId, depth = 0; at && depth <= MAX_DEPTH; depth++) {
    if (a.folders.has(at)) return at;
    at = a.own.get(at)?.parentId ?? null;
  }
  return null;
}

const canSeeFolder = (a: Access, folderId: string | null) =>
  folderId === null
    ? true
    : a.own.has(folderId) && (a.scope === 'all' || pickedRoot(a, folderId) !== null);

const canSeeFile = (a: Access, file: { id: string; folderId: string | null }) =>
  (file.folderId === null || a.own.has(file.folderId)) &&
  (a.scope === 'all' || a.files.has(file.id) || pickedRoot(a, file.folderId) !== null);

const named = (f: { id: string; name: string }) => ({ id: f.id, name: f.name });
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/**
 * One folder of the owner's own Documents (null: the top level), read only. With `picked`, the
 * top level is what was picked, and the path stops at the picked folder.
 */
export async function listDocuments(
  ctx: Ctx,
  caller: Caller,
  folderId: string | null,
): Promise<MiniappDocuments> {
  const a = await documentAccess(ctx, caller);
  if (!canSeeFolder(a, folderId)) throw notFound('No such folder');
  if (a.scope === 'picked' && folderId === null) {
    const records = await documentRepo.getMany(ctx.userId, [...a.files]);
    return {
      scope: 'picked',
      folder: null,
      path: [],
      folders: [...a.folders].map((id) => named(a.own.get(id)!)).sort(byName),
      files: [...records.values()]
        .filter((r) => canSeeFile(a, r))
        .map(toDocument)
        .sort((x, y) => y.createdAt.localeCompare(x.createdAt)),
    };
  }
  const folder = folderId ? a.own.get(folderId)! : null;
  const { items } = await listOwnDocuments(ctx, { folderId: folderId ?? 'root', limit: 0 });
  const top = a.scope === 'picked' ? pickedRoot(a, folderId) : null;
  const path: { id: string; name: string }[] = [];
  if (folder && folder.id !== top)
    for (let at = folder.parentId ? a.own.get(folder.parentId) : undefined; at;) {
      path.unshift(named(at));
      if (at.id === top || path.length > MAX_DEPTH) break;
      at = at.parentId ? a.own.get(at.parentId) : undefined;
    }
  return {
    scope: a.scope,
    folder: folder ? named(folder) : null,
    path,
    folders: [...a.own.values()]
      .filter((f) => f.parentId === folderId)
      .map(named)
      .sort(byName),
    files: items,
  };
}

/** A file's bytes or thumbnail, only from what the app may read. */
export async function openDocumentFile(
  ctx: Ctx,
  caller: Caller,
  fileId: string,
  which: 'file' | 'thumb',
  range?: { start: number; end?: number },
) {
  const [a, file] = await Promise.all([
    documentAccess(ctx, caller),
    documentRepo.get(ctx.userId, fileId),
  ]);
  // Out of reach answers like missing, so ids can't be probed.
  if (!file || !canSeeFile(a, file)) throw notFound('No such file');
  return openDocument(ctx, fileId, which, range);
}

// ---------------------------------------------------------------- system.storage

/**
 * `system.storage`: what miniapps keep, never anything else (Documents' own files and entry
 * attachments stay out of the miniapps area). Sizes and counts only, never names or contents.
 * The app folders' file sizes (one folder list, one query per 30 folders) and one read per app
 * with data.
 */
export async function storageInfo(ctx: Ctx, caller: Caller): Promise<StorageInfo> {
  await allow(ctx, caller, 'system.storage');
  const uid = ctx.userId;
  const [appFiles, installed] = await Promise.all([files.usageByApp(uid), repo.listApps(uid)]);
  const withData = installed.filter((a) => a.hasData);
  const records = await Promise.all(withData.map((a) => repo.get(uid, a.id)));
  const dataBytes = new Map(
    records
      .filter((r): r is repo.MiniappRecord => !!r)
      .map((r) => [r.id, Buffer.byteLength(r.json ?? '')]),
  );
  const ids = new Set([...installed.map((a) => a.id), ...appFiles.keys()]);
  const apps = [...ids]
    .map((id) => ({
      id,
      dataBytes: dataBytes.get(id) ?? 0,
      fileBytes: appFiles.get(id)?.bytes ?? 0,
      files: appFiles.get(id)?.files ?? 0,
    }))
    .sort((a, b) => b.dataBytes + b.fileBytes - (a.dataBytes + a.fileBytes));
  const total = { dataBytes: 0, fileBytes: 0, files: 0 };
  for (const a of apps) {
    total.dataBytes += a.dataBytes;
    total.fileBytes += a.fileBytes;
    total.files += a.files;
  }
  return {
    total,
    apps,
    limits: { ...files.LIMITS, wallpapers: MAX_WALLPAPERS, dataBytes: MAX_JSON },
  };
}

// ---------------------------------------------------------------- kernel.apps

/**
 * Another miniapp: never the calling app itself, and never a kernel app (part of the framework,
 * not something an app manages).
 */
function requireOther(caller: Caller, otherId: string) {
  if (otherId === caller.appId)
    throw new AppError(403, 'MINIAPP_PERMISSION', 'An app can only manage other miniapps');
  if (isReservedAppId(otherId))
    throw new AppError(403, 'MINIAPP_PERMISSION', 'Kernel apps are part of the site');
}

/**
 * `kernel.apps`: put another app on the screen or take it off (system apps stay), and show its
 * widget on Home or not.
 */
export async function installApp(
  ctx: Ctx,
  caller: Caller,
  otherId: string,
  patch: { enabled?: boolean; onHome?: boolean },
) {
  await allow(ctx, caller, 'kernel.apps', true);
  requireOther(caller, otherId);
  await setInstall(ctx, otherId, patch);
}

/** `kernel.apps`: delete another app's saved data and files. */
export async function clearApp(ctx: Ctx, caller: Caller, otherId: string) {
  await allow(ctx, caller, 'kernel.apps', true);
  requireOther(caller, otherId);
  if (otherId === WALLPAPER_APP)
    throw new AppError(
      403,
      'MINIAPP_PERMISSION',
      'The wallpaper’s pictures are deleted one by one',
    );
  await deleteData(ctx, otherId);
}

// ---------------------------------------------------------------- kernel.permissions

/** `kernel.permissions`: the owner's answer about another app's permissions (Settings). */
export async function setAppConsent(
  ctx: Ctx,
  caller: Caller,
  otherId: string,
  decisions: Partial<Record<MiniappPermission, boolean>>,
) {
  await allow(ctx, caller, 'kernel.permissions', true);
  requireOther(caller, otherId);
  return setConsent(ctx, otherId, decisions);
}

/**
 * `kernel.permissions`: the folders and files another app may read with `documents.read`.
 * Only the owner's own (never managed ones); picking anything allows `documents.read`, picking
 * nothing leaves the answer as it is.
 */
export async function setAppDocuments(
  ctx: Ctx,
  caller: Caller,
  otherId: string,
  scope: MiniappDocumentScope,
) {
  await allow(ctx, caller, 'kernel.permissions', true);
  requireOther(caller, otherId);
  const folders = [...new Set(scope.folders)];
  const fileIds = [...new Set(scope.files)];
  if (folders.length + fileIds.length > MAX_PICKED)
    throw badRequest(`Pick at most ${MAX_PICKED} folders and files`);
  const [own, records] = await Promise.all([
    ownFolders(ctx.userId),
    documentRepo.getMany(ctx.userId, fileIds),
  ]);
  for (const id of folders) if (!own.has(id)) throw notFound('No such folder');
  for (const id of fileIds) {
    const f = records.get(id);
    if (!f || (f.folderId !== null && !own.has(f.folderId))) throw notFound('No such file');
  }
  if (folders.length || fileIds.length) await setConsent(ctx, otherId, { 'documents.read': true });
  else {
    const install = await repo.get(ctx.userId, otherId);
    if (!install?.enabled)
      throw new AppError(403, 'MINIAPP_NOT_INSTALLED', 'This miniapp isn’t on your screen');
  }
  await repo.setDocumentScope(ctx.userId, otherId, { folders, files: fileIds });
  notifyChange(ctx, 'miniapp', otherId);
}

// ---------------------------------------------------------------- system.wallpaper

/** `system.wallpaper`: the screen's wallpaper and the owner's own pictures for it. */
export async function wallpapers(ctx: Ctx, caller: Caller) {
  await allow(ctx, caller, 'system.wallpaper');
  const [list, state] = await Promise.all([listWallpapers(ctx), getState(ctx)]);
  return { current: state.settings.wallpaper, ...list };
}

export async function setScreenWallpaper(ctx: Ctx, caller: Caller, wallpaper: MiniappWallpaper) {
  await allow(ctx, caller, 'system.wallpaper', true);
  return setWallpaper(ctx, wallpaper);
}

/** Checked before an upload's bytes are read. */
export const checkWallpaper = (ctx: Ctx, caller: Caller) =>
  allow(ctx, caller, 'system.wallpaper', true);

export async function addWallpaper(
  ctx: Ctx,
  caller: Caller,
  file: { buffer: Buffer; originalname: string; mimetype: string },
) {
  await allow(ctx, caller, 'system.wallpaper', true);
  return uploadWallpaper(ctx, file);
}

export async function removeWallpaper(ctx: Ctx, caller: Caller, id: string) {
  await allow(ctx, caller, 'system.wallpaper', true);
  return deleteWallpaper(ctx, id);
}

export async function openWallpaperPicture(
  ctx: Ctx,
  caller: Caller,
  id: string,
  which: 'file' | 'thumb',
) {
  await allow(ctx, caller, 'system.wallpaper');
  return openWallpaperFile(ctx, id, which);
}

export async function openLegacyWallpaper(ctx: Ctx, caller: Caller, version: string) {
  await allow(ctx, caller, 'system.wallpaper');
  return openWallpaper(ctx, version);
}

// ---------------------------------------------------------------- app.internet

/** Request headers an app may not set (the connection's, the site's identity, cookies). */
const FORBIDDEN_HEADER =
  /^(host|cookie|cookie2|connection|content-length|transfer-encoding|te|trailer|upgrade|keep-alive|expect|via|forwarded|origin|referer|user-agent|accept-encoding|proxy-.*|sec-.*|x-forwarded-.*|x-real-ip)$/i;

export interface InternetRequest {
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers: Record<string, string>;
  body?: string;
}

/**
 * `app.internet`: one HTTPS request for the app, to a host approved for it in Review (the
 * catalog's `hosts`), relayed by the server; the app's frame has no network of its own. The
 * answer comes back as text. Never in a reviewer's trial run, never for a kernel app (no host was
 * approved for one), never to an address that isn't public (`webRequest`).
 */
export async function internet(
  ctx: Ctx,
  caller: Caller,
  input: InternetRequest,
): Promise<MiniappInternetResponse> {
  if (caller.preview)
    throw new AppError(403, 'MINIAPP_PREVIEW', 'A trial run in Review doesn’t use the internet');
  if (isKernelApp(caller.appId))
    throw new AppError(403, 'MINIAPP_PERMISSION', 'Kernel apps don’t use the internet');
  await allow(ctx, caller, 'app.internet');
  const hosts = (await catalogRepo.get(caller.appId))?.hosts ?? [];

  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    throw badRequest('Not a web address');
  }
  if (url.protocol !== 'https:') throw badRequest('Only https addresses');
  if (url.username || url.password) throw badRequest('No credentials in the address');
  if (url.port && url.port !== '443') throw badRequest('Only the usual https port');
  const host = url.hostname.toLowerCase();
  if (!hosts.includes(host))
    throw new AppError(
      403,
      'MINIAPP_HOST',
      `This miniapp may not reach ${host.slice(0, 100)} (approved: ${hosts.join(', ') || 'none'})`,
      { host },
    );
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(input.headers)) {
    if (FORBIDDEN_HEADER.test(name)) throw badRequest(`The header “${name}” can’t be set`);
    headers[name.toLowerCase()] = value;
  }
  if (input.method === 'GET' && input.body !== undefined)
    throw badRequest('A GET request has no body');

  try {
    return await webRequest(url, { method: input.method, headers, body: input.body });
  } catch (err) {
    if (!(err instanceof WebRequestError)) throw err;
    // The address (and any key in it) is never logged: only the host and what went wrong.
    logger.warn({ appId: caller.appId, host, code: err.code }, 'miniapp internet request failed');
    throw new AppError(
      err.code === 'NOT_PUBLIC' ? 403 : 502,
      'MINIAPP_INTERNET',
      `${host} couldn’t be reached: ${err.message}`,
      { host, reason: err.code },
    );
  }
}
