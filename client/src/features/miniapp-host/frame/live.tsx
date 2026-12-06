import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { queryClient } from '../../../lib/queryClient';
import { may } from '../access';
import { useMiniappState } from '../api';
import type { IconLook } from '../MiniappIcon';
import { isIconColor, miniappById, svgImage } from '../registry';
import type { FrameLive } from '../sdk/frame/protocol';
import { FrameHost } from './FrameHost';

/**
 * Badges and live icons. They are worked out by the app's own code from its data, so they too
 * run only in the app's frame: a hidden one per app whose icon is on screen (`BackgroundFrames`,
 * mounted once by the site). What the frame sends is checked here: a badge is a number or a dot,
 * colours are `#hex`, and the picture is SVG shown only as an image.
 *
 * What was last worked out is kept (with the site's query cache, so on this device only, dropped
 * on sign-out and with each deploy): the screen shows it at once on every opening, and the frames
 * only correct it if it changed. Frames stay a while after the screen is left, so coming back
 * doesn't start them all again.
 */
export type Badge = number | true;

export interface Live {
  badge?: Badge;
  icon?: Partial<IconLook>;
}

/** How long frames keep working after nothing on screen shows their app. */
const LINGER = 3 * 60_000;
const wanted = new Map<string, number>();
let wantedKey = '';
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Where the last badges and live icons are kept between visits (and launches). */
const CACHE_KEY = ['miniapp-live'] as const;
let lives: Record<string, Live> = queryClient.getQueryData<Record<string, Live>>(CACHE_KEY) ?? {};
// The kept copy is restored from the device after the page starts: take it if nothing newer is.
queryClient.getQueryCache().subscribe((e) => {
  if (e.query.queryKey[0] !== CACHE_KEY[0]) return;
  // Signed out (the cache is cleared): nothing kept.
  if (e.type === 'removed') {
    lives = {};
    return changed();
  }
  if (e.type !== 'added') return;
  const kept = e.query.state.data as Record<string, Live> | undefined;
  if (!kept || typeof kept !== 'object') return;
  lives = { ...kept, ...lives };
  changed();
});
function keep(next: Record<string, Live>) {
  lives = next;
  queryClient.setQueryData(CACHE_KEY, next);
  changed();
}

/** Takes what a background frame sent, keeping only what is well formed. */
export function setLive(appId: string, sent: unknown) {
  const app = miniappById(appId);
  if (!app || !sent || typeof sent !== 'object') return;
  const { badge, icon } = sent as Partial<FrameLive>;
  const out: Live = {};
  if (badge === true) out.badge = true;
  else if (typeof badge === 'number' && Number.isFinite(badge) && badge >= 1)
    out.badge = Math.min(Math.floor(badge), 999);
  if (icon && typeof icon === 'object') {
    const look: Partial<IconLook> = {};
    if (isIconColor(icon.background)) look.background = icon.background;
    if (
      Array.isArray(icon.gradient) &&
      icon.gradient.length === 2 &&
      icon.gradient.every(isIconColor)
    )
      look.gradient = [icon.gradient[0]!, icon.gradient[1]!];
    if (typeof icon.fill === 'boolean') look.fill = icon.fill;
    const color = isIconColor(icon.color) ? icon.color : app.icon.color;
    if (typeof icon.svg === 'string' && icon.svg.length < 200_000 && /^\s*<svg\b/.test(icon.svg))
      look.image = svgImage(icon.svg, color, look.background ?? app.icon.background);
    out.icon = look;
  }
  if (JSON.stringify(out) === JSON.stringify(lives[appId])) return;
  keep({ ...lives, [appId]: out });
}

/**
 * Badges and live icons of these apps (each kept worked out while anything shows it). Only apps
 * granted `app.badge` or `app.liveIcon` (and `app.storage`, their data) get them.
 */
export function useLive(appIds: string[]): Record<string, Live> {
  const key = [...new Set(appIds)].sort().join(',');
  useEffect(() => {
    const ids = key ? key.split(',') : [];
    ids.forEach((id) => wanted.set(id, (wanted.get(id) ?? 0) + 1));
    wantedKey = [...wanted.keys()].sort().join(',');
    changed();
    return () => {
      ids.forEach((id) => {
        const n = (wanted.get(id) ?? 1) - 1;
        if (n > 0) wanted.set(id, n);
        else wanted.delete(id);
      });
      wantedKey = [...wanted.keys()].sort().join(',');
      changed();
    };
  }, [key]);
  return useSyncExternalStore(subscribe, () => lives);
}

/** Runs `fn` when the page is idle (a short delay where there is no idle callback). */
function whenIdle(fn: () => void): () => void {
  if ('requestIdleCallback' in window) {
    const id = window.requestIdleCallback(fn, { timeout: 1200 });
    return () => window.cancelIdleCallback(id);
  }
  const t = setTimeout(fn, 250);
  return () => clearTimeout(t);
}

/**
 * The hidden frames working out badges and live icons for the apps on screen. A frame starts
 * when the page is idle (what was kept is already shown, so opening the screen stays smooth) and
 * stays a few minutes after its app leaves the screen.
 */
export function BackgroundFrames() {
  const key = useSyncExternalStore(subscribe, () => wantedKey);
  const state = useMiniappState().data;
  /** Apps whose frame runs, with when they were last wanted (0: wanted now). */
  const [running, setRunning] = useState<Record<string, number>>({});

  // Newly wanted apps start when the page is idle; apps no longer wanted linger, then stop.
  useEffect(() => {
    const ids = key ? key.split(',') : [];
    const now = Date.now();
    setRunning((r) => {
      const next: Record<string, number> = {};
      for (const [id, at] of Object.entries(r)) if (!ids.includes(id)) next[id] = at || now;
      for (const id of ids) if (id in r) next[id] = 0;
      return next;
    });
    const fresh = ids.filter((id) => !(id in running));
    const cancel = fresh.length
      ? whenIdle(() =>
          setRunning((r) => ({ ...r, ...Object.fromEntries(fresh.map((id) => [id, 0])) })),
        )
      : () => {};
    const sweep = setInterval(() => {
      const cut = Date.now() - LINGER;
      setRunning((r) => {
        const gone = Object.entries(r).filter(([, at]) => at && at < cut);
        if (!gone.length) return r;
        const next = { ...r };
        gone.forEach(([id]) => delete next[id]);
        return next;
      });
    }, 30_000);
    return () => {
      cancel();
      clearInterval(sweep);
    };
    // `running` is read only to see which apps are new.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  /** Whether an app may have a badge or a live icon at all now. */
  const worksOut = (a: NonNullable<ReturnType<typeof miniappById>>) =>
    !!state?.apps[a.id]?.enabled &&
    may(a, state, 'app.storage') &&
    ((!!a.badge && may(a, state, 'app.badge')) || (!!a.liveIcon && may(a, state, 'app.liveIcon')));

  const runningKey = Object.keys(running).sort().join(',');
  const apps = useMemo(
    () =>
      (runningKey ? runningKey.split(',') : [])
        .map((id) => miniappById(id))
        .filter((a): a is NonNullable<typeof a> => !!a && worksOut(a)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runningKey, state],
  );

  // What was kept for apps that can't have it any more (taken off, a permission turned off)
  // goes: they show their usual icon. Nothing is dropped before the state is known.
  useEffect(() => {
    if (!state) return;
    const stale = Object.keys(lives).filter((id) => {
      const a = miniappById(id);
      return !a || !worksOut(a);
    });
    if (!stale.length) return;
    const next = { ...lives };
    stale.forEach((id) => delete next[id]);
    keep(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <>
      {apps.map((a) => (
        <FrameHost key={a.id} app={a} place="background" layout="background" />
      ))}
    </>
  );
}
