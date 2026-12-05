import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type {
  DocumentFile,
  MiniappConsent,
  MiniappData,
  MiniappDocuments,
  MiniappFileLimits,
  MiniappFiles,
  MiniappPermission,
  MiniappPermissionInfo,
  MiniappPermissionTier,
  MiniappReviewStatus,
  MiniappState,
  MiniappUsage,
  StorageInfo,
} from '../../../../../shared/types';
import { API_BASE, apiFetch } from '../../../lib/apiFetch';
/** The miniapps state query (as in ../api, not imported: the toolkit stays below the host). */
const STATE_KEY = ['miniapps', 'state'] as const;
import { useMiniapp, type MiniappSummary } from './context';
import type { MiniappIconSpec } from './types';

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

function useGateway<T>(permission: MiniappPermission, path: string, extra?: string) {
  const { definition, grants, trial } = useMiniapp();
  const allowed = grants.has(permission);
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
  icon: MiniappIconSpec | null;
  status: MiniappReviewStatus | null;
  /** The version approved for the Store (null: never approved). */
  version: string | null;
  /** What it was granted. */
  granted: MiniappPermission[];
  /** A system app: always on the screen, can't be removed. */
  system: boolean;
  installed: boolean;
  hasData: boolean;
  /** What the owner allowed or not above the normal tier (empty for apps not on the screen). */
  consent: MiniappConsent;
  /** Its description, author and what it asks for, when it is in this build. */
  about: MiniappSummary | null;
}

/** `system.apps`: the miniapps there are and which ones are on this account. */
export function useMiniappList(): Reach<MiniappListItem[]> {
  const { lookup } = useMiniapp();
  const r = useGateway<{
    apps: Omit<MiniappListItem, 'name' | 'icon' | 'about'>[];
  }>('system.apps', 'apps');
  return {
    ...r,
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
  const { definition, grants, trial } = useMiniapp();
  const qc = useQueryClient();
  const allowed = grants.has('kernel.appData');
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
  /** An address for `<img src>`, `<video src>` or a download link. */
  urlOf: (id: string, opts?: { thumb?: boolean; download?: boolean }) => string;
}

/**
 * `app.files`: files of the app's own (pictures, say), kept in the owner's Documents under
 * Miniapps / <app id>. The app sees only these, within the limits in `limits`.
 */
export function useAppFiles(): AppFiles {
  const { definition, grants, trial } = useMiniapp();
  const qc = useQueryClient();
  const allowed = grants.has('app.files');
  const r = useGateway<MiniappFiles>('app.files', 'files');
  const base = `/miniapps/apps/${definition.id}/gateway/files`;
  const refresh = useCallback(
    () => qc.invalidateQueries({ queryKey: ['miniapps', 'gateway', definition.id] }),
    [qc, definition.id],
  );
  const upload = useCallback(
    async (file: File) => {
      if (!allowed) throw new Error('app.files was not granted');
      if (trial) throw new Error('A trial run in Review never saves anything');
      const form = new FormData();
      form.append('file', file);
      const res = await apiFetch<{ file: DocumentFile }>(base, { method: 'POST', body: form });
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
      return `${API_BASE}${base}/${id}/${opts.thumb ? 'thumb' : 'file'}${qs ? `?${qs}` : ''}`;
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
 * `kernel.apps`: put other miniapps on the screen or take them off (system apps stay), and
 * delete their saved data and files. Never the app itself. Use with great care.
 */
export function useAppManager() {
  const { definition, grants, trial } = useMiniapp();
  const qc = useQueryClient();
  const allowed = grants.has('kernel.apps');
  const base = `/miniapps/apps/${definition.id}/gateway/apps`;
  const apply = useCallback(
    (state: MiniappState, appId: string) => {
      qc.setQueryData(STATE_KEY, state);
      qc.removeQueries({ queryKey: ['miniapps', 'data', appId] });
      void qc.invalidateQueries({ queryKey: ['miniapps', 'gateway'] });
    },
    [qc],
  );
  const check = useCallback(() => {
    if (!allowed) throw new Error('kernel.apps was not granted');
    if (trial) throw new Error('A trial run in Review never changes anything');
  }, [allowed, trial]);
  const setInstalled = useCallback(
    async (appId: string, installed: boolean) => {
      check();
      const { state } = await apiFetch<{ state: MiniappState }>(`${base}/${appId}`, {
        method: 'PUT',
        body: { enabled: installed },
      });
      apply(state, appId);
    },
    [check, base, apply],
  );
  const clearApp = useCallback(
    async (appId: string) => {
      check();
      const { state } = await apiFetch<{ state: MiniappState }>(`${base}/${appId}/data`, {
        method: 'DELETE',
      });
      apply(state, appId);
    },
    [check, base, apply],
  );
  /** The owner's answer about another app's permission (only above the normal tier). */
  const setPermission = useCallback(
    async (appId: string, permission: MiniappPermission, allowed: boolean) => {
      check();
      const { state } = await apiFetch<{ state: MiniappState }>(`${base}/${appId}/permissions`, {
        method: 'PUT',
        body: { consent: { [permission]: allowed } },
      });
      qc.setQueryData(STATE_KEY, state);
      void qc.invalidateQueries({ queryKey: ['miniapps', 'gateway'] });
    },
    [check, base, qc],
  );
  return { denied: !allowed, setInstalled, clearApp, setPermission };
}

export interface AppDocuments {
  /** Allowed by the owner now. */
  allowed: boolean;
  /**
   * Asks the owner (a prompt, from something they did) and resolves true once allowed; false if
   * they say no or review didn't grant it. `list` asks by itself, so call this only to ask ahead.
   */
  request: () => Promise<boolean>;
  /**
   * One folder of the owner's own Documents (no id: the top level), read only. Asks first if
   * needed; throws if the owner doesn't allow it.
   */
  list: (folderId?: string | null) => Promise<MiniappDocuments>;
  /** An address for `<img src>` or a download link (works once allowed). */
  urlOf: (id: string, opts?: { thumb?: boolean; download?: boolean }) => string;
}

/**
 * `documents.read`: the owner's own files and folders in Documents, read only. Never managed
 * folders (entries, miniapps), never the vault. Meant to be asked when a feature needs it: put it
 * in `askWhenUsed` and call `list()` from a tap ("Choose from Documents").
 */
export function useDocuments(): AppDocuments {
  const { definition, grants, trial, ask } = useMiniapp();
  const allowed = grants.has('documents.read');
  const base = `/miniapps/apps/${definition.id}/gateway/documents`;
  const suffix = trial ? 'preview=1' : '';
  const request = useCallback(() => ask('documents.read'), [ask]);
  const list = useCallback(
    async (folderId?: string | null) => {
      if (!(await ask('documents.read'))) throw new Error('Reading Documents wasn’t allowed');
      const q = new URLSearchParams(suffix);
      if (folderId) q.set('folder', folderId);
      const qs = q.toString();
      return apiFetch<MiniappDocuments>(`${base}${qs ? `?${qs}` : ''}`);
    },
    [ask, base, suffix],
  );
  const urlOf = useCallback(
    (id: string, opts: { thumb?: boolean; download?: boolean } = {}) => {
      const q = new URLSearchParams(suffix);
      if (opts.download) q.set('download', '1');
      const qs = q.toString();
      return `${API_BASE}${base}/${id}/${opts.thumb ? 'thumb' : 'file'}${qs ? `?${qs}` : ''}`;
    },
    [base, suffix],
  );
  return { allowed, request, list, urlOf };
}
