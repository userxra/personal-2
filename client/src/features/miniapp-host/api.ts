import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  DocumentFile,
  MiniappPermission,
  MiniappSettings,
  MiniappState,
  MiniappWallpapers,
} from '../../../../shared/types';
import { apiFetch } from '../../lib/apiFetch';
import { isLive } from './access';
import { MINIAPPS } from './registry';
import type { MiniappDefinition } from './sdk/types';

export const STATE_KEY = ['miniapps', 'state'] as const;

export function useMiniappState(enabled = true) {
  return useQuery({
    enabled,
    queryKey: STATE_KEY,
    queryFn: async () => (await apiFetch<{ state: MiniappState }>('/miniapps')).state,
    staleTime: 60_000,
  });
}

/**
 * Enabled apps that exist in this build and are in the Store, in the screen's order. An app
 * waiting for review or taken out of the Store is left out everywhere (screen, folders, Home)
 * but keeps its place, its install state and its data, so it comes back exactly as it was.
 */
export function enabledApps(state: MiniappState | undefined): MiniappDefinition[] {
  return installedApps(state).filter((m) => isLive(m, state));
}

/** Every app on this account, in the screen's order, whether or not it is in the Store now. */
export function installedApps(state: MiniappState | undefined): MiniappDefinition[] {
  if (!state) return [];
  const enabled = MINIAPPS.filter((m) => state.apps[m.id]?.enabled);
  const rank = (id: string) => {
    const i = state.settings.order.indexOf(id);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return enabled.sort((a, b) => rank(a.id) - rank(b.id));
}

export function useSetInstall() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { enabled?: boolean; onHome?: boolean } }) =>
      apiFetch<{ state: MiniappState }>(`/miniapps/apps/${id}`, { method: 'PUT', body: patch }),
    onSuccess: ({ state }) => qc.setQueryData(STATE_KEY, state),
  });
}

export function useDeleteData() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiFetch(`/miniapps/apps/${id}/data`, { method: 'DELETE' }),
    onSuccess: (_r, id) => {
      qc.removeQueries({ queryKey: ['miniapps', 'data', id] });
      void qc.invalidateQueries({ queryKey: STATE_KEY });
    },
  });
}

export const WALLPAPERS_KEY = ['miniapps', 'wallpapers'] as const;

/** The owner's own wallpaper pictures (Documents / Miniapps / wallpaper). */
export function useWallpapers() {
  return useQuery({
    queryKey: WALLPAPERS_KEY,
    queryFn: () => apiFetch<MiniappWallpapers>('/miniapps/wallpapers'),
    staleTime: 60_000,
  });
}

type WallpaperChoice = { template: string } | { file: string } | { image: string };

export function useSetWallpaper() {
  const qc = useQueryClient();
  const apply = (settings: MiniappSettings) =>
    qc.setQueryData<MiniappState>(STATE_KEY, (s) => (s ? { ...s, settings } : s));
  const choose = useMutation({
    mutationFn: (body: WallpaperChoice) =>
      apiFetch<{ settings: MiniappSettings }>('/miniapps/wallpaper', { method: 'PUT', body }),
    onSuccess: ({ settings }) => apply(settings),
  });
  /** One picture; the list refreshes when all of a batch is done (`onSettled` of the caller). */
  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return apiFetch<{ file: DocumentFile }>('/miniapps/wallpapers', {
        method: 'POST',
        body: form,
      });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: WALLPAPERS_KEY }),
  });
  /** A picture's id, or `legacy` for the first version's picture. */
  const remove = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ settings: MiniappSettings }>(`/miniapps/wallpapers/${id}`, { method: 'DELETE' }),
    onSuccess: ({ settings }, id) => {
      apply(settings);
      qc.setQueryData<MiniappWallpapers>(WALLPAPERS_KEY, (w) =>
        w
          ? {
              ...w,
              items: w.items.filter((f) => f.id !== id),
              legacy: id === 'legacy' ? null : w.legacy,
            }
          : w,
      );
    },
  });
  return { choose, upload, remove };
}

/** Saves the screen's arrangement (and folders, when given); the screen shows it at once. */
export function useSetLayout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { layout: string[]; folders?: MiniappSettings['folders'] }) =>
      apiFetch<{ state: MiniappState }>('/miniapps/layout', { method: 'PUT', body: v }),
    onMutate: async ({ layout, folders }) => {
      await qc.cancelQueries({ queryKey: STATE_KEY });
      const before = qc.getQueryData<MiniappState>(STATE_KEY);
      qc.setQueryData<MiniappState>(STATE_KEY, (s) =>
        s
          ? { ...s, settings: { ...s.settings, layout, folders: folders ?? s.settings.folders } }
          : s,
      );
      return { before };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(STATE_KEY, ctx.before);
    },
    onSuccess: ({ state }) => qc.setQueryData(STATE_KEY, state),
  });
}

/**
 * The owner's answers about an app's permissions (true: allow). The new state is applied at
 * once, so the app's toolkit sees the change.
 */
export function useSetConsent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      consent,
    }: {
      id: string;
      consent: Partial<Record<MiniappPermission, boolean>>;
    }) =>
      apiFetch<{ state: MiniappState }>(`/miniapps/apps/${id}/permissions`, {
        method: 'PUT',
        body: { consent },
      }),
    onSuccess: ({ state }, { id }) => {
      qc.setQueryData(STATE_KEY, state);
      void qc.invalidateQueries({ queryKey: ['miniapps', 'gateway', id] });
    },
  });
}
