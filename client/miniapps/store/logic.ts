import type { MiniappListItem, MiniappPermission } from '@miniapp/sdk';

export const CATEGORY: Record<string, string> = {
  health: 'Health',
  productivity: 'Productivity',
  learning: 'Learning',
  insights: 'Insights',
  tools: 'Tools',
  fun: 'Fun',
};

/** In the Store: approved, and in this build. */
export const isLive = (a: MiniappListItem) => a.status === 'published' && !!a.about;

/** This build is newer than the approved version, or asks for more: it waits for review. */
export function hasUpdate(a: MiniappListItem): boolean {
  if (!a.about || a.status !== 'published') return false;
  const asked = Object.keys(a.about.permissions) as MiniappPermission[];
  return a.version !== a.about.version || asked.some((p) => !a.requested.includes(p));
}

/** The Store's three groups, each by name. */
export function groupsOf(apps: MiniappListItem[]) {
  const live = apps.filter(isLive);
  return {
    available: live.filter((a) => !a.system && !a.installed),
    installed: live.filter((a) => !a.system && a.installed),
    system: live.filter((a) => a.system),
  };
}
