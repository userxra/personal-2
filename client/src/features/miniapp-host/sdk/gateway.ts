import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import type {
  DocumentFile,
  MiniappConsent,
  MiniappData,
  MiniappDocuments,
  MiniappDocumentScope,
  MiniappFileLimits,
  MiniappFiles,
  MiniappInternetResponse,
  MiniappPermission,
  MiniappPermissionInfo,
  MiniappPermissionTier,
  MiniappReviewStatus,
  MiniappSettings,
  MiniappState,
  MiniappUsage,
  MiniappWallpaper,
  MiniappWallpapers,
  StorageInfo,
} from '../../../../../shared/types';
import { apiFetch } from './frame/net';
/** The miniapps state query (as in ../api, not imported: the toolkit stays below the host). */
const STATE_KEY = ['miniapps', 'state'] as const;
import { useMiniapp, type MiniappSummary } from './context';
import type { MiniappIconImage } from './types';

/**
 * What an app can reach beyond its own data. Each hook needs one permission and asks the server
 * only when it was granted; otherwise it returns `denied: true` and no data. The server checks
 * the same permission again, so leaving this toolkit out of the way gains nothing.
 */
export interface Reach<T> {
  data: T | undefined;
  isLoading: boolean;
  error: unknown;
  /** The app wasn't granted the permission this needs. */
  denied: boolean;
}

/**
 * A permission a hook needs: whether the app holds it now. When review granted it but the owner
 * hasn't allowed it, Settings asks them, once per opening (as a phone does on first use).
 */
function useNeed(permission: MiniappPermission, use = true) {
  const { grants, reviewed, autoAsk } = useMiniapp();
  const allowed = grants.has(permission);
  const askable = use && !allowed && reviewed.has(permission);
  useEffect(() => {
    if (askable) autoAsk(permission);
  }, [askable, autoAsk, permission]);
  return allowed;
}

function useGateway<T>(permission: MiniappPermission, path: string, extra?: string) {
  const { definition, trial } = useMiniapp();
  const allowed = useNeed(permission);
  const query = new URLSearchParams(extra);
  if (trial) query.set('preview', '1');
  const qs = query.toString();
  const q = useQuery({
    queryKey: ['miniapps', 'gateway', definition.id, trial ? 'trial' : 'live', path, qs],
    queryFn: () =>
      apiFetch<T>(`/miniapps/apps/${definition.id}/gateway/${path}${qs ? `?${qs}` : ''}`),
    enabled: allowed,
    staleTime: 30_000,
  });
  return {
    data: allowed ? q.data : undefined,
    isLoading: allowed && q.isLoading,
    error: allowed ? q.error : null,
    denied: !allowed,
  };
}

/** `account.profile`: the account's display name and when it was made. */
export function useAccountProfile(): Reach<{ displayName: string; memberSince: string }> {
  return useGateway('account.profile', 'profile');
}

export interface MiniappListItem {
  id: string;
  /** Name and icon, when the app is in this build. */
  name: string;
  icon: MiniappIconImage | null;
  status: MiniappReviewStatus | null;
  /** The version approved for the Store (null: never approved). */
  version: string | null;
  /** The version the last decision was about (a turned-down update differs from `version`). */
  decidedVersion: string | null;
  /** What the approved version asked for, and what it was granted. */
  requested: MiniappPermission[];
  granted: MiniappPermission[];
  /** A system app: always on the screen, can't be removed. */
  system: boolean;
  installed: boolean;
  /** Its widget is on Home. */
  onHome: boolean;
  hasData: boolean;
  /** What the owner allowed or not above the normal tier (empty for apps not on the screen). */
  consent: MiniappConsent;
  /** The folders and files the owner picked for it to read (`documents.read`). */
  documentScope: MiniappDocumentScope;
  /** Its description, author and what it asks for, when it is in this build. */
  about: MiniappSummary | null;
}

/**
 * `system.apps`: the miniapps there are and which ones are on this account; `canReview` says
 * whether this account reviews apps (Review is the site's, outside the apps it judges).
 */
export function useMiniappList(): Reach<MiniappListItem[]> & { canReview: boolean } {
  const { lookup } = useMiniapp();
  const r = useGateway<{
    apps: Omit<MiniappListItem, 'name' | 'icon' | 'about'>[];
    canReview: boolean;
  }>('system.apps', 'apps');
  return {
    ...r,
    canReview: !!r.data?.canReview,
    data: r.data?.apps
      .filter((a) => lookup(a.id))
      .map((a) => {
        const about = lookup(a.id);
        return { ...a, name: about?.name ?? a.id, icon: about?.icon ?? null, about };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/**
 * Labels and descriptions of every permission and tier (no permission needed: it is the same
 * for every app), so an app can explain what another app was granted.
 */
export function usePermissionInfo(): {
  permissions: MiniappPermissionInfo[];
  tiers: Record<MiniappPermissionTier, { rank: number; label: string; description: string }>;
} | null {
  // The same query as Review's permission catalog (fetched here: the toolkit imports no host code).
  const q = useQuery({
    queryKey: ['miniapps', 'permissions'],
    queryFn: () =>
      apiFetch<{
        permissions: MiniappPermissionInfo[];
        tiers: Record<MiniappPermissionTier, { rank: number; label: string; description: string }>;
      }>('/miniapps/permissions'),
    staleTime: Infinity,
  });
  return q.data ?? null;
}

/** `system.storage`: how much space miniapps take, app by app, against their limits. */
export function useStorageInfo(): Reach<StorageInfo> {
  return useGateway('system.storage', 'storage');
}

/**
 * `system.usage.miniapps`: time spent in the miniapps area, by place, between two days
 * (YYYY-MM-DD, at most 400 days), plus all-time totals.
 */
export function useMiniappUsage(range: { from: string; to: string }): Reach<MiniappUsage> {
  const r = useGateway<{ usage: MiniappUsage }>(
    'system.usage.miniapps',
    'usage/miniapps',
    `from=${range.from}&to=${range.to}`,
  );
  return { ...r, data: r.data?.usage };
}

/** `kernel.appData`: read and replace any other app's saved data. Use with great care. */
export function useKernel() {
  const { definition, trial } = useMiniapp();
  const qc = useQueryClient();
  const allowed = useNeed('kernel.appData');
  const base = `/miniapps/apps/${definition.id}/gateway/data`;
  const suffix = trial ? '?preview=1' : '';
  const readAppData = useCallback(
    (appId: string) => {
      if (!allowed) return Promise.reject(new Error('kernel.appData was not granted'));
      return apiFetch<MiniappData>(`${base}/${appId}${suffix}`);
    },
    [allowed, base, suffix],
  );
  const writeAppData = useCallback(
    async (appId: string, data: unknown, rev: number | null) => {
      if (!allowed) throw new Error('kernel.appData was not granted');
      const saved = await apiFetch<{ rev: number; updatedAt: string }>(
        `${base}/${appId}${suffix}`,
        {
          method: 'PUT',
          body: { data, rev },
        },
      );
      void qc.invalidateQueries({ queryKey: ['miniapps', 'data', appId] });
      return saved;
    },
    [allowed, base, suffix, qc],
  );
  return { denied: !allowed, readAppData, writeAppData };
}

/** A file the app keeps (the parts of a Documents file it may know). */
export type AppFile = Pick<
  DocumentFile,
  'id' | 'name' | 'mime' | 'size' | 'hasThumb' | 'previewable' | 'createdAt'
>;

export interface AppFiles {
  /** Oldest first. */
  files: AppFile[];
  used: { files: number; bytes: number };
  /** Bytes all miniapps keep together. */
  allUsed: number;
  limits: MiniappFileLimits | null;
  isLoading: boolean;
  error: unknown;
  /** The app wasn't granted `app.files`. */
  denied: boolean;
  /** Uploads one file (refused past the limits; nothing is saved in a trial run). */
  upload: (file: File) => Promise<AppFile>;
  remove: (id: string) => Promise<void>;
  /**
   * The file's source, for `<AppImage src>`, `useBlobUrl(src)` (a `<video src>`) or
   * `downloadFile(src)`. Not a web address: the frame reaches nothing by itself.
   */
  urlOf: (id: string, opts?: { thumb?: boolean; download?: boolean }) => string;
}

/**
 * `app.files`: files of the app's own (pictures, say), kept in the owner's Documents under
 * AppData / <app id>. The app sees only these, within the limits in `limits`.
 */
export function useAppFiles(): AppFiles {
  const { definition, trial } = useMiniapp();
  const qc = useQueryClient();
  const r = useGateway<MiniappFiles>('app.files', 'files');
  const allowed = !r.denied;
  const base = `/miniapps/apps/${definition.id}/gateway/files`;
  const refresh = useCallback(
    () => qc.invalidateQueries({ queryKey: ['miniapps', 'gateway', definition.id] }),
    [qc, definition.id],
  );
  const upload = useCallback(
    async (file: File) => {
      if (!allowed) throw new Error('app.files was not granted');
      if (trial) throw new Error('A trial run in Review never saves anything');
      const res = await apiFetch<{ file: DocumentFile }>(base, { method: 'POST', file });
      void refresh();
      return res.file;
    },
    [allowed, trial, base, refresh],
  );
  const remove = useCallback(
    async (id: string) => {
      if (!allowed) throw new Error('app.files was not granted');
      if (trial) throw new Error('A trial run in Review never changes anything');
      await apiFetch(`${base}/${id}`, { method: 'DELETE' });
      void refresh();
    },
    [allowed, trial, base, refresh],
  );
  const urlOf = useCallback(
    (id: string, opts: { thumb?: boolean; download?: boolean } = {}) => {
      const q = new URLSearchParams();
      if (opts.download) q.set('download', '1');
      if (trial) q.set('preview', '1');
      const qs = q.toString();
      return `${base}/${id}/${opts.thumb ? 'thumb' : 'file'}${qs ? `?${qs}` : ''}`;
    },
    [base, trial],
  );
  return {
    files: r.data?.items ?? [],
    used: r.data?.used ?? { files: 0, bytes: 0 },
    allUsed: r.data?.allUsed ?? 0,
    limits: r.data?.limits ?? null,
    isLoading: r.isLoading,
    error: r.error,
    denied: r.denied,
    upload,
    remove,
    urlOf,
  };
}

/**
 * `kernel.apps`: put other miniapps on the screen or take them off (system apps stay), show
 * their widgets on Home, and delete their saved data and files. Never the app itself. Use with
 * great care.
 */
export function useAppManager() {
  const { definition, trial } = useMiniapp();
  const qc = useQueryClient();
  const allowed = useNeed('kernel.apps');
  const base = `/miniapps/apps/${definition.id}/gateway/apps`;
  const apply = useCallback(
    (state: MiniappState, appId: string, dropData: boolean) => {
      qc.setQueryData(STATE_KEY, state);
      if (dropData) qc.removeQueries({ queryKey: ['miniapps', 'data', appId] });
      void qc.invalidateQueries({ queryKey: ['miniapps', 'gateway'] });
    },
    [qc],
  );
  const check = useCallback(() => {
    if (!allowed) throw new Error('kernel.apps was not granted');
    if (trial) throw new Error('A trial run in Review never changes anything');
  }, [allowed, trial]);
  const patch = useCallback(
    async (appId: string, body: { enabled?: boolean; onHome?: boolean }) => {
      check();
      const { state } = await apiFetch<{ state: MiniappState }>(`${base}/${appId}`, {
        method: 'PUT',
        body,
      });
      apply(state, appId, false);
    },
    [check, base, apply],
  );
  const setInstalled = useCallback(
    (appId: string, installed: boolean) => patch(appId, { enabled: installed }),
    [patch],
  );
  /** Shows its widget on Home or not (it needs the app's `app.widget`). */
  const setOnHome = useCallback(
    (appId: string, onHome: boolean) => patch(appId, { onHome }),
    [patch],
  );
  const clearApp = useCallback(
    async (appId: string) => {
      check();
      const { state } = await apiFetch<{ state: MiniappState }>(`${base}/${appId}/data`, {
        method: 'DELETE',
      });
      apply(state, appId, true);
    },
    [check, base, apply],
  );
  return { denied: !allowed, setInstalled, setOnHome, clearApp };
}

/**
 * `kernel.permissions`: the owner's answers about other apps' permissions, and the folders and
 * files each may read. This is what Settings answers requests with; never the app itself. Use
 * with great care: give it only to the app that asks the owner (Settings).
 */
export function usePermissionManager() {
  const { definition, trial } = useMiniapp();
  const qc = useQueryClient();
  const allowed = useNeed('kernel.permissions');
  const base = `/miniapps/apps/${definition.id}/gateway/apps`;
  const check = useCallback(() => {
    if (!allowed) throw new Error('kernel.permissions was not granted');
    if (trial) throw new Error('A trial run in Review never changes anything');
  }, [allowed, trial]);
  const apply = useCallback(
    (state: MiniappState) => {
      qc.setQueryData(STATE_KEY, state);
      void qc.invalidateQueries({ queryKey: ['miniapps', 'gateway'] });
    },
    [qc],
  );
  /** Answers for one or more permissions of another app (only above the normal tier). */
  const setPermissions = useCallback(
    async (appId: string, consent: Partial<Record<MiniappPermission, boolean>>) => {
      check();
      const { state } = await apiFetch<{ state: MiniappState }>(`${base}/${appId}/permissions`, {
        method: 'PUT',
        body: { consent },
      });
      apply(state);
    },
    [check, base, apply],
  );
  const setPermission = useCallback(
    (appId: string, permission: MiniappPermission, on: boolean) =>
      setPermissions(appId, { [permission]: on }),
    [setPermissions],
  );
  /** What another app may read with `documents.read`; picking anything allows it. */
  const setDocumentScope = useCallback(
    async (appId: string, scope: MiniappDocumentScope) => {
      check();
      const { state } = await apiFetch<{ state: MiniappState }>(`${base}/${appId}/documents`, {
        method: 'PUT',
        body: scope,
      });
      apply(state);
    },
    [check, base, apply],
  );
  return { denied: !allowed, setPermission, setPermissions, setDocumentScope };
}

export interface AppDocuments {
  /** It may read something now: what the owner picked, or all their files. */
  allowed: boolean;
  /** `all`: every own file (`documents.all`); `picked`: only what the owner picked. */
  scope: 'all' | 'picked' | null;
  /**
   * Opens Settings to choose the folders and files it may read (`documents.read`), from a tap
   * ("Choose files"). Resolves true when something may be read.
   */
  pick: () => Promise<boolean>;
  /**
   * Asks for access when it has none: all files if that is what it holds from review, else
   * picking. `list` does this by itself, so call it only to ask ahead.
   */
  request: () => Promise<boolean>;
  /**
   * One folder of what it may read (no id: the top level, which for `picked` is what was
   * picked), read only. Asks first if needed; throws if the owner doesn't allow it.
   */
  list: (folderId?: string | null) => Promise<MiniappDocuments>;
  /** The file's source for `<AppImage src>` or `downloadFile(src)` (works once allowed). */
  urlOf: (id: string, opts?: { thumb?: boolean; download?: boolean }) => string;
}

/**
 * The owner's own files and folders in Documents, read only, never managed folders (entries,
 * miniapps) nor the vault. Two permissions, as on a phone:
 * - `documents.read`: only the folders (with what is inside) and files the owner picks for the
 *   app in Settings (`pick()`).
 * - `documents.all`: every own file. Special access: the owner turns it on in Settings after a
 *   warning. Ask for it only if the app truly is a file browser.
 * Put them in `askWhenUsed` and call `list()` or `pick()` from a tap ("Choose from Documents").
 */
export function useDocuments(): AppDocuments {
  const { definition, grants, reviewed, trial, ask, pickDocuments, holds } = useMiniapp();
  const all = grants.has('documents.all');
  const picked = grants.has('documents.read');
  const allowed = all || picked;
  const base = `/miniapps/apps/${definition.id}/gateway/documents`;
  const suffix = trial ? 'preview=1' : '';
  const pick = useCallback(() => pickDocuments(), [pickDocuments]);
  const request = useCallback(async () => {
    if (holds('documents.all') || holds('documents.read')) return true;
    if (reviewed.has('documents.all') && !reviewed.has('documents.read'))
      return ask('documents.all');
    return pickDocuments();
  }, [holds, reviewed, ask, pickDocuments]);
  const list = useCallback(
    async (folderId?: string | null) => {
      if (!trial && !(await request())) throw new Error('Reading Documents wasn’t allowed');
      const q = new URLSearchParams(suffix);
      if (folderId) q.set('folder', folderId);
      const qs = q.toString();
      return apiFetch<MiniappDocuments>(`${base}${qs ? `?${qs}` : ''}`);
    },
    [request, trial, base, suffix],
  );
  const urlOf = useCallback(
    (id: string, opts: { thumb?: boolean; download?: boolean } = {}) => {
      const q = new URLSearchParams(suffix);
      if (opts.download) q.set('download', '1');
      const qs = q.toString();
      return `${base}/${id}/${opts.thumb ? 'thumb' : 'file'}${qs ? `?${qs}` : ''}`;
    },
    [base, suffix],
  );
  return { allowed, scope: all ? 'all' : picked ? 'picked' : null, pick, request, list, urlOf };
}

/** The screen's wallpaper and the owner's own pictures for it (`system.wallpaper`). */
export interface WallpaperAccess {
  data: (MiniappWallpapers & { current: MiniappWallpaper }) | undefined;
  isLoading: boolean;
  error: unknown;
  denied: boolean;
  /** A built-in template, one of the pictures, or the first version's picture. */
  choose: (choice: { template: string } | { file: string } | { image: string }) => Promise<void>;
  /** Adds a picture (resized and stripped of location and other metadata by the site). */
  upload: (file: File) => Promise<DocumentFile>;
  /** Deletes a picture (a file id, or `legacy`); the screen goes back to the default if it was on. */
  remove: (id: string) => Promise<void>;
  /** A picture's source, for `<AppImage src>`. */
  urlOf: (id: string, opts?: { thumb?: boolean }) => string;
  /** The first version's single picture (a source, as `urlOf`). */
  legacyUrl: (version: string) => string;
}

/** `system.wallpaper`: set the miniapps screen's wallpaper and keep pictures for it. */
export function useWallpaper(): WallpaperAccess {
  const { definition, trial } = useMiniapp();
  const qc = useQueryClient();
  const r = useGateway<MiniappWallpapers & { current: MiniappWallpaper }>(
    'system.wallpaper',
    'wallpaper',
  );
  const base = `/miniapps/apps/${definition.id}/gateway/wallpaper`;
  const check = useCallback(() => {
    if (r.denied) throw new Error('system.wallpaper was not granted');
    if (trial) throw new Error('A trial run in Review never changes anything');
  }, [r.denied, trial]);
  const after = useCallback(
    (settings?: MiniappSettings) => {
      if (settings) qc.setQueryData<MiniappState>(STATE_KEY, (s) => (s ? { ...s, settings } : s));
      void qc.invalidateQueries({ queryKey: ['miniapps', 'gateway', definition.id] });
    },
    [qc, definition.id],
  );
  const choose = useCallback(
    async (choice: { template: string } | { file: string } | { image: string }) => {
      check();
      const { settings } = await apiFetch<{ settings: MiniappSettings }>(base, {
        method: 'PUT',
        body: choice,
      });
      after(settings);
    },
    [check, base, after],
  );
  const upload = useCallback(
    async (file: File) => {
      check();
      const res = await apiFetch<{ file: DocumentFile }>(`${base}/pictures`, {
        method: 'POST',
        file,
      });
      after();
      return res.file;
    },
    [check, base, after],
  );
  const remove = useCallback(
    async (id: string) => {
      check();
      const { settings } = await apiFetch<{ settings: MiniappSettings }>(`${base}/pictures/${id}`, {
        method: 'DELETE',
      });
      after(settings);
    },
    [check, base, after],
  );
  const preview = trial ? '?preview=1' : '';
  const urlOf = useCallback(
    (id: string, opts: { thumb?: boolean } = {}) =>
      `${base}/pictures/${id}/${opts.thumb ? 'thumb' : 'file'}${preview}`,
    [base, preview],
  );
  const legacyUrl = useCallback(
    (version: string) => `${base}/legacy/${version}${preview}`,
    [base, preview],
  );
  return { ...r, choose, upload, remove, urlOf, legacyUrl };
}

// ---------------------------------------------------------------- app.internet

/** What a web address answered (`useInternet().request`). */
export interface WebResponse {
  status: number;
  /** A 2xx status. */
  ok: boolean;
  contentType: string;
  /** The answer as text (at most 1 MB). */
  text: string;
  /** The answer read as JSON (throws if it isn't). */
  json: <T = unknown>() => T;
}

export interface WebRequestInit {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Request headers (an API key, `Accept`...). The connection's own and cookies are refused. */
  headers?: Record<string, string>;
  /** A string, or a value sent as JSON. */
  body?: unknown;
}

export interface Internet {
  /** The app wasn't granted `app.internet`. */
  denied: boolean;
  /** The host names it may reach (its manifest's `hosts`, as approved in Review). */
  hosts: string[];
  /**
   * One HTTPS request to one of `hosts`, made by the site's server for the app (the frame has no
   * network of its own). Rejects with an `ApiError` when it isn't allowed or the host can't be
   * reached; any answer the host gives, errors included, resolves. Nothing is sent in a trial
   * run in Review. Keep calls few: cache what you get in your data.
   */
  request: (url: string, init?: WebRequestInit) => Promise<WebResponse>;
}

/** `app.internet`: talk to the web addresses the app lists (`hosts` in its manifest). */
export function useInternet(): Internet {
  const { definition, trial } = useMiniapp();
  const allowed = useNeed('app.internet');
  const hosts = definition.hosts ?? [];
  const request = useCallback(
    async (url: string, init: WebRequestInit = {}): Promise<WebResponse> => {
      if (!allowed) throw new Error('app.internet was not granted');
      if (trial) throw new Error('A trial run in Review doesn’t use the internet');
      const headers = { ...init.headers };
      let body: string | undefined;
      if (typeof init.body === 'string') body = init.body;
      else if (init.body !== undefined) {
        body = JSON.stringify(init.body);
        if (!Object.keys(headers).some((h) => h.toLowerCase() === 'content-type'))
          headers['Content-Type'] = 'application/json';
      }
      const r = await apiFetch<MiniappInternetResponse>(
        `/miniapps/apps/${definition.id}/gateway/internet`,
        { method: 'POST', body: { url, method: init.method ?? 'GET', headers, body } },
      );
      return {
        status: r.status,
        ok: r.status >= 200 && r.status < 300,
        contentType: r.contentType,
        text: r.body,
        json: <T>() => JSON.parse(r.body) as T,
      };
    },
    [allowed, trial, definition.id],
  );
  return { denied: !allowed, hosts, request };
}
