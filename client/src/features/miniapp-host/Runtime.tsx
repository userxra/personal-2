import { Component, Suspense, useMemo } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loading } from '../../components/ui/misc';
import type { MiniappPermission } from '../../../../shared/types';
import { grantsOf } from './access';
import { useMiniappState } from './api';
import { miniappById } from './registry';
import { MiniappContext } from './sdk/context';
import type { MiniappDefinition } from './sdk/types';

const lookup = (id: string) => {
  const d = miniappById(id);
  return d ? { name: d.name, icon: d.icon } : null;
};

/** A miniapp crashing shows a note in its own box; the rest of the site keeps working. */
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

/** Everything a miniapp runs inside: its identity (for `useAppData`), loading and errors. */
export function MiniappRuntime({
  definition,
  place,
  trial,
  children,
}: {
  definition: MiniappDefinition;
  place: 'app' | 'widget';
  /** A reviewer's trial run, with the permissions being considered. Nothing is saved. */
  trial?: { grants: ReadonlySet<MiniappPermission> };
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const state = useMiniappState();
  const granted = trial?.grants ?? grantsOf(definition, state.data);
  const grantKey = [...granted].sort().join();
  const value = useMemo(
    () => ({
      definition,
      place,
      open: () => (trial ? undefined : navigate(`/miniapps/${definition.id}`)),
      grants: granted,
      trial: !!trial,
      lookup,
    }),
    // The set is rebuilt on every render; its contents decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [definition, place, navigate, grantKey, !!trial],
  );
  return (
    <MiniappContext.Provider value={value}>
      <Boundary name={definition.name}>
        <Suspense fallback={<Loading className="py-4" />}>{children}</Suspense>
      </Boundary>
    </MiniappContext.Provider>
  );
}
