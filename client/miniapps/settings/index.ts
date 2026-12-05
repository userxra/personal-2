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
  ],
  version: '1.2.0',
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
      'Adds apps to your screen and removes them, deletes an app’s data and files, and turns an app’s permissions on or off, when you ask it to. It never does so on its own.',
  },
  icon: { glyph: Settings, background: '#5b6372', gradient: ['#9aa3b2', '#555d6c'] },
  App: lazy(() => import('./App')),
  initialData: null,
});
