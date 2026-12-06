import { may } from './access';
import { useMiniappState } from './api';
import { useLive, type Badge } from './frame/live';
import type { AppManifest } from './registry';

export type { Badge };

/**
 * Badges of the given apps, by id (apps without one, or with nothing to show, are left out).
 * Worked out by each app's own code in its hidden frame (`frame/live.tsx`). Only apps granted
 * `app.badge` (and `app.storage`, the data it is worked out from) get one.
 */
export function useBadges(apps: AppManifest[]): Record<string, Badge> {
  const state = useMiniappState().data;
  const withBadge = apps.filter(
    (a) => a.badge && may(a, state, 'app.badge') && may(a, state, 'app.storage'),
  );
  const lives = useLive(withBadge.map((a) => a.id));
  const out: Record<string, Badge> = {};
  for (const a of withBadge) {
    const b = lives[a.id]?.badge;
    if (b !== undefined) out[a.id] = b;
  }
  return out;
}

/** Several badges as one (a folder's): their total, or a dot if any is only a dot. */
export function sumBadges(badges: (Badge | undefined)[]): Badge | undefined {
  const present = badges.filter((b): b is Badge => b !== undefined);
  if (!present.length) return undefined;
  const n = present.reduce<number>((s, b) => s + (b === true ? 0 : b), 0);
  return n > 0 ? n : true;
}
