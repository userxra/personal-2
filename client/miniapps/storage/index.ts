import { HardDrive } from 'lucide-react';
import { lazy } from 'react';
import { defineMiniapp } from '@miniapp/sdk';

export default defineMiniapp<null>({
  id: 'storage',
  name: 'Storage',
  description: 'How much space your miniapps take: each app’s data and files, against its limits.',
  about: [
    'All miniapps together: their saved data and files, and the shared limit on files.',
    'Each app: its data and its files, each against the app’s own limit.',
    'Sizes and counts only: it never sees a file’s name or what an app saved.',
    'Only miniapps: your Documents and entries are shown in Documents.',
  ],
  version: '1.1.0',
  category: 'tools',
  author: 'Notebook',
  system: true,
  permissions: {
    'system.storage':
      'Reads how much space each miniapp takes (sizes and counts), to show it to you.',
    'system.apps': 'Reads which miniapps there are, to show their names and icons.',
  },
  icon: { glyph: HardDrive, background: '#2a7f96', gradient: ['#4fb6cc', '#22708a'] },
  App: lazy(() => import('./App')),
  initialData: null,
});
