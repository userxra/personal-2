import type { MiniappPermission } from '../../../../../../shared/types';
import type { MiniappSummary } from '../context';
import type { MiniappDefinition, MiniappCode } from '../types';

/**
 * What the site and an app's frame say to each other (`bridge.ts` in the frame,
 * `frame/FrameHost.tsx` in the site). Types only.
 */

/** How the frame lays out its page: under the site's title bar, the whole page, on top... */
export type FrameLayout = 'page' | 'full' | 'layer' | 'trial' | 'widget' | 'background';

/** What the site tells a frame when it starts (its answer to `ready`). */
export interface FrameInit {
  /** The app's manifest, its icon ready to show. */
  manifest: Omit<MiniappDefinition, keyof MiniappCode>;
  place: 'app' | 'widget' | 'background';
  layout: FrameLayout;
  trial: boolean;
  grants: MiniappPermission[];
  reviewed: MiniappPermission[];
  /** What the site opened it for (`kind:id`), checked by the site. */
  opened: string | null;
  /** It was opened on top of another app and may close itself (Settings for a request). */
  closable: boolean;
  /** Names, icons and Store details of the apps in this build (`lookup`). */
  apps: Record<string, MiniappSummary>;
  /** Changes it hadn't saved when last closed (offline). */
  pending: unknown;
  /** The site's `<html>` class (light or dark). */
  theme: string;
  insets: FrameInsets;
}

/** The phone's safe areas the frame touches, in pixels. */
export interface FrameInsets {
  /** The site's page margin at this width, so the app lines up with the title bar. */
  pagePadding: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** A frame's answer to whether its permissions changed (`grants` event, `ask` reply). */
export interface FrameGrants {
  grants: MiniappPermission[];
  reviewed: MiniappPermission[];
}

/** What a background frame works out: the icon's badge and live picture. */
export interface FrameLive {
  badge: number | boolean | null;
  icon: {
    /** SVG markup of the live picture (shown only as an image). */
    svg?: string;
    background?: string;
    gradient?: readonly [string, string];
    color?: string;
    fill?: boolean;
  } | null;
}
