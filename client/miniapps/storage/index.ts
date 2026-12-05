import { HardDrive } from 'lucide-react';
import { lazy } from 'react';
import { defineMiniapp } from '@miniapp/sdk';

export default defineMiniapp<null>({
  id: 'storage',
  name: 'Storage',
  description: 'How much space your Documents take, and what takes it: files, entries, miniapps.',
  about: [
    'Everything in Documents, split into your own files, entry attachments and miniapps.',
    'Entry attachments by Journal, Writing and Ideas.',
    'Each miniapp’s saved data and files, against its limits.',
    'Sizes and counts only: it never sees a file’s name or contents.',
  ],
  version: '1.0.0',
  category: 'tools',
  author: 'Notebook',
  system: true,
  permissions: {
    'system.storage':
      'Reads how much space is used and where (sizes and counts), to show it to you.',
    'system.apps': 'Reads which miniapps there are, to show their names and icons.',
  },
  icon: { glyph: HardDrive, background: '#2a7f96', gradient: ['#4fb6cc', '#22708a'] },
  App: lazy(() => import('./App')),
  initialData: null,
});
