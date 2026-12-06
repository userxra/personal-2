import type {
  DocumentFile,
  MiniappConsent,
  MiniappPermission,
  MiniappData,
  MiniappFolder,
  MiniappInstall,
  MiniappSettings,
  MiniappState,
  MiniappWallpaper,
  MiniappWallpapers,
} from '../../../shared/types.js';
import * as repo from '../data/miniappRepo.js';
import * as storage from '../data/storage.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import {
  MINIAPP_PERMISSION_TIERS,
  isReservedAppId,
  kernelAppMay,
  miniappAllowed,
  miniappMay,
  needsConsent,
} from '../permissions.js';
import { notifyChange, type Ctx } from './context.js';
import * as files from './miniappFileService.js';
import { catalog, requireGrant, requirePublished } from './miniappReviewService.js';

/**
 * Miniapps: generic per-account storage for the apps in client/miniapps/. The server never
 * knows which apps exist; an app id is just a name. Data is opaque JSON, at most MAX_JSON.
 */
export const MAX_JSON = 300_000;
const DEFAULT_WALLPAPER: MiniappWallpaper = { kind: 'template', id: 'plain' };
const wallpaperPath = (uid: string, version: string) =>
  `users/${uid}/miniapps/wallpaper-${version}`;
/** The wallpaper's pictures are kept like a miniapp's files, under this id. */
export const WALLPAPER_APP = 'wallpaper';
/** At most this many pictures of one's own (the first version's single picture counts). */
export const MAX_WALLPAPERS = 15;

/**
 * System apps (Settings, Storage): once a reviewer publishes one it is on every screen without
 * being got from the Store, and can't be removed.
 */
export const isSystemApp = (entry: { status: string; system?: boolean } | null | undefined) =>
  entry?.status === 'published' && !!entry.system;

export async function getState(ctx: Ctx, canReview = false): Promise<MiniappState> {
  const [settings, apps, reviewed] = await Promise.all([
    repo.getSettings(ctx.userId),
    repo.listApps(ctx.userId),
    catalog(),
  ]);
  return {
    catalog: reviewed,
    canReview,
    tiers: MINIAPP_PERMISSION_TIERS,
    settings: {
      wallpaper: settings.wallpaper ?? DEFAULT_WALLPAPER,
      order: settings.order ?? [],
      layout: settings.layout ?? null,
      folders: settings.folders ?? {},
    },
    apps: {
      ...Object.fromEntries(
        Object.entries(reviewed)
          .filter(([, e]) => isSystemApp(e))
          .map(([id, e]): [string, MiniappInstall] => [
            id,
            {
              enabled: true,
              onHome: false,
              hasData: false,
              updatedAt: e.reviewedAt,
              consent: {},
              documentScope: { folders: [], files: [] },
            },
          ]),
      ),
      ...Object.fromEntries(
        // A kernel app's own saved data doesn't make it a miniapp on the screen.
        apps
          .filter((a) => !isReservedAppId(a.id))
          .map((a): [string, MiniappInstall] => [
            a.id,
            {
              enabled: a.enabled || isSystemApp(reviewed[a.id]),
              onHome: a.onHome,
              hasData: a.hasData,
              updatedAt: a.updatedAt,
              consent: a.consent ?? {},
              documentScope: a.documentScope ?? { folders: [], files: [] },
            },
          ]),
      ),
    },
  };
}

/**
 * Throws 403 unless the app may use `permission` for this owner now: in the Store and granted
 * it, on their screen, and (above the normal tier) allowed by them (`miniappAllowed`).
 */
export async function requireAllowed(
  uid: string,
  appId: string,
  permission: MiniappPermission,
): Promise<void> {
  if (kernelAppMay(appId, permission)) return;
  if (isReservedAppId(appId)) throw badRequest('Not a miniapp id');
  await requireGrant(appId, permission);
  const [install, reviewed] = await Promise.all([repo.get(uid, appId), catalog()]);
  const entry = reviewed[appId];
  if (!install?.enabled && !isSystemApp(entry))
    throw new AppError(403, 'MINIAPP_NOT_INSTALLED', 'This miniapp isn’t on your screen');
  if (!miniappAllowed(entry, install?.consent, permission))
    throw new AppError(
      403,
      'MINIAPP_CONSENT',
      install?.consent?.[permission] === 'denied'
        ? `You didn’t allow this miniapp “${permission}”`
        : `This miniapp hasn’t asked you for “${permission}” yet`,
      { permission },
    );
}

/** Whether the app may use `permission` for this owner now (as `requireAllowed`, no throw). */
export async function isAllowed(
  uid: string,
  appId: string,
  permission: MiniappPermission,
): Promise<boolean> {
  return requireAllowed(uid, appId, permission).then(
    () => true,
    () => false,
  );
}

/**
 * The owner's answers about an app's permissions, given in Settings (`kernel.permissions`):
 * when the app is first opened, when a feature first needs one, or on the app's page. Only for
 * an app on their screen, only for permissions that need consent and that review granted it.
 * System apps aren't asked.
 */
export async function setConsent(
  ctx: Ctx,
  appId: string,
  decisions: Partial<Record<MiniappPermission, boolean>>,
): Promise<MiniappConsent> {
  if (isReservedAppId(appId)) throw badRequest('A kernel app holds every permission');
  const [install, reviewed] = await Promise.all([repo.get(ctx.userId, appId), catalog()]);
  const entry = reviewed[appId];
  if (isSystemApp(entry)) throw badRequest('A system app holds what review granted it');
  if (!install?.enabled || entry?.status !== 'published')
    throw new AppError(403, 'MINIAPP_NOT_INSTALLED', 'This miniapp isn’t on your screen');
  const consent: MiniappConsent = { ...(install.consent ?? {}) };
  for (const [p, allowed] of Object.entries(decisions) as [MiniappPermission, boolean][]) {
    if (!needsConsent(p)) throw badRequest(`“${p}” needs no answer: it comes with the app`);
    if (!miniappMay(entry, p)) throw badRequest(`This miniapp wasn’t granted “${p}” in review`);
    consent[p] = allowed ? 'granted' : 'denied';
  }
  await repo.setConsent(ctx.userId, appId, consent);
  // A no to reading chosen files forgets what was chosen.
  if (decisions['documents.read'] === false)
    await repo.setDocumentScope(ctx.userId, appId, { folders: [], files: [] });
  notifyChange(ctx, 'miniapp', appId);
  return consent;
}

/** Enable ("install") or disable ("uninstall") an app, and show its widget on Home or not. */
export async function setInstall(
  ctx: Ctx,
  appId: string,
  patch: { enabled?: boolean; onHome?: boolean },
): Promise<void> {
  if (isReservedAppId(appId)) throw badRequest('Not a miniapp id');
  // Only apps in the Store can be got, and a widget needs its permission. Taking an app off the
  // screen is always possible.
  if (patch.enabled) await requirePublished(appId);
  if (patch.onHome) await requireGrant(appId, 'app.widget');
  if (patch.enabled === false && isSystemApp((await catalog())[appId]))
    throw new AppError(409, 'MINIAPP_SYSTEM', 'A system app can’t be removed');
  // A disabled app's widget leaves Home too.
  const next = patch.enabled === false ? { ...patch, onHome: false } : patch;
  await repo.setInstall(ctx.userId, appId, next);
  // Taken off the screen, it forgets what the owner allowed: got again, it asks again.
  if (patch.enabled === false) {
    await repo.setConsent(ctx.userId, appId, {});
    await repo.setDocumentScope(ctx.userId, appId, { folders: [], files: [] });
  }
  if (patch.enabled !== undefined) {
    const order = (await repo.getSettings(ctx.userId)).order ?? [];
    const without = order.filter((id) => id !== appId);
    await repo.setSettings(ctx.userId, {
      order: patch.enabled ? [...without, appId] : without,
    });
  }
  notifyChange(ctx, 'miniapp', appId);
}

export async function setOrder(ctx: Ctx, order: string[]): Promise<void> {
  await repo.setSettings(ctx.userId, { order: [...new Set(order)] });
  notifyChange(ctx, 'miniapp');
}

/**
 * The miniapps screen's arrangement (icons, widgets, folders). The app ids in it, in that order
 * (apps in a folder at the folder's place), become the app order too. Without `folders`, the
 * saved folders stay; either way, folders no longer on the screen are dropped.
 */
export async function setLayout(
  ctx: Ctx,
  layout: string[],
  nextFolders?: Record<string, MiniappFolder>,
): Promise<void> {
  const tiles = [...new Set(layout)];
  const settings = await repo.getSettings(ctx.userId);
  const all = nextFolders ?? settings.folders ?? {};
  const folders: Record<string, MiniappFolder> = {};
  for (const t of tiles) {
    const id = t.startsWith('folder:') ? t.slice(7) : null;
    const f = id ? all[id] : undefined;
    if (id && f) folders[id] = { name: f.name, apps: [...new Set(f.apps)] };
  }
  const inFolders = new Set(Object.values(folders).flatMap((f) => f.apps));
  const top = tiles.filter((t) => !inFolders.has(t));
  const placed = top
    .filter((t) => !t.startsWith('folder:') || folders[t.slice(7)])
    .flatMap((t) => (t.startsWith('folder:') ? folders[t.slice(7)]!.apps : [t]))
    .filter((t) => !t.startsWith('widget:'));
  const known = settings.order ?? [];
  const order = [
    ...placed.filter((id) => known.includes(id)),
    ...known.filter((id) => !placed.includes(id)),
  ];
  await repo.setSettings(ctx.userId, {
    layout: top.filter((t) => !t.startsWith('folder:') || folders[t.slice(7)]),
    order,
    folders,
  });
  notifyChange(ctx, 'miniapp');
}

/**
 * The app's own data: for the app itself only with `app.storage`; a reviewer may read it for
 * any app (to try an app in review with the data it will find).
 */
export async function getData(ctx: Ctx, appId: string, canReview = false): Promise<MiniappData> {
  if (!canReview && !kernelAppMay(appId, 'app.storage')) await requireGrant(appId, 'app.storage');
  const r = await repo.get(ctx.userId, appId);
  return {
    data: r?.json ? (JSON.parse(r.json) as unknown) : null,
    rev: r?.rev ?? 0,
    updatedAt: r?.dataUpdatedAt ?? null,
  };
}

export async function putData(
  ctx: Ctx,
  appId: string,
  data: unknown,
  expectedRev: number | null,
): Promise<{ rev: number; updatedAt: string }> {
  if (!kernelAppMay(appId, 'app.storage')) await requireGrant(appId, 'app.storage');
  const json = JSON.stringify(data ?? null);
  if (json.length > MAX_JSON) throw badRequest('This miniapp saved too much data');
  const result = await repo.putData(ctx.userId, appId, json, expectedRev);
  if (result.status === 'conflict')
    throw new AppError(409, 'EDIT_CONFLICT', 'Changed on another device', { rev: result.rev });
  notifyChange(ctx, 'miniapp', appId);
  return { rev: result.rev, updatedAt: result.at };
}

/** The Store's "Delete data": its saved data and its files. */
export async function deleteData(ctx: Ctx, appId: string): Promise<void> {
  await repo.clearData(ctx.userId, appId);
  await files.clearFiles(ctx, appId);
  notifyChange(ctx, 'miniapp', appId);
}

// ---------------------------------------------------------------- wallpaper
/**
 * Built-in templates, or pictures of one's own: up to MAX_WALLPAPERS, kept as files in
 * Documents / AppData / wallpaper through miniappFileService (resized, re-encoded and stripped
 * of metadata such as location on upload, with a thumbnail). The first version kept one picture
 * outside Documents (`wallpaperPath`); it stays, listed with the others, until it is deleted.
 */
const legacyVersion = (path: string | null | undefined) =>
  path?.match(/wallpaper-([0-9a-f]{16})$/)?.[1] ?? null;

export async function listWallpapers(ctx: Ctx): Promise<MiniappWallpapers> {
  const [settings, own] = await Promise.all([
    repo.getSettings(ctx.userId),
    files.listFiles(ctx, WALLPAPER_APP),
  ]);
  const version = legacyVersion(settings.wallpaperPath);
  return { items: own.items, legacy: version ? { version } : null, limit: MAX_WALLPAPERS };
}

export async function uploadWallpaper(
  ctx: Ctx,
  file: { buffer: Buffer; originalname: string; mimetype: string },
): Promise<DocumentFile> {
  const settings = await repo.getSettings(ctx.userId);
  return files.uploadFile(ctx, WALLPAPER_APP, file, {
    imagesOnly: true,
    maxFiles: MAX_WALLPAPERS - (legacyVersion(settings.wallpaperPath) ? 1 : 0),
  });
}

export async function setWallpaper(
  ctx: Ctx,
  wallpaper: MiniappWallpaper,
): Promise<MiniappSettings> {
  if (wallpaper.kind === 'file') await files.getFile(ctx, WALLPAPER_APP, wallpaper.id);
  if (wallpaper.kind === 'image') {
    const settings = await repo.getSettings(ctx.userId);
    if (legacyVersion(settings.wallpaperPath) !== wallpaper.version)
      throw notFound('No such wallpaper');
  }
  await repo.setSettings(ctx.userId, { wallpaper });
  notifyChange(ctx, 'miniapp');
  return (await getState(ctx)).settings;
}

/** Deletes a picture (a file id, or `legacy`); the screen goes back to the default if it was on. */
export async function deleteWallpaper(ctx: Ctx, id: string): Promise<MiniappSettings> {
  const settings = await repo.getSettings(ctx.userId);
  const current = settings.wallpaper;
  if (id === 'legacy') {
    if (!settings.wallpaperPath) throw notFound('No such wallpaper');
    await repo.setSettings(ctx.userId, {
      wallpaperPath: null,
      ...(current?.kind === 'image' && { wallpaper: DEFAULT_WALLPAPER }),
    });
    await storage.deleteFile(settings.wallpaperPath).catch(() => {});
  } else {
    await files.deleteFile(ctx, WALLPAPER_APP, id);
    if (current?.kind === 'file' && current.id === id)
      await repo.setSettings(ctx.userId, { wallpaper: DEFAULT_WALLPAPER });
  }
  notifyChange(ctx, 'miniapp');
  return (await getState(ctx)).settings;
}

export function openWallpaperFile(ctx: Ctx, id: string, which: 'file' | 'thumb') {
  return files.openFile(ctx, WALLPAPER_APP, id, which);
}

/** The first version's single picture. */
export async function openWallpaper(ctx: Ctx, version: string) {
  const settings = await repo.getSettings(ctx.userId);
  if (legacyVersion(settings.wallpaperPath) !== version) throw notFound('No such wallpaper');
  const f = await storage.openFile(wallpaperPath(ctx.userId, version));
  if (!f) throw notFound('No such wallpaper');
  return f;
}
