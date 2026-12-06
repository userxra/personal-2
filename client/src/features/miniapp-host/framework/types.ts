import type { ComponentType, LazyExoticComponent } from 'react';

/**
 * Roles, as a phone's: a part of the miniapps area that one kernel app draws (Android's
 * RoleManager gives the home screen to one launcher). Each role has exactly one holder, and
 * what it gets as props is listed here. Adding a role: docs/miniapps/KERNEL.md.
 */
export interface KernelRoles {
  /** The miniapps screen at /miniapps: icons, folders, widgets, wallpaper (a phone's launcher). */
  home: object;
  /** Miniapps' widgets on the site's Home page (a launcher's widget host). */
  homeWidgets: object;
  /** The window around one running miniapp at /miniapps/:appId (a phone's system UI). */
  appWindow: { appId: string };
}

export type KernelRole = keyof KernelRoles;

type Drawn<P> = ComponentType<P> | LazyExoticComponent<ComponentType<P>>;

/** What a kernel app declares (`client/kernel/<id>/index.ts`, default export). */
export interface KernelAppDefinition {
  /** The folder name; one of KERNEL_APP_IDS (the server's `KERNEL_APPS`). */
  id: KernelAppId;
  /** For the docs and errors only: a kernel app has no icon and no place in the Store. */
  name: string;
  description: string;
  version: string;
  /** The roles it holds, each with what it draws (lazy, so it loads only where it is shown). */
  roles: { [R in KernelRole]?: Drawn<KernelRoles[R]> };
}

/**
 * Every kernel app. It must match `KERNEL_APPS` in server/src/permissions.ts, which is what
 * makes the server let them through with every permission, and keeps miniapps off these ids.
 */
export const KERNEL_APP_IDS = ['launcher', 'system-ui'] as const;
export type KernelAppId = (typeof KERNEL_APP_IDS)[number];

export const isKernelAppId = (id: string): id is KernelAppId =>
  (KERNEL_APP_IDS as readonly string[]).includes(id);

/** Declares a kernel app (checked when the site loads). */
export function defineKernelApp(def: KernelAppDefinition): KernelAppDefinition {
  if (!isKernelAppId(def.id))
    throw new Error(
      `Kernel app "${def.id}" isn't listed in KERNEL_APP_IDS (client) and KERNEL_APPS (server)`,
    );
  if (!/^\d+\.\d+\.\d+$/.test(def.version))
    throw new Error(`Kernel app "${def.id}": version must look like 1.0.0`);
  return def;
}
