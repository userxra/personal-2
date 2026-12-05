import type { DocumentFile, EntryAttachments, EntryKind } from '../../../shared/types.js';
import * as documents from '../data/documentRepo.js';
import * as entries from '../data/entryRepo.js';
import * as folders from '../data/folderRepo.js';
import { AppError, notFound } from '../lib/errors.js';
import { MAX_DOCUMENT_BYTES } from '../middleware/upload.js';
import { entryMayManageFile } from '../permissions.js';
import { notifyChange, type Ctx } from './context.js';
import { removeStoredDocument, toDocument, uploadDocument } from './documentService.js';
import { deleteItems, toFolder } from './folderService.js';
import { ensureReserved } from './reservedFolders.js';
import { forgetUsage } from './storageUsageService.js';

/**
 * Files uploaded straight into an entry. They are ordinary Documents files, kept in a folder the
 * app reserves for that entry: Entries / Journal (or Writing, Ideas) / <entry id>. The first
 * upload creates whatever of that path is missing (an existing hand-made "Entries" or "Journal"
 * folder in the right place is adopted rather than duplicated).
 *
 * This service is the only door entries have into Documents, and it is narrow on purpose:
 * - it finds folders by their reservation (`reservedFor`), never by name, so a folder the owner
 *   made by hand is never written to unless it is adopted as the Entries/kind folder;
 * - it may list, add and delete only files directly in the entry's own folder
 *   (`entryMayManageFile` in permissions.ts);
 * - an entry holds at most MAX_FILES files and MAX_BYTES bytes, one file is at most 25 MB;
 * - managed folders, and the files in the entry's own folder, can't be changed from Documents
 *   (`folderChangeAllowed`, `fileChangeAllowed`): only here. The entry's folder is named by the
 *   entry's id: stable (a title change never renames it) and unique.
 */
export const MAX_FILES = 200;
export const MAX_BYTES = 500 * 1024 * 1024;

const KIND_FOLDER: Record<EntryKind, string> = {
  journal: 'Journal',
  writing: 'Writing',
  note: 'Ideas',
};
const ROOT_KEY = 'entries';
const kindKey = (kind: EntryKind) => `entries:${kind}`;
const entryKey = (kind: EntryKind, id: string) => `${kind}:${id}`;
/** Deterministic ids, so two uploads racing to create a folder end up with one. */
const reservedId = (key: string) => `entries-${key.replace(/:/g, '-')}`;

const limits = { files: MAX_FILES, bytes: MAX_BYTES, fileBytes: MAX_DOCUMENT_BYTES };

async function requireEntry(uid: string, kind: EntryKind, id: string) {
  const entry = await entries.get(uid, kind, id);
  if (!entry) throw notFound('This entry no longer exists');
  return entry;
}

async function ensureEntryFolder(
  uid: string,
  kind: EntryKind,
  entry: entries.EntryRecord,
): Promise<folders.FolderRecord> {
  const at = (key: string, parentId: string | null, name: string, adopt: boolean) =>
    ensureReserved(uid, { key, id: reservedId(key), parentId, name, adopt });
  const root = await at(ROOT_KEY, null, 'Entries', true);
  const kindFolder = await at(kindKey(kind), root.id, KIND_FOLDER[kind], true);
  return at(entryKey(kind, entry.id), kindFolder.id, entry.id, false);
}

const oldestFirst = (a: documents.DocumentRecord, b: documents.DocumentRecord) =>
  a.createdAt.localeCompare(b.createdAt);

export async function listAttachments(
  ctx: Ctx,
  kind: EntryKind,
  id: string,
): Promise<EntryAttachments> {
  await requireEntry(ctx.userId, kind, id);
  const folder = await folders.findReserved(ctx.userId, entryKey(kind, id));
  const files = folder ? await documents.listWhere(ctx.userId, 'folderId', folder.id) : [];
  return {
    folder: folder ? toFolder(folder) : null,
    items: files.sort(oldestFirst).map(toDocument),
    limits,
  };
}

export async function attachFile(
  ctx: Ctx,
  kind: EntryKind,
  id: string,
  file: { buffer: Buffer; originalname: string; mimetype: string },
): Promise<DocumentFile> {
  const entry = await requireEntry(ctx.userId, kind, id);
  const folder = await ensureEntryFolder(ctx.userId, kind, entry);
  const present = await documents.listWhere(ctx.userId, 'folderId', folder.id);
  if (present.length >= MAX_FILES)
    throw new AppError(
      409,
      'ATTACHMENT_LIMIT',
      `An entry can hold at most ${MAX_FILES} files. Remove some first.`,
    );
  const used = present.reduce((sum, d) => sum + d.size, 0);
  if (used + file.buffer.length > MAX_BYTES)
    throw new AppError(
      409,
      'ATTACHMENT_LIMIT',
      `An entry's files can take up at most ${MAX_BYTES / 1024 / 1024} MB together.`,
    );
  const doc = await uploadDocument(ctx, file, {
    folderId: folder.id,
    managed: true,
    quota: 'entries',
  });
  notifyChange(ctx, 'document');
  return doc;
}

/** Deletes one of the entry's own files (refused for any file outside its folder). */
export async function deleteAttachment(
  ctx: Ctx,
  kind: EntryKind,
  id: string,
  fileId: string,
): Promise<void> {
  await requireEntry(ctx.userId, kind, id);
  const [folder, file] = await Promise.all([
    folders.findReserved(ctx.userId, entryKey(kind, id)),
    documents.get(ctx.userId, fileId),
  ]);
  if (!file) throw notFound('This file no longer exists');
  if (!entryMayManageFile(folder, file))
    throw new AppError(403, 'NOT_ATTACHED', 'This file isn’t one of this entry’s attachments');
  await removeStoredDocument(ctx.userId, fileId);
  notifyChange(ctx, 'document', fileId);
}

/**
 * The entry is being deleted. `keep`: its files stay in Documents, in a folder that is now an
 * ordinary one. `delete`: the folder and everything in it go too.
 */
export async function releaseForDeletedEntry(
  ctx: Ctx,
  kind: EntryKind,
  id: string,
  attachments: 'keep' | 'delete',
): Promise<void> {
  const folder = await folders.findReserved(ctx.userId, entryKey(kind, id));
  if (!folder) return;
  if (attachments === 'delete')
    await deleteItems(ctx, { fileIds: [], folderIds: [folder.id] }, { managed: true });
  else {
    await folders.update(ctx.userId, folder.id, { reservedFor: null });
    // Its files now count as the owner's own (they may go over the allowance: nothing is lost,
    // only new uploads wait until there is room).
    forgetUsage(ctx.userId);
  }
  notifyChange(ctx, 'document');
}
