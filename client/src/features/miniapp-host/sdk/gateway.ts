import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type {
  MiniappData,
  MiniappPermission,
  MiniappReviewStatus,
  MiniappUsage,
} from '../../../../../shared/types';
import { apiFetch } from '../../../lib/apiFetch';
import { useMiniapp } from './context';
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
  installed: boolean;
  hasData: boolean;
}

/** `system.apps`: the miniapps there are and which ones are on this account. */
export function useMiniappList(): Reach<MiniappListItem[]> {
  const { lookup } = useMiniapp();
  const r = useGateway<{
    apps: {
      id: string;
      status: MiniappReviewStatus | null;
      installed: boolean;
      hasData: boolean;
    }[];
  }>('system.apps', 'apps');
  return {
    ...r,
    data: r.data?.apps.map((a) => {
      const known = lookup(a.id);
      return { ...a, name: known?.name ?? a.id, icon: known?.icon ?? null };
    }),
  };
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
