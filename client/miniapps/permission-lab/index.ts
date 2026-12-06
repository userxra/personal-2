import { FlaskConical } from 'lucide-react';
import { lazy } from 'react';
import { defineMiniapp } from '@miniapp/sdk';

export default defineMiniapp<{ tries: number }>({
  id: 'permission-lab',
  name: 'Permission Lab',
  description:
    'A test bench for the permission system: it asks for every permission, so you can see how each request looks and what each one allows.',
  about: [
    'Every permission in one list, with whether it is allowed now.',
    'Ask: Settings opens on that one permission, as when a feature needs it.',
    'Try: uses it the way an app would, and shows what came back. Nothing is changed or deleted.',
    'The most dangerous ones too: kernel access and reading all your files.',
  ],
  version: '1.0.0',
  category: 'tools',
  author: 'Notebook',
  permissions: {
    'app.storage': 'Counts how many times you tried something, to show that saving works.',
    'app.notify': 'Tells you what a try found.',
    'account.profile': 'Shows your name, to show what an app needs at first launch.',
    'app.files': 'Lists the files it keeps (it keeps none unless you add one elsewhere).',
    'documents.read': 'Lists the files you pick for it, to show the picker.',
    'documents.all': 'Lists the top of your Documents, to show special access and its warning.',
    'system.apps': 'Counts your miniapps.',
    'system.usage.miniapps': 'Adds up your time in miniapps today.',
    'system.storage': 'Shows how much space miniapps take.',
    'system.wallpaper': 'Shows which wallpaper is set. It never changes it.',
    'kernel.apps': 'Shows that it could add and remove other apps. It never does so.',
    'kernel.appData': 'Reads the size of another app’s saved data. It never changes it.',
    'kernel.permissions': 'Shows that it could change other apps’ permissions. It never does so.',
  },
  required: ['account.profile'],
  askWhenUsed: [
    'app.files',
    'documents.read',
    'documents.all',
    'system.wallpaper',
    'kernel.apps',
    'kernel.appData',
    'kernel.permissions',
  ],
  icon: { glyph: FlaskConical, background: '#7a4fc4', gradient: ['#a57be8', '#6a40b4'] },
  App: lazy(() => import('./App')),
  initialData: { tries: 0 },
});
