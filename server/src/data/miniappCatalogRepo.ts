import { db } from '../config/firebase.js';
import type { MiniappReview } from '../../../shared/types.js';

/**
 * Review decisions about miniapps, one document per app: miniappCatalog/{appId}. Global on
 * purpose (like `users`): it is what the Store offers to every account, not anyone's content.
 * A few documents in all, so it is always read whole.
 */
export type CatalogRecord = Omit<MiniappReview, 'appId'>;

const col = () => db().collection('miniappCatalog');

export async function listAll(): Promise<Map<string, CatalogRecord>> {
  const snap = await col().limit(500).get();
  return new Map(snap.docs.map((d) => [d.id, d.data() as CatalogRecord]));
}

export async function get(appId: string): Promise<CatalogRecord | null> {
  const snap = await col().doc(appId).get();
  return snap.exists ? (snap.data() as CatalogRecord) : null;
}

/** Writes the decision built from the current record (in a transaction, so none is lost). */
export async function decide(
  appId: string,
  build: (current: CatalogRecord | null) => CatalogRecord,
): Promise<CatalogRecord> {
  const ref = col().doc(appId);
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const next = build(snap.exists ? (snap.data() as CatalogRecord) : null);
    tx.set(ref, next);
    return next;
  });
}
