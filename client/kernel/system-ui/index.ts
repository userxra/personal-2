import { lazy } from 'react';
import { defineKernelApp } from '@miniapp/kernel';

/**
 * System UI: the window a miniapp runs in (its title bar, or the whole screen with
 * `app.fullScreen`), and what shows instead when it can't run (not on the screen, waiting for
 * review, taken out of the Store), as a phone's system UI draws around apps.
 */
export default defineKernelApp({
  id: 'system-ui',
  name: 'System UI',
  description: 'The window around a running miniapp.',
  version: '1.0.0',
  roles: {
    appWindow: lazy(() => import('./AppWindow')),
  },
});
