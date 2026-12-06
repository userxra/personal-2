import type { MiniappPlaceLink, MiniappSummary } from '../sdk/context';
import type { AppManifest } from '../registry';
import { MINIAPPS } from '../registry';

/**
 * What an app's frame may ask the site to reach, checked here before anything is sent. The app's
 * id always comes from the frame the message came from, never from the message: a path naming
 * another app is refused. The server checks the app's permissions again on every request.
 */

const SEGMENT = /^[A-Za-z0-9_~-][A-Za-z0-9._~-]{0,199}$/;
const METHODS = new Set(['GET', 'POST', 'PUT', 'DELETE']);

export interface Route {
  path: string;
  query: URLSearchParams;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** A gateway route (permissions), not the app's own data or the permission catalog. */
  gateway: boolean;
}

/**
 * An API request a frame asked for, if the app may ask for it at all: its own saved data
 * (`/miniapps/apps/<id>/data`), its gateway (`/miniapps/apps/<id>/gateway/...`, each route
 * behind a permission), or the permission catalog (`/miniapps/permissions`, the same for every
 * app). In a reviewer's trial run only reads go through, as previews (`preview=1`).
 */
export function routeOf(
  appId: string,
  raw: { path?: unknown; query?: unknown; method?: unknown },
  trial: boolean,
): Route | null {
  const path = typeof raw.path === 'string' ? raw.path : '';
  const method = typeof raw.method === 'string' ? raw.method.toUpperCase() : 'GET';
  if (!METHODS.has(method) || path.length > 600) return null;
  const query = new URLSearchParams(typeof raw.query === 'string' ? raw.query.slice(0, 600) : '');
  const m = method as Route['method'];
  if (path === '/miniapps/permissions')
    return m === 'GET' ? { path, query, method: m, gateway: false } : null;
  const prefix = `/miniapps/apps/${appId}/`;
  if (!path.startsWith(prefix)) return null;
  const rest = path.slice(prefix.length).split('/');
  if (!rest.every((s) => SEGMENT.test(s))) return null;
  if (rest.length === 1 && rest[0] === 'data') {
    if (trial && m !== 'GET') return null;
    return { path, query, method: m, gateway: false };
  }
  if (rest[0] !== 'gateway' || rest.length < 2) return null;
  if (trial) {
    if (m !== 'GET') return null;
    query.set('preview', '1');
  }
  return { path, query, method: m, gateway: true };
}

/** A file's bytes a frame may read (a picture, a download): a gateway read of a file. */
export function fileRouteOf(appId: string, raw: unknown, trial: boolean): Route | null {
  if (typeof raw !== 'string') return null;
  const [path = '', query = ''] = raw.split('?');
  const r = routeOf(appId, { path, query, method: 'GET' }, trial);
  if (!r?.gateway || !/\/(file|thumb)$|\/legacy\/[^/]+$/.test(r.path)) return null;
  return r;
}

const ID = /^[a-z][a-z0-9-]{1,39}$/;

/** Where each place link goes (see MiniappPlaceLink); anything else goes nowhere. */
export function pathOf(to: MiniappPlaceLink | string): string | null {
  if (to === 'home') return '/miniapps';
  if (to === 'store' || to === 'wallpaper' || to === 'review') return `/miniapps/${to}`;
  if (typeof to !== 'string') return null;
  const [kind, id = '', more] = to.split(':');
  if (more !== undefined || !ID.test(id)) return null;
  if (kind === 'app') return `/miniapps/${id}`;
  if (kind === 'store') return `/miniapps/store?open=app:${id}`;
  if (kind === 'info') return `/miniapps/settings?open=app:${id}`;
  if (kind === 'review') return `/miniapps/review/${id}`;
  return null;
}

/** What the site may open an app for: `kind:id`, or `kind:id:p1+p2` (Settings' requests). */
export const OPENED = /^[a-z]{1,20}:[a-z0-9-]{1,40}(:[a-zA-Z.+]{1,300})?$/;

/** What an app may know of another app in this build (`lookup`): its manifest, as data. */
export function summaryOf(d: AppManifest): MiniappSummary {
  return {
    name: d.name,
    icon: {
      image: d.icon.image,
      background: d.icon.background,
      gradient: d.icon.gradient,
      fill: d.icon.fill,
    },
    description: d.description,
    features: d.about ?? [],
    version: d.version,
    category: d.category,
    author: d.author,
    system: !!d.system,
    permissions: d.permissions,
    required: d.required ?? [],
    askWhenUsed: d.askWhenUsed ?? [],
    hosts: d.hosts ?? [],
    dataUse: d.dataUse,
    hasWidget: d.widget,
  };
}

export const SUMMARIES: Record<string, MiniappSummary> = Object.fromEntries(
  MINIAPPS.map((m) => [m.id, summaryOf(m)]),
);
