import type { MiniappPermission } from '../../../../../shared/types';
import type { AppManifest } from '../registry';

/**
 * What Review shows about an app's code: read from its source files in this build (as text, only
 * when a reviewer opens it), never run. The checks are plain text searches: they catch honest
 * mistakes and make anything unusual easy to see, they don't prove an app is safe. Reading the
 * code is still the reviewer's job; this points at where to look.
 */
const sources = import.meta.glob<string>(
  '../../../../miniapps/*/**/*.{ts,tsx,js,jsx,css,json,svg}',
  {
    query: '?raw',
    import: 'default',
  },
);

export interface SourceFile {
  path: string;
  text: string;
  lines: number;
  bytes: number;
}

export interface Finding {
  file: string;
  line: number;
  text: string;
  what: string;
}

export interface Inspection {
  files: SourceFile[];
  totalLines: number;
  totalBytes: number;
  /** Packages it imports, besides its own files. */
  packages: string[];
  /** Toolkit functions and components it uses. */
  toolkit: string[];
  /** Imports reaching out of its folder (not allowed). */
  escapes: Finding[];
  /** Browser features miniapps must not use (they would get round the permissions). */
  forbidden: Finding[];
  /** Allowed, but worth reading closely (raw HTML, messages to other windows). */
  notable: Finding[];
  /** Permissions it uses without asking for them (those parts won't work). */
  unasked: { permission: MiniappPermission; because: string }[];
  /** Permissions it asks for but shows no use of. */
  unused: MiniappPermission[];
  /** SHA-256 of all its files: changes whenever any of its code does (null: not available). */
  fingerprint: string | null;
}

const FORBIDDEN: [RegExp, string][] = [
  [/\bfetch\s*\(/, 'Network request (fetch)'],
  [/\bXMLHttpRequest\b/, 'Network request (XMLHttpRequest)'],
  [/\bWebSocket\b/, 'Network connection (WebSocket)'],
  [/\bEventSource\b/, 'Network connection (EventSource)'],
  [/\bsendBeacon\b/, 'Network request (sendBeacon)'],
  [/\blocalStorage\b|\bsessionStorage\b/, 'The site’s browser storage'],
  [/\bindexedDB\b/, 'The site’s browser database'],
  [/document\.cookie/, 'Cookies'],
  [/\beval\s*\(|new\s+Function\s*\(/, 'Runs text as code'],
  [/\bimport\s*\(\s*['"`]https?:/, 'Loads code from the internet'],
  [/<script\b/i, 'A script tag'],
  [/\bwindow\.open\s*\(/, 'Opens other pages'],
  [/\bnavigator\.serviceWorker\b/, 'Service worker'],
  [/\b__vite|import\.meta\.glob/, 'Build-tool internals'],
];

const NOTABLE: [RegExp, string][] = [
  [/dangerouslySetInnerHTML/, 'Raw HTML (check it is built only from the app’s own constants)'],
  [/\bpostMessage\s*\(/, 'Messages to other windows'],
  [
    /\bdocument\.(querySelector|getElementById|body|head)\b/,
    'Reaches into the page outside the app',
  ],
];

/** Toolkit names that need a permission. */
const NEEDS: Record<string, MiniappPermission> = {
  useAppData: 'app.storage',
  useToast: 'app.notify',
  useStatusBarColor: 'app.fullScreen',
  useAccountProfile: 'account.profile',
  useMiniappList: 'system.apps',
  useMiniappUsage: 'system.usage.miniapps',
  useKernel: 'kernel.appData',
  useAppFiles: 'app.files',
  useStorageInfo: 'system.storage',
  useAppManager: 'kernel.apps',
  useDocuments: 'documents.read',
  usePermissionManager: 'kernel.permissions',
  useWallpaper: 'system.wallpaper',
  useInternet: 'app.internet',
};

/** Paths of an app's files, relative to its folder. */
function filesOf(appId: string) {
  const prefix = `../../../../miniapps/${appId}/`;
  return Object.keys(sources)
    .filter((k) => k.startsWith(prefix))
    .sort()
    .map((k) => ({ key: k, path: k.slice(prefix.length) }));
}

export const hasSources = (appId: string) => filesOf(appId).length > 0;

async function sha256(text: string): Promise<string | null> {
  // Only on https and localhost.
  if (!globalThis.crypto?.subtle) return null;
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Whether a relative import from `from` (a path in the app) leaves the app's folder. */
function escapes(from: string, spec: string): boolean {
  const parts = from.split('/').slice(0, -1);
  for (const seg of spec.split('/')) {
    if (seg === '..') {
      if (!parts.length) return true;
      parts.pop();
    } else if (seg !== '.') parts.push(seg);
  }
  return false;
}

const IMPORT = /(?:import|export)\s+(?:type\s+)?(?:([\s\S]*?)\s+from\s+)?['"]([^'"]+)['"]/g;

export async function inspect(def: AppManifest): Promise<Inspection> {
  const list = filesOf(def.id);
  const files: SourceFile[] = await Promise.all(
    list.map(async ({ key, path }) => {
      const text = await sources[key]!();
      return {
        path,
        text,
        lines: text.split('\n').length,
        bytes: new TextEncoder().encode(text).length,
      };
    }),
  );

  const packages = new Set<string>();
  const toolkit = new Set<string>();
  const out: Finding[] = [];
  const forbidden: Finding[] = [];
  const notable: Finding[] = [];

  for (const f of files) {
    for (const m of f.text.matchAll(IMPORT)) {
      const [, names = '', spec = ''] = m;
      const line = f.text.slice(0, m.index).split('\n').length;
      if (spec.startsWith('.')) {
        if (escapes(f.path, spec))
          out.push({ file: f.path, line, text: spec, what: 'Imports from outside its folder' });
        continue;
      }
      if (spec === '@miniapp/sdk') {
        const inner = names.match(/\{([\s\S]*)\}/)?.[1] ?? '';
        inner
          .split(',')
          .map((n) =>
            n
              .replace(/^\s*type\s+/, '')
              .split(/\s+as\s+/)[0]!
              .trim(),
          )
          .filter(Boolean)
          .forEach((n) => toolkit.add(n));
        continue;
      }
      packages.add(
        spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]!,
      );
    }
    f.text.split('\n').forEach((text, i) => {
      // Comments are skipped: they often name what the code avoids.
      const code = text.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '');
      for (const [re, what] of FORBIDDEN)
        if (re.test(code)) forbidden.push({ file: f.path, line: i + 1, text: text.trim(), what });
      for (const [re, what] of NOTABLE)
        if (re.test(code)) notable.push({ file: f.path, line: i + 1, text: text.trim(), what });
    });
  }

  const asked = new Set(Object.keys(def.permissions) as MiniappPermission[]);
  const uses = new Map<MiniappPermission, string>();
  for (const name of toolkit) if (NEEDS[name]) uses.set(NEEDS[name]!, `uses ${name}`);
  // Documents are read with what was picked, or with all files (either one will do).
  if (uses.has('documents.read') && !asked.has('documents.read') && asked.has('documents.all')) {
    uses.delete('documents.read');
    uses.set('documents.all', 'uses useDocuments');
  }
  if (def.widget) uses.set('app.widget', 'has a widget');
  if (def.badge) uses.set('app.badge', 'has a badge');
  if (def.liveIcon) uses.set('app.liveIcon', 'has a live icon');
  if (def.fullScreen) uses.set('app.fullScreen', 'fills the screen');
  // A badge or live icon is worked out from the app's data.
  if ((def.badge || def.liveIcon) && !uses.has('app.storage'))
    uses.set('app.storage', 'its badge or icon reads its data');

  const unasked = [...uses]
    .filter(([p]) => !asked.has(p))
    .map(([permission, because]) => ({ permission, because }));
  const unused = [...asked].filter((p) => !uses.has(p));

  const fingerprint = await sha256(files.map((f) => `${f.path}\0${f.text}`).join('\0'));
  return {
    files,
    totalLines: files.reduce((n, f) => n + f.lines, 0),
    totalBytes: files.reduce((n, f) => n + f.bytes, 0),
    packages: [...packages].sort(),
    toolkit: [...toolkit].sort(),
    escapes: out,
    forbidden,
    notable,
    unasked,
    unused,
    fingerprint,
  };
}
