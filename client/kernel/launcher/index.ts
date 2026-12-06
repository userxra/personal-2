import { lazy } from 'react';
import { defineKernelApp } from '@miniapp/kernel';

/**
 * The launcher: the miniapps screen (icons, folders, widgets, wallpaper, arranging) and the
 * widgets on the site's Home page, as a phone's launcher is its home screen and widget host.
 */
export default defineKernelApp({
  id: 'launcher',
  name: 'Launcher',
  description: 'The miniapps screen, and miniapps’ widgets on Home.',
  version: '1.0.0',
  roles: {
    home: lazy(() => import('./HomeScreen')),
    homeWidgets: lazy(() => import('./HomeWidgets')),
  },
});
