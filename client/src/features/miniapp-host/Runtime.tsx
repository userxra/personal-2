import { useQueryClient } from '@tanstack/react-query';
import { Component, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Loading } from '../../components/ui/misc';
import { useToast } from '../../context/ToastContext';
import type { MiniappPermission, MiniappState } from '../../../../shared/types';
import { grantsOf, launchAsk, needsConsent, reviewGrantsOf } from './access';
import { STATE_KEY, useMiniappState } from './api';
import { miniappById } from './registry';
import { MiniappContext, type MiniappPlaceLink, type MiniappSummary } from './sdk/context';
import type { MiniappDefinition } from './sdk/types';
import { SettingsLayer, settingsReady } from './SettingsLayer';

/** What the site knows of an app in this build (`system.apps`' names and icons). */
export const lookup = (id: string): MiniappSummary | null => {
  const d = miniappById(id);
  return d
    ? {
        name: d.name,
        icon: d.icon,
        description: d.description,
        features: d.about ?? [],
        version: d.version,
        category: d.category,
        author: d.author,
        system: !!d.system,
        permissions: d.permissions,
        required: d.required ?? [],
        askWhenUsed: d.askWhenUsed ?? [],
        dataUse: d.dataUse,
        hasWidget: !!d.Widget,
      }
    : null;
};

const ID = /^[a-z][a-z0-9-]{1,39}$/;

/** Where each place link goes (see MiniappPlaceLink); anything else goes nowhere. */
export function pathOf(to: MiniappPlaceLink): string | null {
  if (to === 'home') return '/miniapps';
  if (to === 'store' || to === 'wallpaper' || to === 'review') return `/miniapps/${to}`;
  const [kind, id = ''] = to.split(':');
  if (!ID.test(id)) return null;
  if (kind === 'app') return `/miniapps/${id}`;
  if (kind === 'store') return `/miniapps/store?open=app:${id}`;
  if (kind === 'info') return `/miniapps/settings?open=app:${id}`;
  if (kind === 'review') return `/miniapps/review/${id}`;
  return null;
}

/** What the site may open an app for: `kind:id`, or `kind:id:p1+p2` (Settings' requests). */
const OPENED = /^[a-z]{1,20}:[a-z0-9-]{1,40}(:[a-zA-Z.+]{1,300})?$/;

/** A miniapp crashing shows a note in its own box; the rest of the site keeps working. */
export class Boundary extends Component<
  { name: string; children: ReactNode },
  { failed: boolean }
> {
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

/** One request to Settings, waiting for the owner. */
interface Request {
  opened: string;
  /** Settings closed: how it ended, read from the state then. */
  settle: (state: MiniappState | undefined) => void;
}

/**
 * Everything a miniapp runs inside: its identity (for `useAppData`), loading and errors, and
 * requests for permissions. Those open the Settings app on top (`SettingsLayer`), as a phone's
 * system does: the app never answers for itself, nor does the site; Settings does, with the
 * owner, through its own permission.
 */
export function MiniappRuntime({
  definition,
  place,
  trial,
  opened: given,
  close,
  children,
}: {
  definition: MiniappDefinition;
  place: 'app' | 'widget';
  /** A reviewer's trial run, with the permissions being considered. Nothing is saved. */
  trial?: { grants: ReadonlySet<MiniappPermission> };
  /** What the site opened it for (Settings on top of another app); else read from `?open=`. */
  opened?: string;
  /** Closes it (Settings on top of another app). */
  close?: () => void;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const raw = given ?? (place === 'app' && !trial ? params.get('open') : null);
  const opened = raw && OPENED.test(raw) ? raw : null;
  const state = useMiniappState();
  const granted = trial?.grants ?? grantsOf(definition, state.data);
  const reviewed = trial?.grants ?? reviewGrantsOf(definition, state.data);
  const grantKey = [...granted].sort().join();
  const reviewedKey = [...reviewed].sort().join();

  // Requests to Settings, one at a time.
  const [queue, setQueue] = useState<Request[]>([]);
  const live = useRef({ data: state.data });
  live.current = { data: state.data };
  const waiting = useRef<Request[]>([]);
  waiting.current = queue;
  const autoAsked = useRef(new Set<MiniappPermission>());
  const pending = useRef(new Map<string, Promise<boolean>>());
  // Leaving (a link followed from Settings): whatever was waiting gets a no.
  useEffect(() => () => waiting.current.forEach((r) => r.settle(undefined)), []);

  /** Whether Settings may be asked for this app's `perms` (else they resolve false). */
  const askable = useCallback(
    (perms: MiniappPermission[]) => {
      const data = live.current.data;
      if (trial || place !== 'app' || close) return false;
      if (!data?.apps[definition.id]?.enabled || data.catalog[definition.id]?.system) return false;
      const review = reviewGrantsOf(definition, data);
      return perms.every((p) => review.has(p) && needsConsent(data, p));
    },
    [definition, trial, place, close],
  );

  const request = useCallback(
    (opened: string, done: (state: MiniappState | undefined) => boolean): Promise<boolean> => {
      if (!settingsReady(live.current.data)) {
        toast({ message: 'Settings isn’t available to ask you right now.', tone: 'error' });
        return Promise.resolve(false);
      }
      // The same request already waiting gets the same answer (one Settings page, not two).
      const same = pending.current.get(opened);
      if (same) return same;
      const answer = new Promise<boolean>((resolve) => {
        setQueue((q) => [
          ...q,
          {
            opened,
            settle: (s) => {
              pending.current.delete(opened);
              resolve(!!s && done(s));
            },
          },
        ]);
      });
      pending.current.set(opened, answer);
      return answer;
    },
    [toast],
  );

  const allowedIn = useCallback(
    (perms: MiniappPermission[]) => (s: MiniappState | undefined) => {
      const now = grantsOf(definition, s);
      return perms.every((p) => now.has(p));
    },
    [definition],
  );

  const ask = useCallback(
    (asked: MiniappPermission | MiniappPermission[]): Promise<boolean> => {
      const perms = [...new Set(Array.isArray(asked) ? asked : [asked])];
      const missing = perms.filter((p) => !grantsOf(definition, live.current.data).has(p));
      if (!missing.length) return Promise.resolve(true);
      if (!askable(missing)) return Promise.resolve(false);
      return request(`ask:${definition.id}:${missing.join('+')}`, allowedIn(perms));
    },
    [definition, askable, request, allowedIn],
  );

  /** Once per opening, when a feature uses a permission it doesn't hold (the toolkit's hooks). */
  const autoAsk = useCallback(
    (p: MiniappPermission) => {
      if (autoAsked.current.has(p) || grantsOf(definition, live.current.data).has(p)) return;
      if (!askable([p])) return;
      autoAsked.current.add(p);
      void ask(p);
    },
    [definition, askable, ask],
  );

  /** Whether it holds a permission now, read from the latest state (after an answer, say). */
  const holds = useCallback(
    (p: MiniappPermission) =>
      trial
        ? trial.grants.has(p)
        : grantsOf(definition, qc.getQueryData<MiniappState>(STATE_KEY)).has(p),
    [definition, trial, qc],
  );

  const pickDocuments = useCallback((): Promise<boolean> => {
    if (!askable(['documents.read'])) return Promise.resolve(false);
    return request(`pick:${definition.id}`, allowedIn(['documents.read']));
  }, [definition, askable, request, allowedIn]);

  const isTrial = !!trial;
  const value = useMemo(
    () => ({
      definition,
      place,
      open: () => (trial ? undefined : navigate(`/miniapps/${definition.id}`)),
      grants: granted,
      reviewed,
      trial: !!trial,
      lookup,
      go: (to: MiniappPlaceLink) => {
        const path = pathOf(to);
        if (!trial && path) navigate(path);
      },
      opened,
      ask,
      autoAsk,
      pickDocuments,
      holds,
      close,
    }),
    // The sets are rebuilt on every render; their contents decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      definition,
      place,
      navigate,
      grantKey,
      reviewedKey,
      isTrial,
      opened,
      ask,
      autoAsk,
      pickDocuments,
      holds,
      close,
    ],
  );

  // First opening (or a permission it can't work without was turned off): Settings asks before
  // the app runs. Leaving without what it needs goes back to the screen.
  const [launched, setLaunched] = useState(false);
  const launch = place === 'app' && !trial && !close ? launchAsk(definition, state.data) : null;
  const launching = !launched && !!launch && settingsReady(state.data);
  const launchOpened = launch
    ? `ask:${definition.id}:${[...launch.required, ...launch.also].join('+')}`
    : '';
  const endLaunch = () => {
    const after = launchAsk(definition, qc.getQueryData<MiniappState>(STATE_KEY));
    if (after?.required.length) navigate('/miniapps');
    else setLaunched(true);
  };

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

  if (launching) return <SettingsLayer opened={launchOpened} onClose={endLaunch} />;
  // Settings can't ask, and the app can't work without what it needs.
  if (launch?.required.length && !launched)
    return (
      <p className="text-sm text-ink-muted">
        {definition.name} needs permissions that only Settings can give, and Settings isn’t
        available yet.
      </p>
    );

  const top = queue[0];
  return (
    <MiniappContext.Provider value={value}>
      <Boundary name={definition.name}>
        <Suspense fallback={<Loading className="py-4" />}>{children}</Suspense>
      </Boundary>
      {top && (
        <SettingsLayer
          key={top.opened}
          opened={top.opened}
          onClose={() => {
            top.settle(qc.getQueryData<MiniappState>(STATE_KEY));
            setQueue((q) => q.slice(1));
          }}
        />
      )}
    </MiniappContext.Provider>
  );
}
