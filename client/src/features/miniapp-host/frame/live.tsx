import { useEffect, useMemo, useSyncExternalStore } from 'react';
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
 */
export type Badge = number | true;

export interface Live {
  badge?: Badge;
  icon?: Partial<IconLook>;
}

let lives: Record<string, Live> = {};
const wanted = new Map<string, number>();
let wantedKey = '';
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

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
  lives = { ...lives, [appId]: out };
  changed();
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

/** The hidden frames working out badges and live icons for the apps on screen. */
export function BackgroundFrames() {
  const key = useSyncExternalStore(subscribe, () => wantedKey);
  const state = useMiniappState().data;
  const apps = useMemo(
    () =>
      (key ? key.split(',') : [])
        .map((id) => miniappById(id))
        .filter(
          (a): a is NonNullable<typeof a> =>
            !!a &&
            !!state?.apps[a.id]?.enabled &&
            may(a, state, 'app.storage') &&
            ((a.badge && may(a, state, 'app.badge')) ||
              (a.liveIcon && may(a, state, 'app.liveIcon'))),
        ),
    [key, state],
  );
  const ids = apps.map((a) => a.id).join(',');
  useEffect(() => {
    // Apps no longer worked out (taken off, or a permission turned off) show their usual icon.
    const keep = new Set(ids ? ids.split(',') : []);
    if (Object.keys(lives).every((id) => keep.has(id))) return;
    lives = Object.fromEntries(Object.entries(lives).filter(([id]) => keep.has(id)));
    changed();
  }, [ids]);
  return (
    <>
      {apps.map((a) => (
        <FrameHost key={a.id} app={a} place="background" layout="background" />
      ))}
    </>
  );
}
