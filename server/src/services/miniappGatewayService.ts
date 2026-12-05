import type {
  DocumentFile,
  MiniappData,
  MiniappDocuments,
  MiniappFiles,
  MiniappPermission,
  MiniappUsage,
  StorageInfo,
} from '../../../shared/types.js';
import * as folderRepo from '../data/folderRepo.js';
import * as documentRepo from '../data/documentRepo.js';
import * as repo from '../data/miniappRepo.js';
import * as users from '../data/userRepo.js';
import { AppError, notFound } from '../lib/errors.js';
import type { Ctx } from './context.js';
import { miniappUsage } from './activityService.js';
import { listDocuments as listOwnDocuments, openDocument } from './documentService.js';
import { MAX_DEPTH } from './folderService.js';
import * as files from './miniappFileService.js';
import {
  deleteData,
  getData,
  isSystemApp,
  MAX_JSON,
  MAX_WALLPAPERS,
  putData,
  requireAllowed,
  setConsent,
  setInstall,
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

async function allow(ctx: Ctx, caller: Caller, permission: MiniappPermission, write = false) {
  if (caller.preview) {
    if (write)
      throw new AppError(403, 'MINIAPP_PREVIEW', 'A trial run in Review never changes anything');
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
 * the approved version, what it was granted, what the owner allowed, and whether it is a system
 * app.
 */
export async function apps(ctx: Ctx, caller: Caller) {
  await allow(ctx, caller, 'system.apps');
  const [reviewed, installed] = await Promise.all([catalog(), repo.listApps(ctx.userId)]);
  return {
    apps: [...new Set([...Object.keys(reviewed), ...installed.map((a) => a.id)])].map((id) => {
      const mine = installed.find((a) => a.id === id);
      const entry = reviewed[id];
      return {
        id,
        status: entry?.status ?? null,
        version: entry?.version ?? null,
        granted: entry?.granted ?? [],
        system: isSystemApp(entry),
        installed: !!mine?.enabled || isSystemApp(entry),
        hasData: !!mine?.hasData,
        updatedAt: mine?.updatedAt ?? null,
        consent: mine?.enabled ? (mine.consent ?? {}) : {},
      };
    }),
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
  return putData(ctx, otherId, data, rev);
}

// ---------------------------------------------------------------- app.files

/** `app.files`: the app's own files (Documents / Miniapps / <app id>). */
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

// ---------------------------------------------------------------- documents.read

/**
 * The owner's own folders: not managed, and not inside a managed folder (Entries, Miniapps).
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

/** `documents.read`: one folder of the owner's own Documents (null: the top level), read only. */
export async function listDocuments(
  ctx: Ctx,
  caller: Caller,
  folderId: string | null,
): Promise<MiniappDocuments> {
  await allow(ctx, caller, 'documents.read');
  const own = await ownFolders(ctx.userId);
  const folder = folderId ? own.get(folderId) : null;
  if (folderId && !folder) throw notFound('No such folder');
  const { items } = await listOwnDocuments(ctx, { folderId: folderId ?? 'root', limit: 0 });
  const path: { id: string; name: string }[] = [];
  for (let at = folder?.parentId ? own.get(folder.parentId) : undefined; at;) {
    path.unshift({ id: at.id, name: at.name });
    at = at.parentId ? own.get(at.parentId) : undefined;
    if (path.length > MAX_DEPTH) break;
  }
  return {
    folder: folder ? { id: folder.id, name: folder.name } : null,
    path,
    folders: [...own.values()]
      .filter((f) => f.parentId === folderId)
      .map((f) => ({ id: f.id, name: f.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    files: items,
  };
}

/** `documents.read`: a file's bytes or thumbnail, only from the owner's own folders. */
export async function openDocumentFile(
  ctx: Ctx,
  caller: Caller,
  fileId: string,
  which: 'file' | 'thumb',
  range?: { start: number; end?: number },
) {
  await allow(ctx, caller, 'documents.read');
  const [file, own] = await Promise.all([
    documentRepo.get(ctx.userId, fileId),
    ownFolders(ctx.userId),
  ]);
  // A managed file answers like a missing one, so ids can't be probed.
  if (!file || (file.folderId !== null && !own.has(file.folderId))) throw notFound('No such file');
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

/** Another app, never the screen's own wallpaper store nor the calling app itself. */
function requireOther(caller: Caller, otherId: string) {
  if (otherId === WALLPAPER_APP || otherId === caller.appId)
    throw new AppError(403, 'MINIAPP_PERMISSION', 'An app can only manage other miniapps');
}

/** `kernel.apps`: put another app on the screen or take it off (system apps stay). */
export async function installApp(ctx: Ctx, caller: Caller, otherId: string, enabled: boolean) {
  await allow(ctx, caller, 'kernel.apps', true);
  requireOther(caller, otherId);
  await setInstall(ctx, otherId, { enabled });
}

/** `kernel.apps`: delete another app's saved data and files. */
export async function clearApp(ctx: Ctx, caller: Caller, otherId: string) {
  await allow(ctx, caller, 'kernel.apps', true);
  requireOther(caller, otherId);
  await deleteData(ctx, otherId);
}

/** `kernel.apps`: the owner's answer about another app's permission (Settings' App info). */
export async function setAppConsent(
  ctx: Ctx,
  caller: Caller,
  otherId: string,
  decisions: Partial<Record<MiniappPermission, boolean>>,
) {
  await allow(ctx, caller, 'kernel.apps', true);
  requireOther(caller, otherId);
  return setConsent(ctx, otherId, decisions);
}
