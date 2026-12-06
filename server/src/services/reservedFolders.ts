import * as folders from '../data/folderRepo.js';
import { fold } from '../lib/text.js';
import { freeName } from './folderService.js';

/**
 * Managed folders in Documents (`reservedFor`, rules in permissions.ts): found by their key,
 * never by name, so a folder made by hand is never written to unless it is adopted.
 *
 * The folder reserved for `key`, made under `parentId` with `name` if there is none yet. `id` is
 * deterministic, so two uploads racing to create it end up with one folder. A hand-made folder of
 * the same name in the same place is adopted instead only when `adopt` is set.
 */
export async function ensureReserved(
  uid: string,
  opts: { key: string; id: string; parentId: string | null; name: string; adopt: boolean },
): Promise<folders.FolderRecord> {
  const { key, parentId, name, adopt } = opts;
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
    id: opts.id.slice(0, 128),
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

/**
 * Managed folders whose default name changed. The owner can't rename a managed folder, so one
 * still carrying an old default name ("Miniapps", or "Miniapps (2)" beside a hand-made one) is
 * renamed to the new default the next time the folders are listed, once (a rename only: ids,
 * contents and the reservation stay as they are).
 */
const RENAMED: { key: string; from: RegExp; to: string }[] = [
  { key: 'miniapps', from: /^Miniapps( \(\d+\))?$/, to: 'AppData' },
];

/** `all` (every folder of the account) with old default names corrected, and saved. */
export async function renameOldDefaults(
  uid: string,
  all: folders.FolderRecord[],
): Promise<folders.FolderRecord[]> {
  const out = [...all];
  for (const r of RENAMED) {
    const i = out.findIndex((f) => f.reservedFor === r.key && r.from.test(f.name));
    if (i < 0) continue;
    const f = out[i]!;
    const taken = out.filter((x) => x.parentId === f.parentId && x.id !== f.id).map((x) => x.name);
    const name = freeName(r.to, taken);
    const updated = await folders.update(uid, f.id, {
      name,
      updatedAt: new Date().toISOString(),
    });
    if (updated) out[i] = updated;
  }
  return out;
}
