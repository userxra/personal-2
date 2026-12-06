import type { DocumentFile, MiniappFileLimits, MiniappFiles } from '../../../shared/types.js';
import * as documents from '../data/documentRepo.js';
import * as folders from '../data/folderRepo.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import { MAX_MINIAPP_FILE_BYTES } from '../middleware/upload.js';
import { miniappMayManageFile } from '../permissions.js';
import { notifyChange, type Ctx } from './context.js';
import {
  openDocument,
  removeStoredDocument,
  toDocument,
  uploadDocument,
} from './documentService.js';
import { deleteItems } from './folderService.js';
import { isImage } from './imageService.js';
import { ensureReserved } from './reservedFolders.js';

/**
 * Files miniapps keep (with `app.files`), and the wallpaper's pictures. They are ordinary
 * Documents files in managed folders: Documents / AppData / <app id>. Like an entry's
 * attachments (entryAttachmentService), this is the only door an app has into Documents, and it
 * is narrow:
 * - an app reaches only files directly in its own folder (`miniappMayManageFile`);
 * - one app keeps at most LIMITS.files files and LIMITS.bytes bytes, one upload is at most
 *   LIMITS.fileBytes, and all miniapps together at most LIMITS.allBytes;
 * - Documents shows the folders and files but can't change them (permissions.ts), so they are
 *   managed only from the app, Settings, or the app's Store page.
 * The checks read the current use before each upload; two uploads at the same instant could
 * each pass and overshoot a limit by one file (uploads are rate limited).
 */
export const LIMITS: MiniappFileLimits = {
  files: 200,
  bytes: 50 * 1024 * 1024,
  fileBytes: MAX_MINIAPP_FILE_BYTES,
  allBytes: 200 * 1024 * 1024,
};

const ROOT_KEY = 'miniapps';
/** The managed root's name in Documents (it was "Miniapps" before; see reservedFolders.ts). */
export const ROOT_NAME = 'AppData';
const appKey = (appId: string) => `miniapps:${appId}`;
export const appOfKey = (key: string | null | undefined) =>
  key?.startsWith('miniapps:') ? key.slice(9) : null;

async function ensureAppFolder(uid: string, appId: string): Promise<folders.FolderRecord> {
  const root = await ensureReserved(uid, {
    key: ROOT_KEY,
    id: 'miniapps-root',
    parentId: null,
    name: ROOT_NAME,
    // A hand-made "AppData" folder stays the owner's: the managed one becomes "AppData (2)".
    adopt: false,
  });
  return ensureReserved(uid, {
    key: appKey(appId),
    id: `miniapps-app-${appId}`,
    parentId: root.id,
    name: appId,
    adopt: false,
  });
}

const oldestFirst = (a: documents.DocumentRecord, b: documents.DocumentRecord) =>
  a.createdAt.localeCompare(b.createdAt);

async function filesOf(uid: string, appId: string) {
  const folder = await folders.findReserved(uid, appKey(appId));
  const files = folder ? await documents.listWhere(uid, 'folderId', folder.id) : [];
  return { folder, files: files.sort(oldestFirst) };
}

const sum = (files: { size: number }[]) => files.reduce((n, f) => n + f.size, 0);

/** Every app's folder and its use, by app id (one folder list and one query per 30 folders). */
export async function usageByApp(
  uid: string,
): Promise<Map<string, { bytes: number; files: number }>> {
  const all = (await folders.listAll(uid)).filter((f) => appOfKey(f.reservedFor));
  const files = all.length
    ? await documents.listInFolders(
        uid,
        all.map((f) => f.id),
      )
    : [];
  const out = new Map<string, { bytes: number; files: number }>();
  for (const f of all) out.set(appOfKey(f.reservedFor)!, { bytes: 0, files: 0 });
  const appOf = new Map(all.map((f) => [f.id, appOfKey(f.reservedFor)!]));
  for (const d of files) {
    const u = out.get(appOf.get(d.folderId!)!)!;
    u.bytes += d.size;
    u.files += 1;
  }
  return out;
}

const allBytes = (usage: Map<string, { bytes: number }>) =>
  [...usage.values()].reduce((n, u) => n + u.bytes, 0);

export async function listFiles(ctx: Ctx, appId: string): Promise<MiniappFiles> {
  const [{ files }, usage] = await Promise.all([
    filesOf(ctx.userId, appId),
    usageByApp(ctx.userId),
  ]);
  return {
    items: files.map(toDocument),
    used: { files: files.length, bytes: sum(files) },
    allUsed: allBytes(usage),
    limits: LIMITS,
  };
}

const limitError = (message: string) => new AppError(409, 'MINIAPP_FILE_LIMIT', message);
const mb = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

export async function uploadFile(
  ctx: Ctx,
  appId: string,
  file: { buffer: Buffer; originalname: string; mimetype: string },
  opts: { maxFiles?: number; imagesOnly?: boolean } = {},
): Promise<DocumentFile> {
  if (opts.imagesOnly && !isImage(file.mimetype)) throw badRequest('Choose a picture');
  if (file.buffer.length > LIMITS.fileBytes)
    throw limitError(`One file can be at most ${mb(LIMITS.fileBytes)}`);
  const [{ files }, usage] = await Promise.all([
    filesOf(ctx.userId, appId),
    usageByApp(ctx.userId),
  ]);
  const maxFiles = Math.min(opts.maxFiles ?? LIMITS.files, LIMITS.files);
  if (files.length >= maxFiles)
    throw limitError(`It can keep at most ${maxFiles} files. Delete some first.`);
  if (sum(files) + file.buffer.length > LIMITS.bytes)
    throw limitError(`One miniapp’s files can take at most ${mb(LIMITS.bytes)}`);
  if (allBytes(usage) + file.buffer.length > LIMITS.allBytes)
    throw limitError(`All miniapps’ files together can take at most ${mb(LIMITS.allBytes)}`);

  const folder = await ensureAppFolder(ctx.userId, appId);
  const doc = await uploadDocument(ctx, file, { folderId: folder.id, managed: true });
  notifyChange(ctx, 'miniapp', appId);
  return doc;
}

/** The app's own file, or 404 (also for a file somewhere else, so ids can't be probed). */
async function requireOwnFile(uid: string, appId: string, fileId: string) {
  const [folder, file] = await Promise.all([
    folders.findReserved(uid, appKey(appId)),
    documents.get(uid, fileId),
  ]);
  if (!file || !miniappMayManageFile(folder, file)) throw notFound('No such file');
  return file;
}

export async function getFile(ctx: Ctx, appId: string, fileId: string): Promise<DocumentFile> {
  return toDocument(await requireOwnFile(ctx.userId, appId, fileId));
}

export async function deleteFile(ctx: Ctx, appId: string, fileId: string): Promise<void> {
  await requireOwnFile(ctx.userId, appId, fileId);
  await removeStoredDocument(ctx.userId, fileId);
  notifyChange(ctx, 'document', fileId);
  notifyChange(ctx, 'miniapp', appId);
}

export async function openFile(
  ctx: Ctx,
  appId: string,
  fileId: string,
  which: 'file' | 'thumb',
  range?: { start: number; end?: number },
) {
  await requireOwnFile(ctx.userId, appId, fileId);
  return openDocument(ctx, fileId, which, range);
}

/** Deletes the app's folder and every file in it (Settings, the Store's "Delete data"). */
export async function clearFiles(ctx: Ctx, appId: string): Promise<void> {
  const folder = await folders.findReserved(ctx.userId, appKey(appId));
  if (!folder) return;
  await deleteItems(ctx, { fileIds: [], folderIds: [folder.id] }, { managed: true });
  notifyChange(ctx, 'miniapp', appId);
}
