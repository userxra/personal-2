import { isKernelAppId } from './framework/types';
import type { MiniappIconImage, MiniappManifest, MiniappPermission } from './sdk/types';

/**
 * Every miniapp in client/miniapps/, as the site knows it: each folder's `manifest.json` and
 * `icon.svg`, read as data at build time. The site never runs an app's code: that runs only
 * inside the app's own sandboxed frame (`frame/FrameHost.tsx`). Adding or deleting a folder
 * adds or removes the app.
 */
export type AppManifest = Omit<MiniappManifest, 'icon'> & {
  icon: MiniappIconImage & { color: string };
};

const manifests = import.meta.glob<MiniappManifest>('../../../miniapps/*/manifest.json', {
  eager: true,
  import: 'default',
});
const icons = import.meta.glob<string>('../../../miniapps/*/icon.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
});

/** A colour an icon may use: `#rgb` to `#rrggbbaa` only (also all a live icon may send). */
export const isIconColor = (c: unknown): c is string =>
  typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c);

/**
 * An SVG picture as an `<img>` address: `currentColor` becomes `color` and `var(--icon-bg)` the
 * icon's colour (an image can't read the page's styles). Shown as an image, an SVG runs no
 * script and loads nothing.
 */
export function svgImage(svg: string, color: string, background: string): string {
  let s = svg
    .trim()
    .replace(/currentColor/g, color)
    .replace(/var\(\s*--icon-bg\s*\)/g, background);
  if (!/^<svg\b[^>]*\sxmlns=/.test(s))
    s = s.replace(/^<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"');
  return `data:image/svg+xml,${encodeURIComponent(s)}`;
}

const ID = /^[a-z][a-z0-9-]{1,39}$/;

/** A host an app may list for `app.internet` (as `isInternetHost` on the server). */
export const isInternetHost = (h: unknown): h is string =>
  typeof h === 'string' &&
  h.length <= 253 &&
  /^(?=.*[a-z])([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(h) &&
  !/(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/.test(h);

function check(m: MiniappManifest, folder: string): void {
  const fail = (why: string) => {
    throw new Error(`miniapps/${folder}/manifest.json: ${why}`);
  };
  if (!m || m.id !== folder) fail(`"id" must be "${folder}"`);
  // `review` is the site's own (Review stays outside the apps it judges); kernel apps' ids are
  // theirs (client/kernel/).
  if (!ID.test(m.id) || m.id === 'review' || isKernelAppId(m.id)) fail('the id is not allowed');
  if (!/^\d+\.\d+\.\d+$/.test(m.version)) fail('"version" must look like 1.0.0');
  for (const k of ['name', 'description', 'author', 'category'] as const)
    if (typeof m[k] !== 'string' || !m[k]) fail(`"${k}" is missing`);
  for (const k of ['widget', 'badge', 'liveIcon'] as const)
    if (typeof m[k] !== 'boolean') fail(`"${k}" must be true or false`);
  if (!m.permissions || typeof m.permissions !== 'object') fail('"permissions" is missing');
  if (!('initialData' in m)) fail('"initialData" is missing (null for none)');
  const asked = Object.keys(m.permissions);
  // Kernel permissions are system apps' only: a miniapp can't even ask for one.
  const kernel = asked.filter((p) => p.startsWith('kernel.'));
  if (kernel.length && !m.system)
    fail(`only system apps may ask for kernel permissions (${kernel.join(', ')})`);
  const listed: MiniappPermission[] = [...(m.required ?? []), ...(m.askWhenUsed ?? [])];
  if (!listed.every((p) => asked.includes(p)))
    fail('"required" and "askWhenUsed" must be in "permissions"');
  if (m.required?.some((p) => m.askWhenUsed?.includes(p)))
    fail('a permission is required or askWhenUsed, not both');
  // Web addresses: listed exactly when it asks to use the internet, public host names only.
  if ('app.internet' in m.permissions) {
    if (!Array.isArray(m.hosts) || !m.hosts.length || m.hosts.length > 10)
      fail('"hosts" must list 1 to 10 host names for "app.internet"');
    if (!m.hosts?.every(isInternetHost))
      fail('"hosts" must be lower-case public host names (api.example.com), no ports');
  } else if (m.hosts !== undefined) fail('"hosts" is only for "app.internet"');
  const i = m.icon;
  if (!i || !isIconColor(i.background)) fail('"icon.background" must be a #hex colour');
  if (i.color !== undefined && !isIconColor(i.color)) fail('"icon.color" must be a #hex colour');
  if (i.gradient && !(i.gradient.length === 2 && i.gradient.every(isIconColor)))
    fail('"icon.gradient" must be two #hex colours');
}

export const MINIAPPS: AppManifest[] = Object.entries(manifests)
  .map(([path, m]): AppManifest => {
    const folder = path.split('/').at(-2) ?? '';
    check(m, folder);
    const svg = icons[path.replace(/manifest\.json$/, 'icon.svg')];
    if (!svg || !/^\s*<svg\b/.test(svg)) throw new Error(`miniapps/${folder}/icon.svg is missing`);
    const color = m.icon.color ?? '#ffffff';
    return {
      ...m,
      icon: {
        image: svgImage(svg, color, m.icon.background),
        background: m.icon.background,
        gradient: m.icon.gradient,
        fill: m.icon.fill,
        color,
      },
    };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

export const miniappById = (id: string): AppManifest | undefined =>
  MINIAPPS.find((m) => m.id === id);
