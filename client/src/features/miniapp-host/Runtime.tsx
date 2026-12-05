import { Component, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Loading } from '../../components/ui/misc';
import type { MiniappPermission } from '../../../../shared/types';
import { grantsOf, launchAsk, needsConsent, reviewGrantsOf } from './access';
import { useMiniappState, useSetConsent } from './api';
import { AskPrompt } from './Consent';
import { miniappById } from './registry';
import { MiniappContext, type MiniappPlaceLink, type MiniappSummary } from './sdk/context';
import type { MiniappDefinition } from './sdk/types';

const lookup = (id: string): MiniappSummary | null => {
  const d = miniappById(id);
  return d
    ? {
        name: d.name,
        icon: d.icon,
        description: d.description,
        version: d.version,
        category: d.category,
        author: d.author,
        system: !!d.system,
        permissions: d.permissions,
        required: d.required ?? [],
        askWhenUsed: d.askWhenUsed ?? [],
        dataUse: d.dataUse,
      }
    : null;
};

/** Where each place link goes (see MiniappPlaceLink); anything else goes nowhere. */
function pathOf(to: MiniappPlaceLink): string | null {
  if (to === 'home') return '/miniapps';
  if (to === 'store' || to === 'wallpaper') return `/miniapps/${to}`;
  const [kind, id = ''] = to.split(':');
  if (!/^[a-z][a-z0-9-]{1,39}$/.test(id)) return null;
  return kind === 'app' ? `/miniapps/${id}` : kind === 'store' ? `/miniapps/store/${id}` : null;
}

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
  const [params] = useSearchParams();
  const raw = place === 'app' && !trial ? params.get('open') : null;
  const opened = raw && /^[a-z]{1,20}:[a-z0-9-]{1,40}$/.test(raw) ? raw : null;
  const state = useMiniappState();
  const setConsent = useSetConsent();
  const granted = trial?.grants ?? grantsOf(definition, state.data);
  const grantKey = [...granted].sort().join();

  // A prompt for a permission a feature needs now (`useAskPermission`): one at a time.
  const [asking, setAsking] = useState<MiniappPermission | null>(null);
  const pending = useRef<((allowed: boolean) => void) | null>(null);
  const live = useRef({ granted, data: state.data });
  live.current = { granted, data: state.data };
  const ask = useCallback(
    (p: MiniappPermission): Promise<boolean> => {
      const { granted: now, data } = live.current;
      if (now.has(p)) return Promise.resolve(true);
      if (trial || !reviewGrantsOf(definition, data).has(p) || !needsConsent(data, p))
        return Promise.resolve(false);
      if (!data?.apps[definition.id]?.enabled || data.catalog[definition.id]?.system)
        return Promise.resolve(false);
      pending.current?.(false);
      return new Promise((resolve) => {
        pending.current = resolve;
        setAsking(p);
      });
    },
    [definition, trial],
  );
  const settle = (allowed: boolean) => {
    pending.current?.(allowed);
    pending.current = null;
    setAsking(null);
  };
  const answer = (allowed: boolean) => {
    if (!asking) return;
    setConsent
      .mutateAsync({ id: definition.id, consent: { [asking]: allowed } })
      .then(() => settle(allowed))
      .catch(() => settle(false));
  };
  const value = useMemo(
    () => ({
      definition,
      place,
      open: () => (trial ? undefined : navigate(`/miniapps/${definition.id}`)),
      grants: granted,
      trial: !!trial,
      lookup,
      go: (to: MiniappPlaceLink) => {
        const path = pathOf(to);
        if (!trial && path) navigate(path);
      },
      opened,
      ask,
    }),
    // The set is rebuilt on every render; its contents decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [definition, place, navigate, grantKey, !!trial, opened, ask],
  );

  // A widget of an app whose first-launch questions aren't answered yet waits for them.
  if (place === 'widget' && !trial && launchAsk(definition, state.data))
    return (
      <button
        type="button"
        onClick={() => navigate(`/miniapps/${definition.id}`)}
        className="w-full py-2 text-left text-sm text-ink-muted hover:text-ink"
      >
        Open {definition.name} to finish setting it up.
      </button>
    );

  return (
    <MiniappContext.Provider value={value}>
      <Boundary name={definition.name}>
        <Suspense fallback={<Loading className="py-4" />}>{children}</Suspense>
      </Boundary>
      {asking && (
        <AskPrompt
          def={definition}
          permission={asking}
          onAnswer={answer}
          onDismiss={() => settle(false)}
          busy={setConsent.isPending}
        />
      )}
    </MiniappContext.Provider>
  );
}
