import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { miniappFrames } from './build/miniappFrames';

/** Identifies this deploy: Netlify's commit, else the local git commit, else the build time. */
function buildId(): string {
  if (process.env.COMMIT_REF) return process.env.COMMIT_REF;
  try {
    return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return String(Date.now());
  }
}

export default defineConfig({
  resolve: {
    // The one thing miniapps (client/miniapps/) may import from the site: their toolkit; and
    // kernel apps (client/kernel/) theirs, the framework's.
    alias: {
      '@miniapp/sdk': fileURLToPath(
        new URL('./src/features/miniapp-host/sdk/index.ts', import.meta.url),
      ),
      '@miniapp/kernel': fileURLToPath(
        new URL('./src/features/miniapp-host/framework/index.ts', import.meta.url),
      ),
    },
  },
  define: {
    __BUILD_ID__: JSON.stringify(buildId()),
  },
  plugins: [
    react(),
    // Miniapps' code, built to run only inside their sandboxed frames.
    miniappFrames(),
    VitePWA({
      strategies: 'generateSW',
      // A new version waits until the app decides it is safe to switch (lib/appUpdate.ts).
      registerType: 'prompt',
      injectRegister: false,
      // public/manifest.webmanifest is linked from index.html.
      manifest: false,
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Only the Latin font files; other scripts load from the network if ever needed.
        globIgnores: ['**/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-*.woff2'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        clientsClaim: false,
        skipWaiting: false,
      },
    }),
  ],
  server: {
    // The shared list of kernel apps (shared/kernelApps.json) is read by both apps.
    fs: { allow: ['.', '../shared'] },
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:4000', changeOrigin: true },
    },
  },
});
