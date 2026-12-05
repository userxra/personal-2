import { createContext, useContext } from 'react';
import type { MiniappPermission } from '../../../../../shared/types';
import type { MiniappCategory, MiniappDefinition, MiniappIconSpec } from './types';

/** What the site knows of an app in this build (for `system.apps`). */
export interface MiniappSummary {
  name: string;
  icon: MiniappIconSpec;
  description: string;
  version: string;
  category: MiniappCategory;
  author: string;
  system: boolean;
  /** What it asks for, with its reasons. */
  permissions: Partial<Record<MiniappPermission, string>>;
  /** Asked for at first launch, and it can't work without them. */
  required: MiniappPermission[];
  /** Asked for only when a feature first uses them. */
  askWhenUsed: MiniappPermission[];
  dataUse?: string;
}

/**
 * Places in the miniapps area an app may send the owner to: the miniapps screen (`home`), the
 * Store, the Wallpaper screen, an app's own screen (`app:<id>`) or its Store page (`store:<id>`).
 */
export type MiniappPlaceLink = 'home' | 'store' | 'wallpaper' | `app:${string}` | `store:${string}`;

export interface MiniappRuntime {
  definition: MiniappDefinition;
  /** Opens the app's own screen (from a widget). */
  open: () => void;
  /** Where it is shown: its own screen, or a widget on Home. */
  place: 'app' | 'widget';
  /** What it was granted (see `usePermission`). */
  grants: ReadonlySet<MiniappPermission>;
  /** A reviewer's trial run in Review: reads work, nothing is ever saved. */
  trial: boolean;
  /** What the site knows of an app in this build (for `system.apps`). */
  lookup: (id: string) => MiniappSummary | null;
  /** Goes to a place in the miniapps area (nothing happens in a trial run). */
  go: (to: MiniappPlaceLink) => void;
  /**
   * What the site opened the app for, if anything: a short `kind:id` string (Settings gets
   * `app:<id>` from a long press's "Miniapp info"). Null when it was just opened. Read it once,
   * for the first screen; it never carries anything private.
   */
  opened: string | null;
  /**
   * Asks the owner for a permission review granted, if they haven't allowed it (see
   * `useAskPermission`). Resolves true once allowed.
   */
  ask: (permission: MiniappPermission) => Promise<boolean>;
}

export const MiniappContext = createContext<MiniappRuntime | null>(null);

/** The miniapp this component belongs to. */
export function useMiniapp(): MiniappRuntime {
  const ctx = useContext(MiniappContext);
  if (!ctx) throw new Error('useMiniapp must be used inside a miniapp');
  return ctx;
}

/**
 * Sends the owner somewhere else in the miniapps area (see `MiniappPlaceLink`); apps never reach
 * the rest of the site. Does nothing in a reviewer's trial run.
 */
export function useOpenPlace(): (to: MiniappPlaceLink) => void {
  return useMiniapp().go;
}

/** Whether this app holds a permission (so it can leave out what it may not do). */
export function usePermission(permission: MiniappPermission): boolean {
  return useMiniapp().grants.has(permission);
}

/**
 * Asks the owner for a permission when a feature first needs it, as a phone does: a prompt with
 * what it allows and the app's reason. Resolves true if it is allowed (at once when it already
 * was), false if not, or if review didn't grant it. Call it from something the owner did (a tap),
 * never on opening. Normal permissions need no asking.
 */
export function useAskPermission(): (permission: MiniappPermission) => Promise<boolean> {
  return useMiniapp().ask;
}

const warned = new Set<string>();
/** Notes once in the console that an app used something it wasn't granted. */
export function deny(appId: string, permission: MiniappPermission) {
  const key = `${appId}|${permission}`;
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`Miniapp "${appId}" has not been granted "${permission}"; ignored.`);
}
