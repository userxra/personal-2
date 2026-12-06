import frames from 'virtual:miniapp-frames';

/**
 * The document inside an app's frame (its `srcdoc`): the site's styles and fonts, then the frame
 * runtime and the app's own code, all inline. The frame is sandboxed without
 * `allow-same-origin`, so it has an opaque origin of its own: no cookies, no storage, no access
 * to the site's page. Its Content-Security-Policy takes the network away too: scripts and styles
 * only from this document, pictures and fonts only from `data:` and `blob:` addresses. All the
 * frame reaches, it reaches through the bridge (`FrameHost.tsx`).
 */
export const FRAME_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'media-src data: blob:',
  'font-src data:',
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

/** The frame's scripts, read once from the site's own files. */
const scripts = new Map<string, Promise<string>>();
function script(url: string): Promise<string> {
  let p = scripts.get(url);
  if (!p) {
    p = fetch(url, { cache: import.meta.env.DEV ? 'no-store' : 'default' }).then((r) => {
      if (!r.ok) throw new Error(`Couldn’t load ${url} (${r.status})`);
      return r.text();
    });
    p.catch(() => scripts.delete(url));
    scripts.set(url, p);
  }
  return p;
}

/** In development an app's code changing reloads its frames (client/build/miniappFrames.ts). */
const reloads = new Set<() => void>();
export const onFramesChanged = (fn: () => void) => {
  reloads.add(fn);
  return () => void reloads.delete(fn);
};
if (import.meta.hot)
  import.meta.hot.on('miniapp-frames:update', () => {
    scripts.clear();
    docs.clear();
    built.clear();
    reloads.forEach((fn) => fn());
  });

const asDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

/**
 * A font face with its file inlined (the frame can't load it). Only Latin faces, like the
 * site's own offline copy; other scripts fall back to system fonts inside apps.
 */
async function inlineFont(rule: CSSFontFaceRule, base: string): Promise<string | null> {
  const range = rule.style.getPropertyValue('unicode-range');
  if (range && !/U\+0+-0*FF\b/i.test(range)) return null;
  const src = rule.style.getPropertyValue('src');
  const url = src.match(/url\(\s*["']?([^"')]+\.woff2[^"')]*)["']?\s*\)/)?.[1];
  if (!url) return null;
  try {
    const res = await fetch(new URL(url, base));
    if (!res.ok) return null;
    const data = await asDataUrl(new Blob([await res.arrayBuffer()], { type: 'font/woff2' }));
    return rule.cssText.replace(/src\s*:[^;]+;/, `src: url("${data}") format("woff2");`);
  } catch {
    return null;
  }
}

/** The phone's safe areas, which a frame doesn't get: the site tells it how much it touches. */
const safeAreas = (css: string) =>
  css.replace(
    /env\(\s*safe-area-inset-(top|right|bottom|left)\s*(?:,[^)]*)?\)/g,
    'var(--safe-$1, 0px)',
  );

let css: Promise<string> | null = null;
/** The site's styles as text (read once; in development, again after a change). */
function siteCss(): Promise<string> {
  css ??= (async () => {
    const out: string[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue; // another origin's sheet
      }
      const base = sheet.href ?? location.href;
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSFontFaceRule) {
          const face = await inlineFont(rule, base);
          if (face) out.push(face);
        } else out.push(rule.cssText);
      }
    }
    return safeAreas(out.join('\n')).replace(/<\/style/gi, '<\\/style');
  })();
  return css;
}
if (import.meta.hot) import.meta.hot.on('vite:afterUpdate', () => (css = null));

/** Script text safe inside a `<script>` element. */
const inline = (js: string) => js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

/** Whether this build has code for the app (a frame can be made for it). */
export const hasFrameCode = (appId: string) => !!frames.apps[appId];

/** Documents already put together (one per app: they never change within a build). */
const docs = new Map<string, Promise<string>>();
const built = new Map<string, string>();

/** The app's document if it is ready now (a frame then starts without waiting a moment). */
export const readyDocument = (appId: string) => built.get(appId) ?? null;

/**
 * The whole document for an app's frame, put together once. Calling it early (an icon pressed)
 * gets it ready before the frame needs it.
 */
export function frameDocument(appId: string): Promise<string> {
  let p = docs.get(appId);
  if (!p) {
    p = buildDocument(appId).then((d) => {
      built.set(appId, d);
      return d;
    });
    p.catch(() => docs.delete(appId));
    docs.set(appId, p);
  }
  return p;
}

async function buildDocument(appId: string): Promise<string> {
  const url = frames.apps[appId];
  if (!url) throw new Error(`No code for "${appId}" in this build`);
  const [style, runtime, code] = await Promise.all([
    siteCss(),
    script(frames.runtime),
    script(url),
  ]);
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<style>${style}</style>`,
    '</head><body><div id="root"></div>',
    `<script>${inline(runtime)}</script>`,
    `<script>${inline(code)}</script>`,
    '</body></html>',
  ].join('');
}
