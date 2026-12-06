import type {
  MiniappCatalogEntry,
  MiniappPermission,
  MiniappState,
} from '../../../../shared/types';
import type { AppManifest } from './registry';

/**
 * What review decided about an app in this build:
 * - `published`: in the Store, runs with what was granted.
 * - `update`: in the Store, but this build is a newer version (or asks for more) than the one
 *   approved: it runs with the earlier grants while the update waits for review.
 * - `waiting`: never reviewed: not in the Store, not on any screen.
 * - `rejected`, `unpublished`: turned down, or taken out of the Store.
 */
export type AppStatus = 'published' | 'update' | 'waiting' | 'rejected' | 'unpublished';

export const requestedOf = (def: AppManifest) =>
  Object.keys(def.permissions) as MiniappPermission[];

export function entryOf(
  def: AppManifest,
  state: MiniappState | undefined,
): MiniappCatalogEntry | null {
  return state?.catalog[def.id] ?? null;
}

export function statusOf(def: AppManifest, state: MiniappState | undefined): AppStatus {
  const e = entryOf(def, state);
  if (!e) return 'waiting';
  if (e.status !== 'published') return e.status;
  return e.version !== def.version || asksMore(def, e) ? 'update' : 'published';
}

/**
 * This build asks for more than was approved: a permission the approved version didn't ask for,
 * or a web address it was granted `app.internet` without.
 */
function asksMore(def: AppManifest, e: MiniappCatalogEntry): boolean {
  if (requestedOf(def).some((p) => !e.requested.includes(p))) return true;
  if (!e.granted.includes('app.internet')) return false;
  const approved = e.hosts ?? [];
  return (def.hosts ?? []).some((h) => !approved.includes(h));
}

/** May run at all (it is in the Store). */
export const isLive = (def: AppManifest, state: MiniappState | undefined) =>
  entryOf(def, state)?.status === 'published';

/** A kernel-tier permission: only system apps (and kernel apps) ever hold one. */
export const isKernelPermission = (p: MiniappPermission) => p.startsWith('kernel.');

/**
 * What review granted it and this build still asks for, whatever the owner decided
 * (nothing unless it is in the Store). Kernel permissions only for a system app, whatever the
 * catalog says (the server's `miniappMay` decides the same).
 */
export function reviewGrantsOf(
  def: AppManifest,
  state: MiniappState | undefined,
): Set<MiniappPermission> {
  const e = entryOf(def, state);
  if (e?.status !== 'published') return new Set();
  const asked = new Set(requestedOf(def));
  return new Set(
    e.granted.filter((p) => asked.has(p) && (!isKernelPermission(p) || !!e.system)),
  );
}

/**
 * Whether a permission needs the owner's own answer, as a phone's "dangerous" permissions do:
 * everything above the normal tier (`needsConsent` in server/src/permissions.ts).
 */
export const needsConsent = (state: MiniappState | undefined, p: MiniappPermission) =>
  (state?.tiers[p] ?? 'kernel') !== 'normal';

/**
 * What it may do now: granted in review and, above the normal tier, allowed by the owner. System
 * apps hold what review granted (the server decides the same in `miniappAllowed`).
 */
export function grantsOf(
  def: AppManifest,
  state: MiniappState | undefined,
): Set<MiniappPermission> {
  const granted = reviewGrantsOf(def, state);
  if (entryOf(def, state)?.system) return granted;
  const consent = state?.apps[def.id]?.consent ?? {};
  return new Set([...granted].filter((p) => !needsConsent(state, p) || consent[p] === 'granted'));
}

/** How the owner is asked for a permission: at first launch, or when a feature first uses it. */
export type AskKind = 'required' | 'launch' | 'whenUsed';

export function askKindOf(def: AppManifest, p: MiniappPermission): AskKind {
  if (def.required?.includes(p)) return 'required';
  if (def.askWhenUsed?.includes(p)) return 'whenUsed';
  return 'launch';
}

/**
 * What the first-launch sheet asks, if anything: the permissions it can't work without that
 * aren't allowed yet, and the others asked at launch that have no answer yet. Normal ones and
 * asked-when-used ones are never on it; system apps and apps not on the screen are never asked.
 */
export function launchAsk(
  def: AppManifest,
  state: MiniappState | undefined,
): { required: MiniappPermission[]; also: MiniappPermission[] } | null {
  const install = state?.apps[def.id];
  if (!install?.enabled || entryOf(def, state)?.system) return null;
  const consent = install.consent ?? {};
  const asked = [...reviewGrantsOf(def, state)].filter((p) => needsConsent(state, p));
  const required = asked.filter(
    (p) => askKindOf(def, p) === 'required' && consent[p] !== 'granted',
  );
  const also = asked.filter((p) => askKindOf(def, p) === 'launch' && !consent[p]);
  return required.length || also.length ? { required, also } : null;
}

export const may = (
  def: AppManifest,
  state: MiniappState | undefined,
  permission: MiniappPermission,
) => grantsOf(def, state).has(permission);

/**
 * Waiting for a reviewer's decision: never reviewed, or this build's version (or what it asks
 * for) hasn't been decided on yet. Apps taken out of the Store wait for nothing.
 */
export function needsReview(def: AppManifest, state: MiniappState | undefined): boolean {
  const e = entryOf(def, state);
  if (!e) return true;
  if (e.status === 'unpublished') return false;
  if (e.decidedVersion !== def.version) return true;
  return e.status === 'published' && asksMore(def, e);
}

/**
 * Where an app stands in Review (reviewers see the full record):
 * - `new`: never reviewed, or turned down and sent again with a new version.
 * - `update`: in the Store, and this build has a newer version or asks for more.
 * - `update-rejected`: that update was turned down; the approved version stays.
 * - `published`, `rejected`, `unpublished`: as decided.
 */
export type ReviewState =
  'new' | 'update' | 'update-rejected' | 'published' | 'rejected' | 'unpublished';

export function reviewStateOf(
  def: AppManifest,
  e: MiniappCatalogEntry | null | undefined,
): ReviewState {
  if (!e) return 'new';
  if (e.status === 'unpublished') return 'unpublished';
  if (e.status === 'rejected') return e.decidedVersion === def.version ? 'rejected' : 'new';
  const asksMore = requestedOf(def).some((p) => !e.requested.includes(p));
  if (e.version === def.version && !asksMore) return 'published';
  return e.decidedVersion === def.version && !asksMore ? 'update-rejected' : 'update';
}
