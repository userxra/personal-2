import { Settings } from 'lucide-react';
import { lazy } from 'react';
import { defineMiniapp } from '@miniapp/sdk';

export default defineMiniapp<null>({
  id: 'settings',
  name: 'Settings',
  description: 'Your miniapps in one place: apps, what each may do, storage, wallpaper.',
  about: [
    'Every miniapp: its version, what it was granted, the space it takes.',
    'Add apps to your screen or remove them, and delete an app’s data and files.',
    'Which apps hold which permission.',
    'Storage at a glance, and the way to Wallpaper and the Store.',
    'Hold an app on the miniapps screen and choose Miniapp info to come straight to its page.',
    'When an app asks for a permission, Settings opens on just that, for you to turn it on or not.',
    'Choose which folders and files an app may read; reading all files warns you first.',
  ],
  version: '1.3.0',
  category: 'tools',
  author: 'Notebook',
  system: true,
  permissions: {
    'account.profile': 'Shows your name at the top, as a phone’s settings do.',
    'system.apps': 'Lists your miniapps, their versions and what each was granted.',
    'system.storage': 'Shows how much space each miniapp takes, against its limits.',
    'system.usage.miniapps': 'Shows how long you used each app, on its page.',
    'kernel.appData':
      'Shows an app’s saved data on its page when you open “Show data”. It only reads it.',
    'kernel.apps':
      'Adds apps to your screen and removes them, and deletes an app’s data and files, when you ask it to. It never does so on its own.',
    'kernel.permissions':
      'Asks you when an app wants a permission, and turns an app’s permissions on or off and sets which files it may read, as you choose. It never does so on its own.',
    'documents.all':
      'Shows your Documents folders and files when you choose which ones an app may read. It never opens a file.',
    'app.notify': 'Tells you when a change is saved.',
  },
  icon: { glyph: Settings, background: '#5b6372', gradient: ['#9aa3b2', '#555d6c'] },
  App: lazy(() => import('./App')),
  initialData: null,
});
