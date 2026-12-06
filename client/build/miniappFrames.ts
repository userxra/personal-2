import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Plugin as EsbuildPlugin } from 'esbuild';
import type { Plugin } from 'vite';

/**
 * Builds what runs inside miniapps' sandboxed frames (docs/miniapps/PLATFORM.md, "Isolation"):
 * - `runtime.js`: React and the toolkit (`@miniapp/sdk`), shared by every app's frame;
 * - `<app id>.js`: each app's own code (client/miniapps/<id>/index.ts), with React and the
 *   toolkit taken from the runtime.
 * Both are plain scripts the site puts inside each frame's own document; the site's page never
 * runs them. In a build they are files under `miniapp-frames/` with a hash in their name; in
 * development they are built when asked for. The site finds them in `virtual:miniapp-frames`.
 */

const CLIENT = fileURLToPath(new URL('..', import.meta.url));
const APPS = path.join(CLIENT, 'miniapps');
const SDK = path.join(CLIENT, 'src/features/miniapp-host/sdk/index.ts');
const ENTRY = path.join(CLIENT, 'src/features/miniapp-host/sdk/frame/entry.ts');
const SITE_BACK = path.join(CLIENT, 'src/lib/backClose.ts');
const FRAME_BACK = path.join(CLIENT, 'src/features/miniapp-host/sdk/frame/back.ts');
const VIRTUAL = 'virtual:miniapp-frames';
const DIR = 'miniapp-frames';

/** What an app's bundle takes from the runtime instead of bundling it again. */
const SHARED: Record<string, string> = {
  react: 'react',
  'react/jsx-runtime': 'jsxRuntime',
  'react-dom': 'reactDom',
  'react-dom/client': 'reactDomClient',
  '@miniapp/sdk': 'sdk',
};

function framePlugin(forApp: boolean): EsbuildPlugin {
  return {
    name: 'miniapp-frame',
    setup(b) {
      if (forApp) {
        b.onResolve(
          { filter: /^(react|react\/jsx-runtime|react-dom|react-dom\/client|@miniapp\/sdk)$/ },
          (a) => ({
            path: a.path,
            namespace: 'miniapp-shared',
          }),
        );
        b.onLoad({ filter: /.*/, namespace: 'miniapp-shared' }, (a) => ({
          contents: `module.exports = globalThis.__miniapp.${SHARED[a.path]};`,
          loader: 'js',
        }));
      } else {
        b.onResolve({ filter: /^@miniapp\/sdk$/ }, () => ({ path: SDK }));
      }
      // Inside a frame, Back goes through the site (the frame's own history is not the page's).
      b.onResolve({ filter: /\/lib\/backClose$/ }, (a) =>
        path.resolve(a.resolveDir, `${a.path}.ts`) === SITE_BACK ? { path: FRAME_BACK } : undefined,
      );
    },
  };
}

async function bundle(name: string, dev: boolean): Promise<string> {
  const forApp = name !== 'runtime';
  const appDir = path.join(APPS, name);
  const result = await build({
    ...(forApp
      ? {
          stdin: {
            contents: "import code from './index.ts';\nglobalThis.__miniapp.start(code);\n",
            resolveDir: appDir,
            sourcefile: `${name}/frame.ts`,
            loader: 'ts',
          },
        }
      : { entryPoints: [ENTRY] }),
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2020',
    jsx: 'automatic',
    minify: !dev,
    legalComments: 'none',
    charset: 'utf8',
    logLevel: 'silent',
    define: {
      'process.env.NODE_ENV': JSON.stringify(dev ? 'development' : 'production'),
      'import.meta.env': JSON.stringify({
        DEV: dev,
        PROD: !dev,
        MODE: dev ? 'development' : 'production',
      }),
    },
    plugins: [framePlugin(forApp)],
  });
  return result.outputFiles[0]!.text;
}

/** The apps with code: folders with both a manifest and an index.ts. */
function appIds(): string[] {
  return readdirSync(APPS, { withFileTypes: true })
    .filter(
      (d) =>
        d.isDirectory() &&
        existsSync(path.join(APPS, d.name, 'index.ts')) &&
        existsSync(path.join(APPS, d.name, 'manifest.json')),
    )
    .map((d) => d.name)
    .sort();
}

export function miniappFrames(): Plugin {
  let dev = true;
  /** Built files (a build): name -> { fileName, code }. */
  const built = new Map<string, { fileName: string; code: string }>();
  /** Development: name -> its bundle, built when first asked for, again after a change. */
  const cache = new Map<string, Promise<string>>();

  return {
    name: 'miniapp-frames',
    configResolved(config) {
      dev = config.command === 'serve';
    },
    async buildStart() {
      if (dev) return;
      built.clear();
      for (const name of ['runtime', ...appIds()]) {
        const code = await bundle(name, false);
        const hash = createHash('sha256').update(code).digest('hex').slice(0, 10);
        built.set(name, { fileName: `${DIR}/${name}-${hash}.js`, code });
      }
    },
    resolveId(id) {
      return id === VIRTUAL ? `\0${VIRTUAL}` : undefined;
    },
    load(id) {
      if (id !== `\0${VIRTUAL}`) return;
      const url = (name: string) => (dev ? `/${DIR}/${name}.js` : `/${built.get(name)!.fileName}`);
      const apps = Object.fromEntries(appIds().map((a) => [a, url(a)]));
      return `export default ${JSON.stringify({ runtime: url('runtime'), apps })};`;
    },
    generateBundle() {
      for (const { fileName, code } of built.values())
        this.emitFile({ type: 'asset', fileName, source: code });
    },
    configureServer(server) {
      // A change to an app or the toolkit: rebuilt when next asked for, and open frames reload.
      server.watcher.on('all', (_event, file) => {
        if (!/\.(tsx?|json|svg|css)$/.test(file)) return;
        if (!file.startsWith(path.join(CLIENT, 'src')) && !file.startsWith(APPS)) return;
        if (!cache.size) return;
        cache.clear();
        server.ws.send({ type: 'custom', event: 'miniapp-frames:update' });
      });
      server.middlewares.use(`/${DIR}/`, (req, res) => {
        const name = (req.url ?? '').split('?')[0]!.replace(/^\//, '').replace(/\.js$/, '');
        if (name !== 'runtime' && !appIds().includes(name)) {
          res.statusCode = 404;
          res.end();
          return;
        }
        let p = cache.get(name);
        if (!p) {
          p = bundle(name, true);
          cache.set(name, p);
          p.catch(() => cache.delete(name));
        }
        p.then(
          (code) => {
            res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.end(code);
          },
          (err: Error) => {
            server.config.logger.error(`[miniapp-frames] ${name}: ${err.message}`);
            res.statusCode = 500;
            res.end(err.message);
          },
        );
      });
    },
  };
}
