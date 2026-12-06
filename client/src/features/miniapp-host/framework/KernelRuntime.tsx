import { Suspense, useMemo } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loading } from '../../../components/ui/misc';
import type { MiniappPermission } from '../../../../../shared/types';
import { CLOCK_ICON } from '../builtins';
import { Boundary, lookup, pathOf } from '../Runtime';
import { MiniappContext, type MiniappPlaceLink, type MiniappRuntime } from '../sdk/context';
import type { MiniappDefinition } from '../sdk/types';
import type { KernelAppDefinition } from './types';

/** Every permission, held without asking (a kernel app is part of the site). */
class Everything extends Set<MiniappPermission> {
  override has(): boolean {
    return true;
  }
}
const ALL: ReadonlySet<MiniappPermission> = new Everything();

const nothing = () => {};

/**
 * What a kernel app runs inside: the same context a miniapp gets, so the toolkit
 * (`@miniapp/sdk`) works in it too, but holding every permission, never asking, never in a
 * trial. Its gateway calls carry its own id; the server lets kernel apps through
 * (`KERNEL_APPS` in server/src/permissions.ts).
 */
export function KernelRuntime({
  app,
  children,
}: {
  app: KernelAppDefinition;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const value = useMemo((): MiniappRuntime => {
    // The toolkit reads an app's definition (its id for data and the gateway, its name for
    // messages). A kernel app has no icon, Store page or permissions list of its own.
    const definition: MiniappDefinition = {
      id: app.id,
      name: app.name,
      description: app.description,
      version: app.version,
      category: 'tools',
      author: 'Notebook',
      system: true,
      permissions: {},
      initialData: null,
      icon: CLOCK_ICON,
      App: () => null,
    };
    return {
      definition,
      place: 'app',
      open: nothing,
      grants: ALL,
      reviewed: ALL,
      trial: false,
      lookup,
      go: (to: MiniappPlaceLink) => {
        const path = pathOf(to);
        if (path) navigate(path);
      },
      opened: null,
      ask: () => Promise.resolve(true),
      autoAsk: nothing,
      holds: () => true,
      pickDocuments: () => Promise.resolve(true),
    };
  }, [app, navigate]);
  return (
    <MiniappContext.Provider value={value}>
      <Boundary name={app.name}>
        <Suspense fallback={<Loading className="py-4" />}>{children}</Suspense>
      </Boundary>
    </MiniappContext.Provider>
  );
}
