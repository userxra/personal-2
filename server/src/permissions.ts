/**
 * The single home for authorization logic. Routes and services ask this module
 * "can this actor do X?"; nothing else compares roles directly.
 */
import type { NextFunction, Request, Response } from 'express';
import type {
  MiniappCatalogEntry,
  MiniappConsent,
  MiniappPermission,
  MiniappPermissionInfo,
  MiniappPermissionTier,
  Role,
} from '../../shared/types.js';
import { readFileSync } from 'node:fs';
import { forbidden, unauthorized } from './lib/errors.js';

export interface AuthUser {
  id: string;
  role: Role;
}

/**
 * `content:manage-own` covers everything in a person's own space (journal, writing, tasks, inbox,
 * search, prefs). Content is stored under users/{uid}, so nobody, admins included, can reach
 * another user's content through the API.
 */
export type Permission =
  | 'content:manage-own'
  | 'users:read'
  | 'users:update'
  /** Review miniapps: grant their permissions, publish them to the Store or take them out. */
  | 'miniapps:review';

const ROLE_RANK: Record<Role, number> = { user: 0, admin: 1, superadmin: 2 };

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  user: ['content:manage-own'],
  admin: ['content:manage-own', 'users:read', 'users:update', 'miniapps:review'],
  superadmin: ['content:manage-own', 'users:read', 'users:update', 'miniapps:review'],
};

export const isRole = (value: unknown): value is Role =>
  typeof value === 'string' && value in ROLE_RANK;

export function can(actor: Pick<AuthUser, 'role'>, permission: Permission): boolean {
  return ROLE_PERMISSIONS[actor.role]?.includes(permission) ?? false;
}

/**
 * Rules for changing another user's role / disabled flag:
 * - needs `users:update`
 * - never your own account (prevents locking yourself or the last super admin out)
 * - superadmins may change anyone; others only users ranked strictly below them,
 *   and may only grant roles ranked strictly below their own.
 */
export function canModifyUser(
  actor: AuthUser,
  target: { id: string; role: Role },
  change: { role?: Role; disabled?: boolean },
): boolean {
  if (!can(actor, 'users:update')) return false;
  if (actor.id === target.id) return false;
  if (actor.role === 'superadmin') return true;
  if (ROLE_RANK[target.role] >= ROLE_RANK[actor.role]) return false;
  if (change.role !== undefined && ROLE_RANK[change.role] >= ROLE_RANK[actor.role]) return false;
  return true;
}

/** Route guard. Must run after `authenticate`. */
export const requirePermission =
  (permission: Permission) => (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!can(req.user, permission)) return next(forbidden());
    next();
  };

// ---------------------------------------------------------------- storage allowances

const GB = 1024 * 1024 * 1024;

/**
 * How much each role may store, checked by the server on every upload (storageUsageService).
 * - `documents`: the owner's own files and folders in Documents (managed folders not counted);
 * - `entries`: all entry attachments together (each entry also has its own limits).
 * Miniapp files have their own limits (`LIMITS` in miniappFileService), the same for everyone.
 * The role comes from the verified access token, so nobody can raise their own allowance.
 */
export const STORAGE_QUOTAS: Record<Role, { documents: number; entries: number }> = {
  user: { documents: 1 * GB, entries: 1 * GB },
  admin: { documents: 1 * GB, entries: 1 * GB },
  superadmin: { documents: 5 * GB, entries: 5 * GB },
};

/** The allowances of an actor; an unknown or missing role gets the smallest. */
export const storageQuota = (actor: { role?: Role | null }) =>
  STORAGE_QUOTAS[actor.role && isRole(actor.role) ? actor.role : 'user'];

// ---------------------------------------------------------------- managed folders

/**
 * Folders the site manages for something else (`reservedFor`, see reservedFolders.ts):
 * - containers: `entries`, `entries:<kind>` and `miniapps` (Entries, Journal..., AppData);
 * - owner folders: `<kind>:<entry id>` (an entry's attachments) and `miniapps:<app id>` (a
 *   miniapp's files).
 * Documents shows them but can't change them: no renaming, moving or deleting a managed folder,
 * nothing uploaded, moved or made inside one, and the files in an owner folder can't be renamed,
 * moved or deleted there (starring and tagging them is fine). Those files are managed by their
 * entry or miniapp, which go through their own narrow APIs (`managed` in the services).
 */
export type FolderChange = 'rename' | 'move' | 'delete' | 'addInto';
export type FileChange = 'rename' | 'move' | 'delete' | 'organize';

const CONTAINER_KEYS = /^(entries|entries:[a-z]+|miniapps)$/;

/** The folder holds one entry's or one miniapp's own files. */
export const isOwnerFolder = (folder: { reservedFor?: string | null } | null | undefined) =>
  !!folder?.reservedFor && !CONTAINER_KEYS.test(folder.reservedFor);

/** What Documents may do to a folder (internal services pass `managed` and skip this). */
export function folderChangeAllowed(
  folder: { reservedFor?: string | null },
  _change: FolderChange,
): boolean {
  return !folder.reservedFor;
}

/** What Documents may do to a file in `folder` (null: the top level). */
export function fileChangeAllowed(
  folder: { reservedFor?: string | null } | null,
  change: FileChange,
): boolean {
  return change === 'organize' || !isOwnerFolder(folder);
}

/**
 * An entry's attachments API may touch only files directly inside that entry's own folder,
 * never anything else in Documents. The same goes for a miniapp and its folder.
 */
export function entryMayManageFile(
  entryFolder: { id: string } | null,
  file: { folderId: string | null },
): boolean {
  return !!entryFolder && file.folderId === entryFolder.id;
}
export const miniappMayManageFile = entryMayManageFile;

// ---------------------------------------------------------------- miniapp permissions

/**
 * Every permission a miniapp can ask for, like an operating system's, from the lowest tier to
 * the highest. A miniapp gets only what its reviewer granted (`granted` in its review, stored in
 * the global `miniappCatalog`); whatever it asks for beyond that does nothing. The host enforces
 * the `normal` ones on the screen (no widget without `app.widget`...) and the server refuses
 * saving data without `app.storage` and every gateway call (`/api/miniapps/apps/:id/gateway`)
 * without its permission.
 *
 * Miniapps are built into the site and run in its own page (there is no separate origin), so
 * the boundary also relies on review and on lint (they may import only the toolkit and may not
 * use fetch, storage or cookies directly): a reviewed app can do only what its toolkit offers.
 */
export const MINIAPP_TIERS: Record<
  MiniappPermissionTier,
  { rank: number; label: string; description: string }
> = {
  normal: {
    rank: 0,
    label: 'Normal',
    description: 'Stays inside its own box: its data, its icon and its widget.',
  },
  sensitive: {
    rank: 1,
    label: 'Sensitive',
    description:
      'Reads something about you from outside the app, reads your files, or keeps files in your Documents.',
  },
  system: {
    rank: 2,
    label: 'System',
    description: 'Reads what the site records about miniapps: other apps, time spent, storage.',
  },
  kernel: {
    rank: 3,
    label: 'Kernel',
    description:
      'Reaches into other apps and changes them. Only for system apps: no other miniapp can ask for it.',
  },
};

const PERMISSIONS: Record<MiniappPermission, Omit<MiniappPermissionInfo, 'id'>> = {
  'app.storage': {
    tier: 'normal',
    label: 'Save its own data',
    description: 'Keeps one value of its own, synced to your account. It sees no other data.',
  },
  'app.widget': {
    tier: 'normal',
    label: 'Show a widget',
    description: 'A small card on Home and on the miniapps screen, when you add it.',
  },
  'app.badge': {
    tier: 'normal',
    label: 'Badge its icon',
    description: 'A red number or dot on its icon, worked out from its own data.',
  },
  'app.liveIcon': {
    tier: 'normal',
    label: 'Change its icon',
    description: 'Its icon follows its own data (a mascot’s mood, say).',
  },
  'app.fullScreen': {
    tier: 'normal',
    label: 'Use the whole screen',
    description: 'Draws its screen without the title bar and colours the phone’s status bar.',
  },
  'app.notify': {
    tier: 'normal',
    label: 'Show short messages',
    description: 'Brief notes at the bottom of the screen, with at most one action.',
  },
  'app.internet': {
    tier: 'normal',
    label: 'Use the internet',
    description:
      'Talks to the web addresses listed for it and approved in Review (shown with this permission), through the site. Nothing else on the internet.',
  },
  'app.files': {
    tier: 'sensitive',
    label: 'Keep files',
    description:
      'Uploads files (pictures, say) into its own folder in Documents (AppData / its id) and reads them back. It sees no other files, and has a size limit.',
  },
  'documents.read': {
    tier: 'sensitive',
    label: 'Read files you choose',
    description:
      'Reads only the folders and files you pick for it in Documents, to read only. Nothing else in Documents, and never miniapps’ or entries’ folders, or the vault.',
  },
  'account.profile': {
    tier: 'sensitive',
    label: 'Read your name',
    description: 'Your display name and when your account was created.',
  },
  'system.apps': {
    tier: 'system',
    label: 'See your miniapps',
    description: 'Which miniapps exist, which are in the Store and which you have.',
  },
  'system.usage.miniapps': {
    tier: 'system',
    label: 'Read time spent in miniapps',
    description:
      'How long you spent where in the miniapps area: on its screen, in the Store and in each app, by day.',
  },
  'system.storage': {
    tier: 'system',
    label: 'Read miniapps’ storage use',
    description:
      'How much space miniapps take: each app’s saved data and files, against their limits (sizes and counts, never contents). Nothing outside miniapps.',
  },
  'kernel.apps': {
    tier: 'kernel',
    label: 'Manage other apps',
    description:
      'Adds and removes other miniapps from your screen, shows their widgets on Home, and deletes their saved data and files.',
  },
  'documents.all': {
    tier: 'sensitive',
    special: true,
    label: 'Read all your files',
    description:
      'Every file and folder of your own in Documents, now and later, to read only. Not miniapps’ or entries’ folders, nor the vault. Like a phone’s “all files access”.',
  },
  'system.wallpaper': {
    tier: 'system',
    label: 'Change the wallpaper',
    description:
      'Sets the miniapps screen’s wallpaper, and keeps its pictures (up to 15) in Documents › AppData › wallpaper.',
  },
  'kernel.permissions': {
    tier: 'kernel',
    label: 'Change what apps may do',
    description:
      'Turns other miniapps’ permissions on or off for you, and changes which of your files they may read.',
  },
  'kernel.appData': {
    tier: 'kernel',
    label: 'Read and change other apps’ data',
    description:
      'Every other miniapp’s saved data, to read and to overwrite. Only for tools such as backups.',
  },
};

export const MINIAPP_PERMISSIONS: MiniappPermissionInfo[] = (
  Object.entries(PERMISSIONS) as [MiniappPermission, Omit<MiniappPermissionInfo, 'id'>][]
)
  .map(([id, p]) => ({ id, ...p }))
  .sort((a, b) => MINIAPP_TIERS[a.tier].rank - MINIAPP_TIERS[b.tier].rank);

export const isMiniappPermission = (v: string): v is MiniappPermission =>
  Object.hasOwn(PERMISSIONS, v);

/**
 * A kernel-tier permission: reserved for system apps (and kernel apps, which hold everything).
 * No other miniapp may ask for one, be granted one or use one, whatever its catalog entry says.
 */
export const isKernelPermission = (permission: MiniappPermission): boolean =>
  PERMISSIONS[permission]?.tier === 'kernel';

/**
 * The app was reviewed, is in the Store, and this permission was granted to it; a kernel-tier
 * one only to a system app. Every server check of a miniapp's permission goes through here.
 */
export function miniappMay(
  entry: Pick<MiniappCatalogEntry, 'status' | 'granted' | 'system'> | null | undefined,
  permission: MiniappPermission,
): boolean {
  if (entry?.status !== 'published' || !entry.granted.includes(permission)) return false;
  return !isKernelPermission(permission) || !!entry.system;
}

/** Each permission's tier, for the client (`MiniappState.tiers`). */
export const MINIAPP_PERMISSION_TIERS = Object.fromEntries(
  Object.entries(PERMISSIONS).map(([id, p]) => [id, p.tier]),
) as Record<MiniappPermission, MiniappPermissionTier>;

/**
 * Whether a permission needs the owner's own consent on top of the reviewer's grant, as a
 * phone's "dangerous" permissions do: everything above the normal tier. Normal ones are granted
 * with the app, like a phone's install-time permissions.
 */
export const needsConsent = (permission: MiniappPermission): boolean =>
  PERMISSIONS[permission]?.tier !== 'normal';

/**
 * What an app may do for this owner right now: the reviewer granted it (`miniappMay`) and, for a
 * permission that needs consent, the owner allowed it. System apps (Settings, Storage) come with
 * the site and hold what was granted without being asked, as a phone's own apps do.
 */
export function miniappAllowed(
  entry: Pick<MiniappCatalogEntry, 'status' | 'granted' | 'system'> | null | undefined,
  consent: MiniappConsent | null | undefined,
  permission: MiniappPermission,
): boolean {
  if (!miniappMay(entry, permission)) return false;
  if (!needsConsent(permission) || entry?.system) return true;
  return consent?.[permission] === 'granted';
}

/**
 * What a reviewer may grant: only permissions that exist, and only ones the app asked for
 * (nothing is ever granted that the app didn't declare and explain).
 */
export function grantable(
  requested: readonly string[],
  granted: readonly string[],
): granted is MiniappPermission[] {
  return granted.every((p) => isMiniappPermission(p) && requested.includes(p));
}

/** What a miniapp may ask for at all: kernel-tier permissions only if it is a system app. */
export const mayRequest = (requested: readonly MiniappPermission[], system: boolean): boolean =>
  system || !requested.some(isKernelPermission);

/**
 * A host name an app may list for `app.internet`: a public DNS name with a dot (no IP address,
 * no port, no `localhost`), lower case.
 */
export const isInternetHost = (h: unknown): h is string =>
  typeof h === 'string' &&
  h.length <= 253 &&
  /^(?=.*[a-z])([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h) &&
  !/(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/.test(h);

/** At most this many hosts per app. */
export const MAX_INTERNET_HOSTS = 10;

// ---------------------------------------------------------------- kernel apps

/**
 * Kernel apps (client/kernel/<id>/): the parts of the miniapps framework that are built as apps
 * (the launcher, the window around a running app, the permission controller), like a phone's
 * platform-signed privileged apps. They come with the site's own code, are never in the
 * catalog, the Store or Review, have no icon, can't be removed, and hold every miniapp
 * permission without being asked.
 *
 * The list is shared with the client: `shared/kernelApps.json`, the one place a kernel app is
 * registered (the client refuses a kernel app folder that isn't listed there). It is read once
 * at start, from the same relative place in `src/` and in the built `dist/`.
 */
export const KERNEL_APPS: readonly string[] = Object.freeze(
  JSON.parse(
    readFileSync(new URL('../../shared/kernelApps.json', import.meta.url), 'utf8'),
  ) as string[],
);

export const isKernelApp = (appId: string): boolean => KERNEL_APPS.includes(appId);

/** A kernel app holds every permission; a miniapp holds what `miniappAllowed` says. */
export const kernelAppMay = (appId: string, _permission: MiniappPermission): boolean =>
  isKernelApp(appId);

/**
 * Ids no miniapp may take, and that review, the Store, consent and other apps' kernel tools
 * never act on: the host's own Review, and the kernel apps.
 */
export const isReservedAppId = (appId: string): boolean => appId === 'review' || isKernelApp(appId);
