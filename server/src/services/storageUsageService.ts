import type { DocumentStorage, StorageFileType } from '../../../shared/types.js';
import * as documents from '../data/documentRepo.js';
import * as folders from '../data/folderRepo.js';
import { AppError } from '../lib/errors.js';
import { storageQuota } from '../permissions.js';
import type { Ctx } from './context.js';
import { toDocument } from './documentService.js';
import { LIMITS as MINIAPP_LIMITS } from './miniappFileService.js';

/**
 * Where the stored bytes are, and the allowances on them.
 *
 * Every Documents file is in one of three areas, decided by the nearest owner folder above it
 * (`reservedFor`, see permissions.ts):
 * - `entries`: in an entry's folder (`journal:<id>`, `writing:<id>`, `note:<id>`);
 * - `miniapps`: in a miniapp's folder (`miniapps:<appId>`);
 * - `documents`: everything else, the owner's own files (also files left in a container folder,
 *   or in an entry folder released when its entry was deleted).
 *
 * Uploads into `documents` and `entries` are checked against the role's allowance
 * (`STORAGE_QUOTAS` in permissions.ts); miniapps have their own limits in miniappFileService.
 */
export type StorageArea = 'documents' | 'entries' | 'miniapps';

const OWNER_KEY = /^(journal|writing|note|miniapps):/;

export interface ScannedFile extends documents.FileSize {
  area: StorageArea;
  /** The owner folder's key (`note:<id>`, `miniapps:<appId>`), null for the owner's own files. */
  owner: string | null;
}

/** Reads every file's size and folder once (one small read per file) and sorts them by area. */
export async function scanFiles(uid: string) {
  const [all, sizes] = await Promise.all([folders.listAll(uid), documents.listSizes(uid)]);
  const byId = new Map(all.map((f) => [f.id, f]));
  const ownerOf = (folderId: string | null) => {
    const seen = new Set<string>();
    for (let id = folderId; id && byId.has(id) && !seen.has(id); id = byId.get(id)!.parentId) {
      seen.add(id);
      const key = byId.get(id)!.reservedFor;
      if (key && OWNER_KEY.test(key)) return key;
    }
    return null;
  };
  const files: ScannedFile[] = sizes.map((f) => {
    const owner = ownerOf(f.folderId);
    const area: StorageArea = !owner
      ? 'documents'
      : owner.startsWith('miniapps:')
        ? 'miniapps'
        : 'entries';
    return { ...f, owner, area };
  });
  return { folders: all, byId, files };
}

// ---------------------------------------------------------------- quota checks

/**
 * Bytes per area, kept in memory for a few minutes so an upload doesn't read every file each
 * time. Uploads add to it; any delete, release or other change forgets it (the next check reads
 * again), so it can only be high for a moment, never low. One server process (Render).
 */
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; bytes: Record<StorageArea, number> }>();

async function usedBytes(uid: string): Promise<Record<StorageArea, number>> {
  const hit = cache.get(uid);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.bytes;
  const { files } = await scanFiles(uid);
  const bytes = { documents: 0, entries: 0, miniapps: 0 };
  for (const f of files) bytes[f.area] += f.size;
  cache.set(uid, { at: Date.now(), bytes });
  return bytes;
}

/** Forgets the cached use after anything that may lower it or move bytes between areas. */
export function forgetUsage(uid: string): void {
  cache.delete(uid);
}

/** For tests. */
export function clearUsageCache(): void {
  cache.clear();
}

const size = (bytes: number) =>
  bytes >= 1024 ** 3
    ? `${+(bytes / 1024 ** 3).toFixed(1)} GB`
    : `${Math.round(bytes / 1024 / 1024)} MB`;

/**
 * Checks an upload of `bytes` into `area` against the actor's allowance and holds the room for
 * it. Returns `settle(stored)`: call it with the bytes actually stored (0 if the upload failed).
 * Throws 413 STORAGE_FULL past the allowance.
 */
export async function reserveUpload(
  ctx: Ctx,
  area: 'documents' | 'entries',
  bytes: number,
): Promise<(stored: number) => void> {
  const quota = storageQuota(ctx)[area];
  const used = await usedBytes(ctx.userId);
  if (used[area] + bytes > quota)
    throw new AppError(
      413,
      'STORAGE_FULL',
      area === 'documents'
        ? `Documents is full: ${size(used.documents)} of ${size(quota)} used. Delete something to make room.`
        : `Entry attachments are full: ${size(used.entries)} of ${size(quota)} used.`,
      { used: used[area], quota },
    );
  used[area] += bytes;
  return (stored) => {
    const now = cache.get(ctx.userId);
    if (now?.bytes === used) used[area] += stored - bytes;
  };
}

// ---------------------------------------------------------------- the storage page

const typeOf = (mime: string): StorageFileType =>
  mime.startsWith('image/')
    ? 'images'
    : mime.startsWith('video/')
      ? 'videos'
      : mime.startsWith('audio/')
        ? 'audio'
        : mime === 'application/pdf'
          ? 'pdf'
          : mime.startsWith('text/') || /json|xml|markdown|csv/.test(mime)
            ? 'text'
            : /zip|compressed|x-tar|x-7z|x-rar|gzip/.test(mime)
              ? 'archives'
              : /officedocument|msword|ms-excel|ms-powerpoint|opendocument|rtf/.test(mime)
                ? 'office'
                : 'other';

const TYPES: StorageFileType[] = [
  'images',
  'videos',
  'audio',
  'pdf',
  'office',
  'text',
  'archives',
  'other',
];

/** What the owner's own files take up, and where, so they can see what to clear. */
export async function documentStorage(ctx: Ctx): Promise<DocumentStorage> {
  const uid = ctx.userId;
  const { byId, files } = await scanFiles(uid);
  const quota = storageQuota(ctx);
  const own = files.filter((f) => f.area === 'documents');
  const sum = (list: ScannedFile[]) => ({
    bytes: list.reduce((n, f) => n + f.size, 0),
    files: list.length,
  });

  // Per folder, through every level (managed folders left out: their files aren't counted here).
  const perFolder: DocumentStorage['folders'] = {};
  const top = { bytes: 0, files: 0 };
  for (const f of own) {
    if (!f.folderId || !byId.has(f.folderId)) {
      top.bytes += f.size;
      top.files += 1;
    }
    const seen = new Set<string>();
    for (let id = f.folderId; id && byId.has(id) && !seen.has(id); id = byId.get(id)!.parentId) {
      seen.add(id);
      if (byId.get(id)!.reservedFor) continue;
      const s = (perFolder[id] ??= { bytes: 0, files: 0 });
      s.bytes += f.size;
      s.files += 1;
    }
  }

  const types = TYPES.map((type) => ({ type, ...sum(own.filter((f) => typeOf(f.mime) === type)) }));
  const largestIds = [...own]
    .sort((a, b) => b.size - a.size)
    .slice(0, 25)
    .map((f) => f.id);
  const records = await documents.getMany(uid, largestIds);
  const largest = [...records.values()].map(toDocument).sort((a, b) => b.size - a.size);

  const used = sum(own);
  // A fresh count: keep the cache in step with it.
  cache.set(uid, {
    at: Date.now(),
    bytes: {
      documents: used.bytes,
      entries: sum(files.filter((f) => f.area === 'entries')).bytes,
      miniapps: sum(files.filter((f) => f.area === 'miniapps')).bytes,
    },
  });

  return {
    documents: { ...used, quota: quota.documents },
    entries: { ...sum(files.filter((f) => f.area === 'entries')), quota: quota.entries },
    miniapps: {
      ...sum(files.filter((f) => f.area === 'miniapps')),
      quota: MINIAPP_LIMITS.allBytes,
    },
    topLevel: top,
    folders: perFolder,
    types: types.filter((t) => t.files > 0),
    largest,
  };
}
