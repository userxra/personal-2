import { Component, Suspense } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Loading } from '../../../components/ui/misc';
import { holderOf } from './registry';
import type { KernelRole, KernelRoles } from './types';

/** A kernel app crashing shows a note in its place; the rest of the site keeps working. */
class Boundary extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed)
      return (
        <p className="py-4 text-sm text-bad">
          {this.props.name} ran into a problem. Reload the page to try again.
        </p>
      );
    return this.props.children;
  }
}

/**
 * Where the site shows a role (the miniapps screen, Home's widgets, an app's window, the
 * permission controller): it draws whatever its holder draws. The site itself draws none of it.
 * Kernel apps run in the site's own page, with `@miniapp/kernel` (docs/miniapps/KERNEL.md).
 */
export function RoleHost<R extends KernelRole>({ role, ...props }: { role: R } & KernelRoles[R]) {
  const holder = holderOf(role);
  if (!holder) return null;
  const Drawn = holder.roles[role] as ComponentType<KernelRoles[R]>;
  return (
    <Boundary name={holder.name}>
      <Suspense fallback={role === 'permissionController' ? null : <Loading className="py-4" />}>
        <Drawn {...(props as KernelRoles[R])} />
      </Suspense>
    </Boundary>
  );
}
