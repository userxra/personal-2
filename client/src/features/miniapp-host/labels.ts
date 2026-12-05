import type { ReviewState } from './access';
import type { MiniappCategory } from './sdk/types';

export const CATEGORY_LABEL: Record<MiniappCategory, string> = {
  health: 'Health',
  productivity: 'Productivity',
  learning: 'Learning',
  insights: 'Insights',
  tools: 'Tools',
  fun: 'Fun',
};

export const REVIEW_STATE_LABEL: Record<ReviewState, string> = {
  new: 'New',
  update: 'Update',
  'update-rejected': 'Update turned down',
  published: 'In the Store',
  rejected: 'Turned down',
  unpublished: 'Taken out',
};
