import { lazy } from 'react';
import { defineMiniapp } from '@miniapp/sdk';
import { StoreGlyph } from './glyph';

export default defineMiniapp<null>({
  id: 'store',
  name: 'Store',
  description: 'Every miniapp approved in Review: get one, open it, or remove it.',
  about: [
    'Apps approved in Review, and the system apps that come with the site.',
    'Each app’s page: what it does, what it may do, its widget and its data.',
    'Getting an app puts it on your screen; it asks for what it needs when you open it.',
    'Permissions are turned on and off in Settings, from an app’s page here.',
  ],
  version: '1.0.0',
  category: 'tools',
  author: 'Notebook',
  system: true,
  permissions: {
    'system.apps':
      'Lists the apps approved in Review, which are on your screen, and what each may do.',
    'kernel.apps':
      'Puts an app on your screen or takes it off, shows its widget on Home, and deletes its data, when you ask it to. It never does so on its own.',
    'app.notify': 'Tells you when an app is added or removed.',
  },
  icon: { glyph: StoreGlyph, background: '#2f62e8', gradient: ['#5ea0ff', '#2a55e0'] },
  App: lazy(() => import('./App')),
  initialData: null,
});
