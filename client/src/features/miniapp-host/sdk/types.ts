import type { ComponentType, LazyExoticComponent } from 'react';
import type { MiniappPermission } from '../../../../../shared/types';

export type { MiniappPermission };

/** Where an app sits in the Store. */
export type MiniappCategory = 'health' | 'productivity' | 'learning' | 'insights' | 'tools' | 'fun';

type Lazyable<P> = ComponentType<P> | LazyExoticComponent<ComponentType<P>>;

/** An icon picture: an SVG component taking a class and stroke width (lucide icons fit). */
export type Glyph = ComponentType<{ className?: string; strokeWidth?: string | number }>;

/**
 * An app's icon colours, in its `manifest.json`. The picture itself is the app's `icon.svg`,
 * drawn in `color` (`currentColor` in the SVG) on `background` (`var(--icon-bg)` in the SVG).
 */
export interface MiniappIconSpec {
  /** Icon colour (e.g. '#22a38a'). */
  background: string;
  /** Optional: a two-colour gradient, top left to bottom right (e.g. ['#5fe0c4', '#14917a']). */
  gradient?: readonly [string, string];
  /** Colour of the picture. Default white. */
  color?: string;
  /** Optional: the picture is drawn edge to edge (cut to the icon's shape), not a symbol. */
  fill?: boolean;
}

/** An app's icon as the site shows it: the picture ready for `<img src>`, and its colours. */
export interface MiniappIconImage {
  /** A `data:image/svg+xml` address of the picture, colours filled in. */
  image: string;
  background: string;
  gradient?: readonly [string, string];
  fill?: boolean;
}

/**
 * What an app is and asks for: its `manifest.json`. Plain data, read by the site without
 * running any of the app's code (see client/miniapps/README.md).
 */
export interface MiniappManifest<T = unknown> {
  /** Lower-case letters, digits and dashes; the folder name. Never change it: data is kept under it. */
  id: string;
  /** Shown under the icon, in the Store and on its screen. Short (one or two words). */
  name: string;
  /** One sentence: under its name in the Store. */
  description: string;
  /** Optional: a few short points for its Store page ("About this app"). */
  about?: string[];
  /** `major.minor.patch`. Raise it with every change (a new version goes back to Review). */
  version: string;
  category: MiniappCategory;
  /** Who made it. */
  author: string;
  /** Optional: a system app (Settings, Storage): on every screen once published, can't be removed. */
  system?: boolean;
  /** Every permission it needs, each with the reason shown to the reviewer and in the Store. */
  permissions: Partial<Record<MiniappPermission, string>>;
  /** Optional: permissions it can't work without (asked at first launch; no means not opening). */
  required?: MiniappPermission[];
  /** Optional: permissions asked only when the feature using them is first used. */
  askWhenUsed?: MiniappPermission[];
  /**
   * With `app.internet`: the host names it talks to (`api.example.com`), approved in Review.
   * Nothing else on the internet answers it.
   */
  hosts?: string[];
  /** What it keeps in its data, in a sentence (the Store's "Data" section). */
  dataUse?: string;
  icon: MiniappIconSpec;
  /** Optional: its screen fills the page, with no title bar above it. */
  fullScreen?: boolean;
  /** Its code has a Home widget (`Widget`). */
  widget: boolean;
  /** Its code works out a badge (`badge`). */
  badge: boolean;
  /** Its code works out a live icon (`liveIcon`). */
  liveIcon: boolean;
  /** The data a fresh install starts with (what `useAppData()` returns before anything is saved). */
  initialData: T;
}

/** The parts of the icon a live icon changes. */
export interface MiniappLiveIcon {
  /** A picture drawn in place of `icon.svg` (an SVG component; a lucide icon works). */
  glyph?: Glyph;
  background?: string;
  gradient?: readonly [string, string];
  color?: string;
  fill?: boolean;
}

/** What an app's code is: its `index.ts` default export, `defineMiniapp({...})`. */
export interface MiniappCode<T = unknown> {
  /** The app's screen. Load it lazily: `lazy(() => import('./App'))`. */
  App: Lazyable<object>;
  /** Optional Home widget (a small card); `"widget": true` in the manifest. */
  Widget?: Lazyable<object>;
  /**
   * Optional: a red badge on the app's icon, worked out from its data: a number, `true` (a dot),
   * or 0 / false / null (none). `"badge": true` in the manifest. Keep it quick.
   */
  badge?: (data: T, now: Date) => number | boolean | null;
  /**
   * Optional: an icon that follows the app's data. Return the parts that change, or null for the
   * usual icon. `"liveIcon": true` in the manifest. Keep it quick.
   */
  liveIcon?: (data: T, now: Date) => MiniappLiveIcon | null;
  /**
   * Optional: combine this device's unsaved data with newer data from another device (after
   * being offline, for instance). Without it, this device's data wins.
   */
  merge?: (server: T, local: T) => T;
}

/** The whole app as it runs (in its own sandboxed frame): its manifest and its code. */
export type MiniappDefinition<T = unknown> = Omit<MiniappManifest<T>, 'icon'> &
  MiniappCode<T> & { icon: MiniappIconImage };

/** Declares a miniapp's code (its `index.ts` default export). */
export function defineMiniapp<T>(code: MiniappCode<T>): MiniappCode<T> {
  if (!code || !code.App) throw new Error('defineMiniapp needs an App');
  return code;
}
