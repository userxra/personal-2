import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  Component,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { MiniappPermission } from '../../../../../../shared/types';
import { ConfirmProvider } from '../../../../context/ConfirmContext';
import { cn } from '../../../../lib/cn';
import { MiniappContext, type MiniappPlaceLink, type MiniappRuntime } from '../context';
import { appDataQuery } from '../data';
import { useNow } from '../dates';
import type { MiniappCode, MiniappDefinition } from '../types';
import { call, on, send } from './bridge';
import { setInitialPending } from './pending';
import type { FrameGrants, FrameInit, FrameInsets, FrameLayout, FrameLive } from './protocol';

/**
 * Starts an app inside its sandboxed frame (the app's bundle calls this with its code): asks
 * the site what it is opened for, then draws its screen, its widget, or (in a hidden frame) its
 * badge and live icon. Everything the app reaches goes through the bridge.
 */

/** The permissions it holds now, kept up to date by the site. */
let grants = { held: new Set<MiniappPermission>(), reviewed: new Set<MiniappPermission>() };
const grantListeners = new Set<() => void>();
function setGrants(g: FrameGrants) {
  grants = { held: new Set(g.grants), reviewed: new Set(g.reviewed) };
  grantListeners.forEach((l) => l());
}
const subscribeGrants = (l: () => void) => {
  grantListeners.add(l);
  return () => void grantListeners.delete(l);
};

function setInsets(i: FrameInsets) {
  const s = document.documentElement.style;
  s.setProperty('--page-px', `${Math.max(0, Number(i.pagePadding) || 16)}px`);
  for (const side of ['top', 'right', 'bottom', 'left'] as const)
    s.setProperty(`--safe-${side}`, `${Math.max(0, Number(i[side]) || 0)}px`);
}

function setTheme(className: string) {
  document.documentElement.className = String(className);
}

/** Calm "Loading…", shown only when loading takes more than a moment. */
function Loading() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShow(true), 350);
    return () => clearTimeout(t);
  }, []);
  return (
    <p className={cn('py-6 text-sm text-ink-faint', !show && 'invisible')} role="status">
      Loading…
    </p>
  );
}

/** A crash shows a note in the app's own frame; the site goes on. */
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

/** How the frame lays out its page, as the site's own pages are (`Page`). */
const OUTER: Record<FrameLayout, string> = {
  // Under the site's title bar, aligned with it (the site gives its side margin).
  page: 'mx-auto w-full max-w-6xl px-[var(--page-px,1rem)] pb-10 pt-6',
  full: 'mx-auto w-full max-w-6xl px-[var(--page-px,1rem)] pb-10',
  layer:
    'mx-auto w-full max-w-[43rem] px-4 pb-[calc(2rem+var(--safe-bottom,0px))] pt-[calc(1.5rem+var(--safe-top,0px))] sm:px-6 lg:pt-[calc(2.5rem+var(--safe-top,0px))]',
  trial: 'px-4 pb-6',
  widget: '',
  background: '',
};
const INNER: Record<FrameLayout, string> = {
  page: 'max-w-[43rem]',
  full: 'max-w-[43rem]',
  layer: '',
  trial: '',
  widget: '',
  background: '',
};

/**
 * Tells the site once the app's own content (not a loading fallback) is on screen, so it can
 * show the frame then, faded in, rather than a blank one.
 */
let told = false;
function Shown() {
  useEffect(() => {
    if (told) return;
    told = true;
    requestAnimationFrame(() => requestAnimationFrame(() => send('shown')));
  }, []);
  return null;
}

function Runtime({
  init,
  def,
  children,
}: {
  init: FrameInit;
  def: MiniappDefinition;
  children: ReactNode;
}) {
  const g = useSyncExternalStore(subscribeGrants, () => grants);
  const value = useMemo(
    (): MiniappRuntime => ({
      definition: def,
      place: init.place === 'app' ? 'app' : 'widget',
      open: () => send('open'),
      grants: g.held,
      reviewed: g.reviewed,
      trial: init.trial,
      lookup: (id) => init.apps[id] ?? null,
      go: (to: MiniappPlaceLink) => send('go', { to }),
      opened: init.opened,
      ask: async (asked) => {
        const permissions = [...new Set(Array.isArray(asked) ? asked : [asked])];
        const r = await call<FrameGrants & { ok: boolean }>('ask', { permissions });
        setGrants(r);
        return r.ok;
      },
      autoAsk: (permission) => send('auto-ask', { permission }),
      holds: (p) => grants.held.has(p),
      pickDocuments: async () => {
        const r = await call<FrameGrants & { ok: boolean }>('pick');
        setGrants(r);
        return r.ok;
      },
      close: init.closable ? () => send('close') : undefined,
    }),
    [init, def, g],
  );
  return (
    <MiniappContext.Provider value={value}>
      <Boundary name={def.name}>
        <Suspense fallback={init.place === 'app' ? <Loading /> : null}>
          <Shown />
          {children}
        </Suspense>
      </Boundary>
    </MiniappContext.Provider>
  );
}

/** A widget's frame grows with it: the site sizes the frame to its height. */
function useReportHeight() {
  useLayoutEffect(() => {
    const el = document.getElementById('root')!;
    let last = -1;
    const report = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h !== last) send('resize', { height: (last = h) });
    };
    const ro = new ResizeObserver(report);
    ro.observe(el);
    report();
    return () => ro.disconnect();
  }, []);
}

function WidgetPlace({ Widget }: { Widget: NonNullable<MiniappCode['Widget']> }) {
  useReportHeight();
  return <Widget />;
}

/** A hidden frame: the app's badge and live icon, worked out from its data. */
function Background({ def }: { def: MiniappDefinition }) {
  const g = useSyncExternalStore(subscribeGrants, () => grants);
  const q = useQuery({ ...appDataQuery(def), enabled: g.held.has('app.storage') });
  const now = useNow();
  const picture = useRef<HTMLDivElement>(null);
  let badge: FrameLive['badge'] = null;
  let live: ReturnType<NonNullable<MiniappCode['liveIcon']>> = null;
  if (q.isSuccess) {
    const data = q.data.data ?? def.initialData;
    try {
      if (def.badge && g.held.has('app.badge')) badge = def.badge(data, now);
    } catch {
      // A broken badge shows none.
    }
    try {
      if (def.liveIcon && g.held.has('app.liveIcon')) live = def.liveIcon(data, now);
    } catch {
      // A broken live icon falls back to the usual one.
    }
  }
  const Glyph = live?.glyph;
  const key = JSON.stringify([badge, live && { ...live, glyph: undefined }]);
  useEffect(() => {
    if (!q.isSuccess) return;
    const svg = picture.current?.innerHTML || undefined;
    const { glyph: _glyph, ...colours } = live ?? {};
    send('live', { badge, icon: live ? { ...colours, svg } : null } satisfies FrameLive);
    // Sent again whenever the badge, the colours or the picture change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, Glyph, q.isSuccess]);
  return (
    <div ref={picture} hidden>
      {Glyph && <Glyph strokeWidth={live?.fill ? undefined : 2.25} />}
    </div>
  );
}

export async function start(code: MiniappCode) {
  const init = await call<FrameInit>('ready');
  const def = { ...init.manifest, ...code } as MiniappDefinition;
  setGrants(init);
  setInsets(init.insets);
  setTheme(init.theme);
  setInitialPending(init.pending);
  on<FrameGrants>('grants', setGrants);
  on<FrameInsets>('insets', setInsets);
  on<string>('theme', setTheme);

  const qc = new QueryClient({
    defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
  });
  // Something changed elsewhere (another frame of the app, another tab): read it again.
  on('invalidate', () => void qc.invalidateQueries({ queryKey: ['miniapps'] }));

  // The page's centred column lines up with the site's around the frame: scrollbar space, where
  // there is any, is kept on both sides.
  if (init.layout === 'page' || init.layout === 'full')
    document.documentElement.style.scrollbarGutter = 'stable both-edges';
  const quiet = init.layout === 'widget' || init.layout === 'background';
  if (quiet) {
    document.documentElement.style.background = 'transparent';
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.style.scrollbarGutter = 'auto';
    document.body.style.background = 'transparent';
  }

  let body: ReactNode;
  if (init.place === 'background') body = <Background def={def} />;
  else if (init.place === 'widget') body = def.Widget ? <WidgetPlace Widget={def.Widget} /> : null;
  else body = <def.App />;

  const root = document.getElementById('root')!;
  root.className = OUTER[init.layout];
  createRoot(root).render(
    <QueryClientProvider client={qc}>
      <ConfirmProvider>
        <Runtime init={init} def={def}>
          <div className={INNER[init.layout]}>{body}</div>
        </Runtime>
      </ConfirmProvider>
    </QueryClientProvider>,
  );
}
