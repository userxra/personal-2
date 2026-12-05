import { createContext, useContext } from 'react';
import type { MiniappPermission } from '../../../../../shared/types';
import type { MiniappDefinition, MiniappIconSpec } from './types';

export interface MiniappRuntime {
  definition: MiniappDefinition;
  /** Opens the app's own screen (from a widget). */
  open: () => void;
  /** Where it is shown: its own screen, or a widget on Home. */
  place: 'app' | 'widget';
  /** What it was granted (see `usePermission`). */
  grants: ReadonlySet<MiniappPermission>;
  /** A reviewer's trial run in Review: reads work, nothing is ever saved. */
  trial: boolean;
  /** Name and icon of an app in this build (for `system.apps`). */
  lookup: (id: string) => { name: string; icon: MiniappIconSpec } | null;
}

export const MiniappContext = createContext<MiniappRuntime | null>(null);

/** The miniapp this component belongs to. */
export function useMiniapp(): MiniappRuntime {
  const ctx = useContext(MiniappContext);
  if (!ctx) throw new Error('useMiniapp must be used inside a miniapp');
  return ctx;
}

/** Whether this app holds a permission (so it can leave out what it may not do). */
export function usePermission(permission: MiniappPermission): boolean {
  return useMiniapp().grants.has(permission);
}

const warned = new Set<string>();
/** Notes once in the console that an app used something it wasn't granted. */
export function deny(appId: string, permission: MiniappPermission) {
  const key = `${appId}|${permission}`;
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`Miniapp "${appId}" has not been granted "${permission}"; ignored.`);
}
