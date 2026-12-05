import { useSyncExternalStore } from 'react';
import type { MiniappPlace } from '../../../../shared/types';

/**
 * Where in the miniapps area the screen is, for active time (`MiniappPlace`): read from the
 * address, plus the part of an app that the app names itself with the toolkit's `useView`.
 */
let view: { appId: string; name: string } | null = null;
const listeners = new Set<() => void>();

/** Called by the toolkit's `useView` (null when the named part goes away). */
export function setAppView(appId: string, name: string | null) {
  const next = name ? { appId, name } : null;
  if (next?.appId === view?.appId && next?.name === view?.name) return;
  if (!next && view && view.appId !== appId) return; // another app's part is showing now
  view = next;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

const ID = /^[a-z][a-z0-9-]{1,39}$/;
const VIEW = /^[a-z0-9-]{1,40}$/;

/** The place for an address in the miniapps area (null elsewhere). */
export function placeOf(
  pathname: string,
  current: { appId: string; name: string } | null = null,
): MiniappPlace | null {
  const [first, second, third] = pathname.split('/').filter(Boolean);
  if (first !== 'miniapps') return null;
  if (!second) return 'screen';
  if (second === 'wallpaper') return 'wallpaper';
  if (second === 'store' || second === 'review')
    return third && ID.test(third) ? `${second}:${third}` : second;
  if (!ID.test(second)) return 'screen';
  const name = current?.appId === second && VIEW.test(current.name) ? current.name : null;
  return name ? `app:${second}:${name}` : `app:${second}`;
}

/** The place on screen now (re-renders when an app names another part of itself). */
export function useMiniappPlace(pathname: string): MiniappPlace | null {
  const current = useSyncExternalStore(subscribe, () => view);
  return placeOf(pathname, current);
}
