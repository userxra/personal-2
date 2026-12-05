import type {
  DocumentFile,
  EntryKind,
  MiniappData,
  MiniappFiles,
  MiniappPermission,
  MiniappUsage,
  StorageInfo,
} from '../../../shared/types.js';
import * as documents from '../data/documentRepo.js';
import * as folders from '../data/folderRepo.js';
import * as repo from '../data/miniappRepo.js';
import * as users from '../data/userRepo.js';
import { AppError, notFound } from '../lib/errors.js';
import type { Ctx } from './context.js';
import { miniappUsage } from './activityService.js';
import * as files from './miniappFileService.js';
import {
  deleteData,
  getData,
  isInstalled,
  isSystemApp,
  MAX_WALLPAPERS,
  putData,
  setInstall,
  WALLPAPER_APP,
} from './miniappService.js';
import { catalog, requireGrant } from './miniappReviewService.js';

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
  await requireGrant(caller.appId, permission);
  if (!(await isInstalled(ctx.userId, caller.appId)))
    throw new AppError(403, 'MINIAPP_NOT_INSTALLED', 'This miniapp isn’t on your screen');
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
 * the approved version, what it was granted, and whether it is a system app.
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

// ---------------------------------------------------------------- system.storage

const KINDS: EntryKind[] = ['journal', 'writing', 'note'];

/**
 * `system.storage`: sizes and counts only, never names or contents. One small read per file in
 * Documents (sizes), the folder list, and one read per app with data.
 */
export async function storageInfo(ctx: Ctx, caller: Caller): Promise<StorageInfo> {
  await allow(ctx, caller, 'system.storage');
  const uid = ctx.userId;
  const [allFolders, sizes, installed] = await Promise.all([
    folders.listAll(uid),
    documents.listSizes(uid),
    repo.listApps(uid),
  ]);
  const byId = new Map(allFolders.map((f) => [f.id, f]));
  /** The managed key at the top of a folder's chain that decides its area. */
  const areaOf = (folderId: string | null) => {
    const seen = new Set<string>();
    let owner: string | null = null;
    for (let id = folderId; id && byId.has(id) && !seen.has(id); id = byId.get(id)!.parentId) {
      seen.add(id);
      const key = byId.get(id)!.reservedFor;
      // The nearest owner folder (an entry's or an app's) wins over the containers above it.
      if (key && !owner && /^(journal|writing|note|miniapps):/.test(key)) owner = key;
    }
    return owner;
  };

  const total = { bytes: 0, files: 0 };
  const area = {
    documents: { bytes: 0, files: 0 },
    entries: { bytes: 0, files: 0 },
    miniapps: { bytes: 0, files: 0 },
  };
  const kinds = new Map(KINDS.map((k) => [k, { bytes: 0, files: 0, entries: new Set<string>() }]));
  const appFiles = new Map<string, { bytes: number; files: number }>();
  for (const f of sizes) {
    total.bytes += f.size;
    total.files += 1;
    const key = areaOf(f.folderId);
    const appId = files.appOfKey(key);
    const kind = key && !appId ? (key.split(':')[0] as EntryKind) : null;
    const a = appId ? area.miniapps : kind ? area.entries : area.documents;
    a.bytes += f.size;
    a.files += 1;
    if (appId) {
      const u = appFiles.get(appId) ?? { bytes: 0, files: 0 };
      u.bytes += f.size;
      u.files += 1;
      appFiles.set(appId, u);
    } else if (kind && kinds.has(kind)) {
      const k = kinds.get(kind)!;
      k.bytes += f.size;
      k.files += 1;
      k.entries.add(key!);
    }
  }

  const withData = installed.filter((a) => a.hasData);
  const records = await Promise.all(withData.map((a) => repo.get(uid, a.id)));
  const dataBytes = new Map(
    records
      .filter((r): r is repo.MiniappRecord => !!r)
      .map((r) => [r.id, Buffer.byteLength(r.json ?? '')]),
  );
  const ids = new Set([...installed.map((a) => a.id), ...appFiles.keys()]);
  return {
    total,
    areas: (['documents', 'entries', 'miniapps'] as const).map((id) => ({ id, ...area[id] })),
    entries: KINDS.map((kind) => ({
      kind,
      bytes: kinds.get(kind)!.bytes,
      files: kinds.get(kind)!.files,
      entries: kinds.get(kind)!.entries.size,
    })),
    apps: [...ids]
      .map((id) => ({
        id,
        dataBytes: dataBytes.get(id) ?? 0,
        fileBytes: appFiles.get(id)?.bytes ?? 0,
        files: appFiles.get(id)?.files ?? 0,
      }))
      .sort((a, b) => b.dataBytes + b.fileBytes - (a.dataBytes + a.fileBytes)),
    limits: { ...files.LIMITS, wallpapers: MAX_WALLPAPERS },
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
