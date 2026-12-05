import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  MiniappPermissionInfo,
  MiniappPermissionTier,
  MiniappReview,
  MiniappReviewDecision,
} from '../../../../../shared/types';
import { apiFetch } from '../../../lib/apiFetch';
import { STATE_KEY } from '../api';

export interface TierInfo {
  rank: number;
  label: string;
  description: string;
}
export interface PermissionCatalog {
  tiers: Record<MiniappPermissionTier, TierInfo>;
  permissions: MiniappPermissionInfo[];
}

/** What each permission means (labels and tiers come from the server, which enforces them). */
export function usePermissionCatalog() {
  return useQuery({
    queryKey: ['miniapps', 'permissions'],
    queryFn: () => apiFetch<PermissionCatalog>('/miniapps/permissions'),
    staleTime: Infinity,
  });
}

export const REVIEWS_KEY = ['miniapps', 'reviews'] as const;

/** Every review record (reviewers only). */
export function useReviews(enabled = true) {
  return useQuery({
    enabled,
    queryKey: REVIEWS_KEY,
    queryFn: async () => (await apiFetch<{ items: MiniappReview[] }>('/miniapps/review')).items,
  });
}

export function useDecide(appId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (decision: MiniappReviewDecision) =>
      apiFetch<{ review: MiniappReview }>(`/miniapps/review/${appId}`, {
        method: 'POST',
        body: decision,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: REVIEWS_KEY });
      void qc.invalidateQueries({ queryKey: STATE_KEY });
      // Grants changed: whatever an app read through them is read again.
      void qc.invalidateQueries({ queryKey: ['miniapps', 'gateway'] });
    },
  });
}
