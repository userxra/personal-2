import type { DocumentFile, EntryAttachments, EntryKind } from '../../../shared/types.js';
import * as documents from '../data/documentRepo.js';
import * as entries from '../data/entryRepo.js';
import * as folders from '../data/folderRepo.js';
import { AppError, notFound } from '../lib/errors.js';
import { fold } from '../lib/text.js';
import { MAX_DOCUMENT_BYTES } from '../middleware/upload.js';
import { entryMayManageFile } from '../permissions.js';
import { notifyChange, type Ctx } from './context.js';
import { removeStoredDocument, toDocument, uploadDocument } from './documentService.js';
import { deleteItems, freeName, toFolder } from './folderService.js';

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
 * - reserved folders can't be renamed or moved from Documents (`folderChangeAllowed`). The
 *   entry's folder is named by the entry's id: stable (a title change never renames it) and
 *   unique.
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
const reservedId = (key: string) => `entries-${key.replace(/:/g, '-')}`.slice(0, 128);

const limits = { files: MAX_FILES, bytes: MAX_BYTES, fileBytes: MAX_DOCUMENT_BYTES };

async function requireEntry(uid: string, kind: EntryKind, id: string) {
  const entry = await entries.get(uid, kind, id);
  if (!entry) throw notFound('This entry no longer exists');
  return entry;
}

/**
 * The folder reserved for `key`, made (or adopted) under `parentId` with `name` if there is
 * none yet. A hand-made folder of the same name is adopted only when `adopt` is set.
 */
async function ensureReserved(
  uid: string,
  key: string,
  parentId: string | null,
  name: string,
  adopt: boolean,
): Promise<folders.FolderRecord> {
  const found = await folders.findReserved(uid, key);
  if (found) return found;
  const siblings = await folders.listChildren(uid, parentId);
  const same = adopt && siblings.find((f) => !f.reservedFor && fold(f.name) === fold(name));
  if (same) {
    const adopted = await folders.update(uid, same.id, { reservedFor: key });
    if (adopted) return adopted;
  }
  const now = new Date().toISOString();
  const record: folders.FolderRecord = {
    id: reservedId(key),
    name: freeName(
      name,
      siblings.map((f) => f.name),
    ),
    parentId,
    createdAt: now,
    updatedAt: now,
    reservedFor: key,
  };
  try {
    await folders.create(uid, record);
    return record;
  } catch (err) {
    // Created meanwhile by another request (same deterministic id).
    const existing = await folders.get(uid, record.id);
    if (existing) return existing;
    throw err;
  }
}

async function ensureEntryFolder(
  uid: string,
  kind: EntryKind,
  entry: entries.EntryRecord,
): Promise<folders.FolderRecord> {
  const root = await ensureReserved(uid, ROOT_KEY, null, 'Entries', true);
  const kindFolder = await ensureReserved(uid, kindKey(kind), root.id, KIND_FOLDER[kind], true);
  return ensureReserved(uid, entryKey(kind, entry.id), kindFolder.id, entry.id, false);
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
  const doc = await uploadDocument(ctx, file, { folderId: folder.id });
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
  if (attachments === 'delete') await deleteItems(ctx, { fileIds: [], folderIds: [folder.id] });
  else await folders.update(ctx.userId, folder.id, { reservedFor: null });
  notifyChange(ctx, 'document');
}
