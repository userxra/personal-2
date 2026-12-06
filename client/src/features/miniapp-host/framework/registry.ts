import { MINIAPPS } from '../registry';
import type { KernelAppDefinition, KernelRole } from './types';
import { isKernelAppId, KERNEL_APP_IDS } from './types';

/**
 * Every kernel app in client/kernel/: each folder's index.ts, found at build time, like the
 * miniapps' registry. Kernel apps are part of the site: never reviewed, never in the Store, no
 * icon, every permission.
 */
const modules = import.meta.glob<{ default: KernelAppDefinition }>(
  '../../../../kernel/*/index.ts',
  {
    eager: true,
  },
);

export const KERNEL_APPS: KernelAppDefinition[] = Object.entries(modules).map(([path, mod]) => {
  const folder = path.split('/').at(-2) ?? '';
  const def = mod.default;
  if (!def || def.id !== folder || !isKernelAppId(folder))
    throw new Error(`kernel/${folder}/index.ts must export defineKernelApp({ id: '${folder}' })`);
  return def;
});

for (const id of KERNEL_APP_IDS)
  if (!KERNEL_APPS.some((k) => k.id === id)) throw new Error(`Kernel app "${id}" is missing`);
for (const m of MINIAPPS)
  if (isKernelAppId(m.id)) throw new Error(`Miniapp id "${m.id}" belongs to a kernel app`);

/** The kernel app holding `role`. A role has exactly one holder (checked here). */
export function holderOf(role: KernelRole): KernelAppDefinition | undefined {
  const holders = KERNEL_APPS.filter((k) => k.roles[role]);
  if (holders.length > 1)
    throw new Error(`Role "${role}" is held by ${holders.map((h) => h.id).join(' and ')}`);
  return holders[0];
}
