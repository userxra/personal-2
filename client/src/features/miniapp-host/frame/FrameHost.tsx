import { useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { MiniappPermission, MiniappSettings, MiniappState } from '../../../../../shared/types';
import { Loading } from '../../../components/ui/misc';
import { useToast } from '../../../context/ToastContext';
import { ApiError, API_BASE, apiBytes, apiFetch, NetworkError } from '../../../lib/apiFetch';
import { useBackToClose } from '../../../lib/backClose';
import { cn } from '../../../lib/cn';
import { readJSON, removeKey, writeJSON } from '../../../lib/storage';
import { grantsOf, launchAsk, needsConsent, reviewGrantsOf } from '../access';
import { STATE_KEY, useMiniappState } from '../api';
import { controllerReady, requestFromController } from '../framework/requests';
import { setAppView } from '../place';
import type { AppManifest } from '../registry';
import { settingsReady } from '../SettingsLayer';
import { MARK, type BridgeError, type Message } from '../sdk/frame/bridge';
import type { FrameInit, FrameInsets, FrameLayout } from '../sdk/frame/protocol';
import { frameDocument, onFramesChanged } from './document';
import { setLive } from './live';
import { fileRouteOf, OPENED, pathOf, routeOf, SUMMARIES } from './routes';

/**
 * An app running in its own sandboxed frame (docs/miniapps/PLATFORM.md, "Isolation"). The site
 * never runs an app's code in its own page: the frame has an opaque origin (`sandbox` without
 * `allow-same-origin`), no network (its Content-Security-Policy), no cookies and no storage.
 * Everything it reaches comes through here, as messages, and is checked against the app's own
 * permissions; the app's id is this frame's, never what a message says. The server checks every
 * permission again.
 */

/** Every frame on the page, to tell them all when something changed. */
const everyFrame = new Set<(name: string, value?: unknown) => void>();
let broadcastTimer: ReturnType<typeof setTimeout> | undefined;
/** Tells every frame to read its data again (after a change made anywhere). */
function invalidateFrames() {
  clearTimeout(broadcastTimer);
  broadcastTimer = setTimeout(() => everyFrame.forEach((post) => post('invalidate')), 120);
}

/** Changes the site hears of (another tab, the server's events) reach the frames too. */
let watching: QueryClient | null = null;
function watchChanges(qc: QueryClient) {
  if (watching === qc) return;
  watching = qc;
  qc.getQueryCache().subscribe((e) => {
    if (
      e.type === 'updated' &&
      e.action.type === 'invalidate' &&
      e.query.queryKey[0] === 'miniapps'
    )
      invalidateFrames();
  });
}

const toBridgeError = (err: unknown): BridgeError =>
  err instanceof ApiError
    ? { status: err.status, code: err.code, message: err.message, details: err.details }
    : err instanceof NetworkError
      ? { status: 0, code: 'NETWORK', message: err.message }
      : { status: 0, code: 'REFUSED', message: err instanceof Error ? err.message : 'Refused' };

const refused = (what: string) => new Error(`${what} isn’t allowed here`);

/** The phone's safe areas, measured once (a frame gets only what it touches). */
let safe: { top: number; right: number; bottom: number; left: number } | null = null;
function safeAreas() {
  if (safe) return safe;
  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  safe = {
    top: parseFloat(cs.paddingTop) || 0,
    right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0,
    left: parseFloat(cs.paddingLeft) || 0,
  };
  probe.remove();
  return safe;
}

/** The site's page margin at this width (`PAGE_FRAME`: px-4, sm:px-6, lg:px-10). */
const pagePadding = () => (innerWidth >= 1024 ? 40 : innerWidth >= 640 ? 24 : 16);

function insetsOf(el: HTMLElement | null): FrameInsets {
  const s = safeAreas();
  const r = el?.getBoundingClientRect();
  if (!r) return { pagePadding: pagePadding(), top: 0, right: 0, bottom: 0, left: 0 };
  return {
    pagePadding: pagePadding(),
    top: r.top <= 0.5 ? s.top : 0,
    right: r.right >= innerWidth - 0.5 ? s.right : 0,
    bottom: r.bottom >= innerHeight - 0.5 ? s.bottom : 0,
    left: r.left <= 0.5 ? s.left : 0,
  };
}

/** The site's colour for the phone's status bar (its background). */
function restoreStatusBar() {
  const meta = document.querySelector('meta[name="theme-color"]');
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (meta && bg) meta.setAttribute('content', `rgb(${bg.split(/\s+/).join(', ')})`);
}

/** One entry of the site's history for something open inside the frame (Back closes it). */
function BackEntry({ onBack }: { onBack: () => void }) {
  useBackToClose(true, onBack);
  return null;
}

const VIEW = /^[a-z0-9-]{1,40}$/;
const STATUS_COLOR = /^#[0-9a-fA-F]{3,8}$|^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/;

export interface FrameHostProps {
  app: AppManifest;
  /** Its screen, its widget, or (hidden) its badge and live icon. */
  place: 'app' | 'widget' | 'background';
  layout: FrameLayout;
  /** A reviewer's trial run, with the permissions being considered. Nothing is saved. */
  trial?: { grants: ReadonlySet<MiniappPermission> };
  /** What the site opened it for (Settings for a request); else read from `?open=`. */
  opened?: string;
  /** Opened on top of another app: closes it (Settings for a request). */
  onClose?: () => void;
  /** The frame fills the height left on the screen (an app's own screen). */
  fill?: boolean;
  className?: string;
  style?: CSSProperties;
}

/**
 * Runs `app` in a frame. For its own screen, first asks the owner (through the permission
 * controller) for what it needs at first launch, as before it ran in the page.
 */
export function FrameHost(props: FrameHostProps) {
  const { app, place, trial, onClose } = props;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const state = useMiniappState();

  // First opening (or a permission it can't work without was turned off): Settings asks before
  // the app runs. Leaving without what it needs goes back to the screen.
  const [launched, setLaunched] = useState(false);
  const launch = place === 'app' && !trial && !onClose ? launchAsk(app, state.data) : null;
  const launching = !launched && !!launch && settingsReady(state.data) && controllerReady();
  const launchOpened = launch
    ? `ask:${app.id}:${[...launch.required, ...launch.also].join('+')}`
    : '';
  useEffect(() => {
    if (!launching) return;
    let live = true;
    void requestFromController(launchOpened).then(() => {
      if (!live) return;
      const after = launchAsk(app, qc.getQueryData<MiniappState>(STATE_KEY));
      if (after?.required.length) navigate('/miniapps');
      else setLaunched(true);
    });
    return () => {
      live = false;
    };
  }, [launching, launchOpened, app, qc, navigate]);

  // A widget of an app whose first-launch questions aren't answered yet waits for them.
  if (place === 'widget' && !trial && launchAsk(app, state.data))
    return (
      <button
        type="button"
        onClick={() => navigate(`/miniapps/${app.id}`)}
        className="w-full py-2 text-left text-sm text-ink-muted hover:text-ink"
      >
        Open {app.name} to finish setting it up.
      </button>
    );
  if (launching) return null;
  if (launch?.required.length && !launched)
    return (
      <p className={cn('text-sm text-ink-muted', props.fill && 'px-4 pt-6 sm:px-6 lg:px-10')}>
        {app.name} needs permissions that only Settings can give, and Settings isn’t available yet.
      </p>
    );
  return <Frame {...props} />;
}

function Frame({
  app,
  place,
  layout,
  trial,
  opened: given,
  onClose,
  fill,
  className,
  style,
}: FrameHostProps) {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const state = useMiniappState();
  const iframe = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  const [height, setHeight] = useState<number | null>(null);
  const [backs, setBacks] = useState<number[]>([]);

  const raw = given ?? (place === 'app' && !trial ? params.get('open') : null);
  const opened = raw && OPENED.test(raw) ? raw : null;
  const grants = useMemo(
    () => trial?.grants ?? grantsOf(app, state.data),
    [trial, app, state.data],
  );
  const reviewed = useMemo(
    () => trial?.grants ?? reviewGrantsOf(app, state.data),
    [trial, app, state.data],
  );
  const grantKey = [...grants].sort().join();
  const reviewedKey = [...reviewed].sort().join();

  // The frame's document (again when the app's code changes in development).
  useEffect(() => {
    let live = true;
    setDoc(null);
    frameDocument(app.id).then(
      (d) => live && setDoc(d),
      (e: Error) => live && setFailed(e.message),
    );
    return () => {
      live = false;
    };
  }, [app.id, generation]);
  useEffect(() => onFramesChanged(() => setGeneration((g) => g + 1)), []);

  const post = useCallback((msg: Message) => {
    iframe.current?.contentWindow?.postMessage(msg, '*');
  }, []);
  const emit = useCallback(
    (name: string, value?: unknown) => post({ [MARK]: 1, kind: 'event', name, value }),
    [post],
  );

  // What the bridge needs to know now (the handler stays the same between renders).
  const now = useRef({ grants, reviewed, opened, trial, onClose, place, layout });
  now.current = { grants, reviewed, opened, trial, onClose, place, layout };
  const autoAsked = useRef(new Set<MiniappPermission>());
  const started = useRef(false);

  const currentState = useCallback(() => qc.getQueryData<MiniappState>(STATE_KEY), [qc]);
  const grantsNow = useCallback(() => {
    const t = now.current.trial;
    const s = currentState();
    return {
      grants: [...(t?.grants ?? grantsOf(app, s))],
      reviewed: [...(t?.grants ?? reviewGrantsOf(app, s))],
    };
  }, [app, currentState]);

  /** Whether Settings may be asked for these permissions of this app (else they're refused). */
  const askable = useCallback(
    (perms: MiniappPermission[]) => {
      const s = currentState();
      const { trial: t, place: p, onClose: c } = now.current;
      if (t || p !== 'app' || c) return false;
      if (!s?.apps[app.id]?.enabled || s.catalog[app.id]?.system) return false;
      const review = reviewGrantsOf(app, s);
      return perms.every((x) => review.has(x) && needsConsent(s, x));
    },
    [app, currentState],
  );

  const ask = useCallback(
    async (opened: string, perms: MiniappPermission[]) => {
      if (!settingsReady(currentState()) || !controllerReady()) {
        toast({ message: 'Settings isn’t available to ask you right now.', tone: 'error' });
        return false;
      }
      await requestFromController(opened);
      const held = grantsOf(app, currentState());
      return perms.every((p) => held.has(p));
    },
    [app, currentState, toast],
  );

  const askFor = useCallback(
    async (asked: unknown) => {
      const perms = [...new Set(Array.isArray(asked) ? asked : [])].filter(
        (p): p is MiniappPermission => typeof p === 'string',
      );
      const missing = perms.filter((p) => !grantsOf(app, currentState()).has(p));
      if (!perms.length) return false;
      if (!missing.length) return true;
      if (!askable(missing)) return false;
      return ask(`ask:${app.id}:${missing.join('+')}`, perms);
    },
    [app, currentState, askable, ask],
  );

  /** After a change the frame made: the site's state, then every frame, read it again. */
  const afterChange = useCallback(
    (res: unknown) => {
      const r = res as { state?: MiniappState; settings?: MiniappSettings } | null;
      if (r?.state && typeof r.state === 'object' && 'catalog' in r.state)
        qc.setQueryData(STATE_KEY, r.state);
      else if (r?.settings && typeof r.settings === 'object')
        qc.setQueryData<MiniappState>(STATE_KEY, (s) => (s ? { ...s, settings: r.settings! } : s));
      void qc.invalidateQueries({
        queryKey: ['miniapps'],
        predicate: (q) => q.queryKey[1] !== 'state' || !r?.state,
      });
      invalidateFrames();
    },
    [qc],
  );

  const handle = useCallback(
    async (method: string, args: Record<string, unknown>): Promise<unknown> => {
      const { trial: t, place: p, onClose: c } = now.current;
      switch (method) {
        case 'ready': {
          started.current = true;
          const { color: _color, ...icon } = app.icon;
          const init: FrameInit = {
            manifest: { ...app, icon },
            place: p,
            layout: now.current.layout,
            trial: !!t,
            ...grantsNow(),
            opened: now.current.opened,
            closable: !!c,
            apps: SUMMARIES,
            pending: t || p === 'background' ? null : readJSON(`miniapp:pending:${app.id}`),
            theme: document.documentElement.className,
            insets: insetsOf(iframe.current),
          };
          return init;
        }
        case 'fetch': {
          const route = routeOf(app.id, args, !!t);
          if (!route) throw refused('This request');
          const file = args.file;
          let body: unknown = args.body;
          if (file !== undefined) {
            if (!(file instanceof File) || route.method !== 'POST') throw refused('This upload');
            body = new FormData();
            (body as FormData).append('file', file);
          }
          const res = await apiFetch<unknown>(route.path, {
            method: route.method,
            body: route.method === 'GET' ? undefined : body,
            query: Object.fromEntries(route.query),
          });
          if (route.method !== 'GET') afterChange(res);
          return res;
        }
        case 'blob': {
          const route = fileRouteOf(app.id, args.path, !!t);
          if (!route) throw refused('Reading this file');
          const { bytes, type } = await apiBytes(route.path, Object.fromEntries(route.query));
          return { bytes, type };
        }
        case 'download': {
          const route = fileRouteOf(app.id, args.path, !!t);
          if (!route) throw refused('This download');
          route.query.set('download', '1');
          const a = document.createElement('a');
          a.href = `${API_BASE}${route.path}?${route.query}`;
          a.rel = 'noopener';
          a.click();
          return null;
        }
        case 'toast': {
          if (!now.current.grants.has('app.notify')) return null;
          const id = Number(args.id);
          const label = typeof args.action === 'string' ? args.action.slice(0, 40) : null;
          toast({
            message: String(args.message ?? '').slice(0, 300),
            tone: args.tone === 'error' ? 'error' : 'default',
            action: label ? { label, onClick: () => emit('toast-action', id) } : undefined,
          });
          return null;
        }
        case 'go': {
          const path = pathOf(String(args.to ?? ''));
          if (!t && path) navigate(path);
          return null;
        }
        case 'open':
          if (!t && p === 'widget') navigate(`/miniapps/${app.id}`);
          return null;
        case 'ask': {
          const ok = await askFor(args.permissions);
          return { ok, ...grantsNow() };
        }
        case 'auto-ask': {
          const perm = args.permission as MiniappPermission;
          if (typeof perm !== 'string' || autoAsked.current.has(perm)) return null;
          if (grantsOf(app, currentState()).has(perm) || !askable([perm])) return null;
          autoAsked.current.add(perm);
          void askFor([perm]);
          return null;
        }
        case 'pick': {
          if (!askable(['documents.read'])) return { ok: false, ...grantsNow() };
          const ok = await ask(`pick:${app.id}`, ['documents.read']);
          return { ok, ...grantsNow() };
        }
        case 'close':
          c?.();
          return null;
        case 'view':
          if (p === 'app' && !t && !c)
            setAppView(
              app.id,
              typeof args.name === 'string' && VIEW.test(args.name) ? args.name : null,
            );
          return null;
        case 'status-bar': {
          if (p !== 'app' || !now.current.grants.has('app.fullScreen')) return null;
          const color =
            typeof args.color === 'string' && STATUS_COLOR.test(args.color) ? args.color : null;
          if (color)
            document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
          else restoreStatusBar();
          return null;
        }
        case 'resize': {
          const h = Number(args.height);
          if (p === 'widget' && Number.isFinite(h)) setHeight(Math.max(0, Math.min(h, 4000)));
          return null;
        }
        case 'back-push':
        case 'back-release': {
          const token = Number(args.token);
          if (!Number.isInteger(token)) return null;
          setBacks((b) =>
            method === 'back-push'
              ? b.includes(token) || b.length > 20
                ? b
                : [...b, token]
              : b.filter((x) => x !== token),
          );
          return null;
        }
        case 'pending-set': {
          if (t || p === 'background') return null;
          const key = `miniapp:pending:${app.id}`;
          if (args.value === null || args.value === undefined) removeKey(key);
          else if (JSON.stringify(args.value).length < 1_000_000) writeJSON(key, args.value);
          return null;
        }
        case 'live':
          if (p === 'background') setLive(app.id, args);
          return null;
        default:
          throw refused(`“${method.slice(0, 40)}”`);
      }
    },
    [app, grantsNow, afterChange, toast, emit, navigate, askFor, askable, ask, currentState],
  );

  // The bridge: messages from this frame only, answered to it only.
  useEffect(() => {
    if (!doc) return;
    const onMessage = (e: MessageEvent) => {
      const win = iframe.current?.contentWindow;
      // Its own frame (an opaque origin, as sandboxed), nothing else on the page or beyond.
      if (!win || e.source !== win || e.origin !== 'null') return;
      const m = e.data as Message | null;
      if (!m || typeof m !== 'object' || m[MARK] !== 1 || m.kind !== 'call') return;
      if (typeof m.method !== 'string' || typeof m.id !== 'number') return;
      const args = (m.args && typeof m.args === 'object' ? m.args : {}) as Record<string, unknown>;
      handle(m.method, args).then(
        (value) => m.id > 0 && post({ [MARK]: 1, kind: 'reply', id: m.id, ok: true, value }),
        (err) =>
          m.id > 0 &&
          post({ [MARK]: 1, kind: 'reply', id: m.id, ok: false, error: toBridgeError(err) }),
      );
    };
    window.addEventListener('message', onMessage);
    everyFrame.add(emit);
    watchChanges(qc);
    return () => {
      window.removeEventListener('message', onMessage);
      everyFrame.delete(emit);
    };
  }, [doc, handle, post, emit, qc]);

  // Its permissions changed (an answer in Settings, a reviewer's decision): it hears at once.
  useEffect(() => {
    if (started.current) emit('grants', grantsNow());
  }, [grantKey, reviewedKey, emit, grantsNow]);

  // Light or dark, as the site.
  useEffect(() => {
    const mo = new MutationObserver(() => emit('theme', document.documentElement.className));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, [emit]);

  // Leaving: the status bar and the named part go back to the site's.
  useEffect(
    () => () => {
      if (place !== 'app') return;
      restoreStatusBar();
      setAppView(app.id, null);
    },
    [place, app.id],
  );

  // While an app fills the screen it scrolls inside its frame: the page itself keeps no
  // scrollbar space of its own beside it.
  useEffect(() => {
    if (!fill) return;
    const html = document.documentElement.style;
    const before = html.scrollbarGutter;
    html.scrollbarGutter = 'auto';
    return () => {
      html.scrollbarGutter = before;
    };
  }, [fill]);

  // An app's own screen fills what is left of the screen, above the phone's navigation.
  const [fillHeight, setFillHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      if (fill) {
        const top = iframe.current?.getBoundingClientRect().top ?? 0;
        const nav = document.querySelector<HTMLElement>('[data-mobile-nav]');
        const below = nav && nav.offsetParent !== null ? nav.getBoundingClientRect().height : 0;
        setFillHeight(Math.max(240, Math.round(innerHeight - Math.max(0, top) - below)));
      }
      if (started.current) emit('insets', insetsOf(iframe.current));
    };
    measure();
    addEventListener('resize', measure);
    return () => removeEventListener('resize', measure);
  }, [fill, doc, emit]);

  if (failed)
    return (
      <p className="py-4 text-sm text-bad">
        {app.name} couldn’t start: {failed}
      </p>
    );
  if (!doc) return place === 'background' ? null : <Loading className={cn(fill && 'px-4')} />;
  return (
    <>
      <iframe
        key={generation}
        ref={iframe}
        title={app.name}
        // Scripts only: an opaque origin of its own (no `allow-same-origin`), no popups, no
        // navigating the site, no forms sent anywhere.
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={doc}
        onLoad={(e) => {
          // Loaded twice: it went to another page. It is stopped, and hears nothing more.
          const el = e.currentTarget as HTMLIFrameElement & { loadedOnce?: boolean };
          if (el.loadedOnce) {
            setDoc(null);
            setFailed('it tried to leave its frame, so it was stopped');
          }
          el.loadedOnce = true;
        }}
        className={cn(
          'block w-full border-0 bg-transparent',
          place === 'background' && 'hidden',
          className,
        )}
        style={{
          ...(fill && fillHeight ? { height: fillHeight } : null),
          ...(place === 'widget' ? { height: height ?? 0 } : null),
          ...style,
        }}
      />
      {backs.map((token) => (
        <BackEntry
          key={token}
          onBack={() => {
            setBacks((b) => b.filter((x) => x !== token));
            emit('back', token);
          }}
        />
      ))}
    </>
  );
}
