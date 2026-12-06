import js from '@eslint/js';
import globals from 'globals';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

/** What an app (miniapp or kernel app) may never touch directly: the network, storage, eval. */
function sandboxed(use) {
  const message = `${use} and never this directly.`;
  return {
    'no-restricted-globals': [
      'error',
      ...[
        'fetch',
        'XMLHttpRequest',
        'WebSocket',
        'EventSource',
        'localStorage',
        'sessionStorage',
        'indexedDB',
        'caches',
        'eval',
        'importScripts',
      ].map((name) => ({ name, message })),
    ],
    'no-restricted-properties': [
      'error',
      ...[
        ['document', 'cookie'],
        ['navigator', 'sendBeacon'],
        ['navigator', 'serviceWorker'],
        ['window', 'open'],
        ['window', 'fetch'],
        ['window', 'localStorage'],
        ['window', 'sessionStorage'],
        ['window', 'indexedDB'],
        ['globalThis', 'fetch'],
        ['self', 'fetch'],
      ].map(([object, property]) => ({ object, property, message })),
    ],
    'no-new-func': 'error',
    'no-implied-eval': 'error',
  };
}

export default tseslint.config(
  { ignores: ['dist', 'node_modules'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
    },
  },
  // Miniapps stay apart from the site: each app may import only its own files, React, icons
  // and the miniapp toolkit (see miniapps/README.md).
  {
    files: ['miniapps/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!(react(/.*)?|lucide-react|@miniapp/sdk|\\./[^.].*)$)',
              message:
                'A miniapp may import only react, lucide-react, @miniapp/sdk and its own files.',
            },
          ],
        },
      ],
      ...sandboxed('Miniapps use the toolkit (@miniapp/sdk)'),
    },
  },
  // Kernel apps (client/kernel/, docs/miniapps/KERNEL.md) are part of the framework and run in
  // the site's page: they import the framework's toolkit (@miniapp/kernel) and react-dom, and
  // nothing else of the site. They reach data through it too, never directly. (The miniapp
  // toolkit, @miniapp/sdk, runs only inside miniapps' frames.)
  {
    files: ['kernel/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(?!(react(/.*)?|react-dom|lucide-react|@miniapp/kernel|\\./[^.].*)$)',
              message:
                'A kernel app may import only react, react-dom, lucide-react, @miniapp/kernel and its own files.',
            },
          ],
        },
      ],
      ...sandboxed('Kernel apps use the framework toolkit (@miniapp/kernel)'),
    },
  },
  // …and the site never imports a miniapp's code (the registry finds them by itself).
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/miniapps', '**/miniapps/**', '**/kernel', '**/kernel/**'],
              message:
                'The site does not import miniapps or kernel apps; the registries discover them.',
            },
          ],
        },
      ],
    },
  },
  // The miniapp toolkit runs only inside apps' sandboxed frames (docs/miniapps/PLATFORM.md): it
  // reaches the site through its bridge (sdk/frame/), never the site's network, storage, toasts
  // or router, nor the host's own modules.
  {
    files: ['src/features/miniapp-host/sdk/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/miniapps', '**/miniapps/**', '**/kernel', '**/kernel/**'],
              message:
                'The site does not import miniapps or kernel apps; the registries discover them.',
            },
            {
              regex:
                '(/lib/(apiFetch|storage|backClose)|/context/ToastContext|^react-router(-dom)?$|^@tanstack/query-|^\\.\\./(frame|framework|registry|access|api|Runtime|SettingsLayer|place)(/|$))',
              message:
                'The toolkit runs in a frame: use its bridge (sdk/frame/), not the site’s plumbing.',
            },
          ],
        },
      ],
      ...sandboxed('The toolkit goes through its bridge (sdk/frame/)'),
    },
  },
);
