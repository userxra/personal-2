import type { DocumentFile, DocumentFolder, Ref } from '../../../../shared/types';
import { fileKind } from './api';

export interface FolderTree {
  byId: Map<string, DocumentFolder>;
  /** Direct subfolders of `id` (null = top level), sorted by name. */
  children: (id: string | null) => DocumentFolder[];
  /** From the top level down to `id` (empty for the top level or an unknown id). */
  path: (id: string | null) => DocumentFolder[];
  /** True if `id` is `ancestorId` or sits anywhere below it. */
  isWithin: (id: string | null, ancestorId: string) => boolean;
}

/** The entry a reserved folder holds the attachments of (`journal:<id>`…), else null. */
export function entryOfFolder(f: Pick<DocumentFolder, 'reservedFor'> | undefined): Ref | null {
  const m = f?.reservedFor?.match(/^(journal|writing|note):([A-Za-z0-9_-]+)$/);
  return m ? { type: m[1] as 'journal' | 'writing' | 'note', id: m[2]! } : null;
}

/**
 * Who manages a managed folder (`reservedFor`): one entry, one miniapp, or (the folders above
 * them) entries or miniapps in general. Null for ordinary folders. Documents shows managed
 * folders in their own colour and offers no way to change them, nor the files in an entry's or
 * app's own folder (the server refuses it too).
 */
export type Manager =
  | { kind: 'entry'; ref: Ref }
  | { kind: 'app'; appId: string }
  | { kind: 'entries' }
  | { kind: 'miniapps' };

export function managerOf(f: Pick<DocumentFolder, 'reservedFor'> | undefined): Manager | null {
  const key = f?.reservedFor;
  if (!key) return null;
  const entry = entryOfFolder(f);
  if (entry) return { kind: 'entry', ref: entry };
  if (key.startsWith('miniapps:')) return { kind: 'app', appId: key.slice(9) };
  return key === 'miniapps' ? { kind: 'miniapps' } : { kind: 'entries' };
}

export const isManaged = (f: Pick<DocumentFolder, 'reservedFor'> | undefined | null) =>
  !!f?.reservedFor;

/** The entry or app that manages a file (null: the file is the owner's to change). */
export function fileManager(
  tree: FolderTree,
  file: Pick<DocumentFile, 'folderId'>,
): Extract<Manager, { kind: 'entry' | 'app' }> | null {
  const m = managerOf(file.folderId ? tree.byId.get(file.folderId) : undefined);
  return m?.kind === 'entry' || m?.kind === 'app' ? m : null;
}

const appName = (id: string) => (id === 'wallpaper' ? 'Wallpaper' : `the ${id} miniapp`);

/** "Managed by an entry", "Managed by Wallpaper"... */
export function managedLabel(m: Manager): string {
  if (m.kind === 'entry') return 'Managed by its entry';
  if (m.kind === 'app') return `Managed by ${appName(m.appId)}`;
  return m.kind === 'entries' ? 'Managed for entries' : 'Managed for miniapps';
}

/** A short note on what a managed folder is for (null for ordinary folders). */
export function reservedNote(f: Pick<DocumentFolder, 'reservedFor'> | undefined): string | null {
  const m = managerOf(f);
  if (!m) return null;
  if (m.kind === 'entry') return 'An entry’s attachments';
  if (m.kind === 'app') return m.appId === 'wallpaper' ? 'Wallpaper pictures' : 'A miniapp’s files';
  return m.kind === 'entries' ? 'Attachments of entries' : 'Files kept by miniapps';
}

export const byName = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/**
 * Folders the site manages for a feature (`reservedFor`: entries' attachments, AppData) come
 * after the owner's own, whatever the sort; only the order changes, they aren't set apart.
 */
const managedLast = (
  a: Pick<DocumentFolder, 'reservedFor'>,
  b: Pick<DocumentFolder, 'reservedFor'>,
) => Number(!!a.reservedFor) - Number(!!b.reservedFor);

export function buildTree(folders: DocumentFolder[]): FolderTree {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const kids = new Map<string | null, DocumentFolder[]>();
  for (const f of folders) {
    // A folder whose parent is gone (shouldn't happen) is shown at the top level.
    const parent = f.parentId && byId.has(f.parentId) ? f.parentId : null;
    kids.set(parent, [...(kids.get(parent) ?? []), f]);
  }
  for (const list of kids.values())
    list.sort((a, b) => managedLast(a, b) || byName(a.name, b.name));

  const path = (id: string | null) => {
    const out: DocumentFolder[] = [];
    for (let at = id ? byId.get(id) : undefined; at && out.length < 64;) {
      out.unshift(at);
      at = at.parentId ? byId.get(at.parentId) : undefined;
    }
    return out;
  };
  return {
    byId,
    children: (id) => kids.get(id) ?? [],
    path,
    isWithin: (id, ancestorId) => path(id).some((f) => f.id === ancestorId),
  };
}

/** "Taxes / 2025": where something lives, for search results and the details panel. */
export function locationLabel(tree: FolderTree, folderId: string | null): string {
  const names = tree.path(folderId).map((f) => f.name);
  return names.length ? names.join(' / ') : 'My files';
}

// ---------------------------------------------------------------- sorting

export type SortKey = 'name' | 'added' | 'type' | 'size';
export interface Sort {
  key: SortKey;
  dir: 'asc' | 'desc';
}

export const SORT_LABEL: Record<SortKey, string> = {
  name: 'Name',
  added: 'Date added',
  type: 'Type',
  size: 'Size',
};

/** Sensible first direction per column: A to Z, newest first, biggest first. */
export const defaultDir = (key: SortKey): Sort['dir'] =>
  key === 'added' || key === 'size' ? 'desc' : 'asc';

export function sortFiles(files: DocumentFile[], sort: Sort): DocumentFile[] {
  const cmp: Record<SortKey, (a: DocumentFile, b: DocumentFile) => number> = {
    name: (a, b) => byName(a.name, b.name),
    added: (a, b) => a.createdAt.localeCompare(b.createdAt),
    type: (a, b) => byName(fileKind(a.mime, a.name), fileKind(b.mime, b.name)),
    size: (a, b) => a.size - b.size,
  };
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...files].sort((a, b) => sign * cmp[sort.key](a, b) || byName(a.name, b.name));
}

/** Folders always come first; they sort by name, or by date when sorting by date. */
export function sortFolders(folders: DocumentFolder[], sort: Sort): DocumentFolder[] {
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...folders].sort((a, b) => {
    const managed = managedLast(a, b);
    if (managed) return managed;
    if (sort.key === 'added') return sign * a.createdAt.localeCompare(b.createdAt);
    if (sort.key === 'name') return sign * byName(a.name, b.name);
    return byName(a.name, b.name);
  });
}

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Folder names containing every word of `q` (case and accents ignored). */
export function matchFolders(folders: DocumentFolder[], q: string): DocumentFolder[] {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return folders.filter((f) => words.every((w) => norm(f.name).includes(w)));
}

// ---------------------------------------------------------------- selection

/** Selection keys: `d:<id>` for folders (directories), `f:<id>` for files. */
export type ItemKey = `d:${string}` | `f:${string}`;
export const folderItemKey = (id: string): ItemKey => `d:${id}`;
export const fileItemKey = (id: string): ItemKey => `f:${id}`;

export function splitKeys(keys: Iterable<ItemKey>) {
  const fileIds: string[] = [];
  const folderIds: string[] = [];
  for (const k of keys) (k.startsWith('d:') ? folderIds : fileIds).push(k.slice(2));
  return { fileIds, folderIds };
}
