import type { ComponentType } from 'react';
import { KernelRuntime } from './KernelRuntime';
import { holderOf } from './registry';
import type { KernelRole, KernelRoles } from './types';

/**
 * Where the site shows a role (the miniapps screen, Home's widgets, an app's window): it draws
 * whatever its holder draws, inside the kernel runtime. The site itself draws none of it.
 */
export function RoleHost<R extends KernelRole>({ role, ...props }: { role: R } & KernelRoles[R]) {
  const holder = holderOf(role);
  if (!holder) return null;
  const Drawn = holder.roles[role] as ComponentType<KernelRoles[R]>;
  return (
    <KernelRuntime app={holder}>
      <Drawn {...(props as KernelRoles[R])} />
    </KernelRuntime>
  );
}
