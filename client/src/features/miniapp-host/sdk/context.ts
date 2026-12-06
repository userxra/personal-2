import { createContext, useContext } from 'react';
import type { MiniappPermission } from '../../../../../shared/types';
import type { MiniappCategory, MiniappDefinition, MiniappIconImage } from './types';

/** What the site knows of an app in this build (for `system.apps`). */
export interface MiniappSummary {
  name: string;
  icon: MiniappIconImage;
  description: string;
  /** What it does, a few short lines (the Store page). */
  features: string[];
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
  /** With `app.internet`: the host names it talks to. */
  hosts: string[];
  dataUse?: string;
  /** It has a widget for Home and the miniapps screen. */
  hasWidget: boolean;
}

/**
 * Places in the miniapps area an app may send the owner to: the miniapps screen (`home`), the
 * Store and Wallpaper apps, Review (reviewers), an app's own screen (`app:<id>`), its Store page
 * (`store:<id>`), its Miniapp info in Settings (`info:<id>`) or its Review page (`review:<id>`).
 */
export type MiniappPlaceLink =
  | 'home'
  | 'store'
  | 'wallpaper'
  | 'review'
  | `app:${string}`
  | `store:${string}`
  | `info:${string}`
  | `review:${string}`;

export interface MiniappRuntime {
  definition: MiniappDefinition;
  /** Opens the app's own screen (from a widget). */
  open: () => void;
  /** Where it is shown: its own screen, or a widget on Home. */
  place: 'app' | 'widget';
  /** What it may use now: granted in review and allowed by the owner (see `usePermission`). */
  grants: ReadonlySet<MiniappPermission>;
  /** What review granted it, whether the owner allowed it yet or not. */
  reviewed: ReadonlySet<MiniappPermission>;
  /** A reviewer's trial run in Review: reads work, nothing is ever saved. */
  trial: boolean;
  /** What the site knows of an app in this build (for `system.apps`). */
  lookup: (id: string) => MiniappSummary | null;
  /** Goes to a place in the miniapps area (nothing happens in a trial run). */
  go: (to: MiniappPlaceLink) => void;
  /**
   * What the site opened the app for, if anything: a short `kind:id` string (Settings gets
   * `app:<id>` from a long press's "Miniapp info", `ask:<id>:<p1>+<p2>` for a permission
   * request, `pick:<id>` to choose files; the Store gets `app:<id>`). Null when it was just
   * opened. Read it once, for the first screen; it never carries anything private.
   */
  opened: string | null;
  /**
   * Asks the owner for permissions review granted, if they haven't allowed them, by opening
   * Settings on top (see `useAskPermission`). Resolves true once all are allowed.
   */
  ask: (permission: MiniappPermission | MiniappPermission[]) => Promise<boolean>;
  /** Asks once per opening, when a toolkit hook needs a permission the app doesn't hold. */
  autoAsk: (permission: MiniappPermission) => void;
  /** Whether it holds a permission now (the latest answer, even before a re-render). */
  holds: (permission: MiniappPermission) => boolean;
  /** Opens Settings to choose the folders and files it may read (`documents.read`). */
  pickDocuments: () => Promise<boolean>;
  /** Set when the app was opened on top of another one (Settings for a request): closes it. */
  close?: () => void;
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
 * Asks the owner for permissions when a feature needs them, as a phone does: Settings opens on
 * top, on a page with just those permissions to turn on, and closes back to the app. Resolves
 * true if all are allowed (at once when they already were), false if not, or if review didn't
 * grant them. Call it from something the owner did (a tap). Normal permissions need no asking;
 * the toolkit's hooks also ask by themselves, once per opening, when they need one.
 */
export function useAskPermission(): (
  permission: MiniappPermission | MiniappPermission[],
) => Promise<boolean> {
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
