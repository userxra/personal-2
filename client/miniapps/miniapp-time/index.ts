import { lazy } from 'react';
import { defineMiniapp } from '@miniapp/sdk';
import { TimeGlyph } from './Icon';
import { INITIAL, type TimeData } from './logic';

export default defineMiniapp<TimeData>({
  id: 'miniapp-time',
  name: 'My Miniapps Time',
  description: 'How much time you spend in your miniapps: which apps, which parts, and when.',
  about: [
    'Time per app for today, the last 7 or 30 days, or all time, largest first.',
    'Open an app to see its parts: its screens, its Store page, Review.',
    'Time around the apps too: the miniapps screen, the Store and the wallpaper.',
    'The last 14 days as bars, or as a table.',
    'Only active time counts: a screen left open in the background does not.',
  ],
  version: '1.1.0',
  category: 'insights',
  author: 'Notebook',
  permissions: {
    'system.usage.miniapps':
      'Reads the time recorded in the miniapps area, by app and part, to show it to you.',
    'system.apps': 'Reads which miniapps there are, to show their names and icons.',
    'app.storage': 'Remembers the period you last looked at.',
    'app.widget': 'A Home card with today’s time in miniapps.',
  },
  // Without the time recorded there is nothing to show.
  required: ['system.usage.miniapps'],
  dataUse: 'Only the period you last picked (today, 7 days, 30 days or all time).',
  icon: { glyph: TimeGlyph, background: '#d9631e', gradient: ['#ffa24d', '#d2531a'] },
  App: lazy(() => import('./App')),
  Widget: lazy(() => import('./Widget')),
  initialData: INITIAL,
});
