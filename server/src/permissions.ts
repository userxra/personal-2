/**
 * The single home for authorization logic. Routes and services ask this module
 * "can this actor do X?"; nothing else compares roles directly.
 */
import type { NextFunction, Request, Response } from 'express';
import type {
  MiniappCatalogEntry,
  MiniappPermission,
  MiniappPermissionInfo,
  MiniappPermissionTier,
  Role,
} from '../../shared/types.js';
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

// ---------------------------------------------------------------- reserved folders

/**
 * Folders the app manages for an entry's attachments (`reservedFor`, see
 * entryAttachmentService) follow their entry: their names come from it and their place is
 * fixed, so Documents may not rename or move them. Deleting stays the owner's choice (the usual
 * "not empty" question applies), and files inside can be renamed, moved out or deleted freely.
 */
export type FolderChange = 'rename' | 'move' | 'delete';

export function folderChangeAllowed(
  folder: { reservedFor?: string | null },
  change: FolderChange,
): boolean {
  if (!folder.reservedFor) return true;
  return change === 'delete';
}

/**
 * An entry's attachments API may touch only files directly inside that entry's own folder,
 * never anything else in Documents.
 */
export function entryMayManageFile(
  entryFolder: { id: string } | null,
  file: { folderId: string | null },
): boolean {
  return !!entryFolder && file.folderId === entryFolder.id;
}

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
    description: 'Reads something about you from outside the app.',
  },
  system: {
    rank: 2,
    label: 'System',
    description: 'Reads what the site records about itself: other apps and time spent.',
  },
  kernel: {
    rank: 3,
    label: 'Kernel',
    description: 'Reaches into other apps and changes them. Total access within miniapps.',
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

/** The app was reviewed, is in the Store, and this permission was granted to it. */
export function miniappMay(
  entry: Pick<MiniappCatalogEntry, 'status' | 'granted'> | null | undefined,
  permission: MiniappPermission,
): boolean {
  return entry?.status === 'published' && entry.granted.includes(permission);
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
