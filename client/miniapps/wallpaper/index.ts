import { lazy } from 'react';
import { defineMiniapp } from '@miniapp/sdk';
import { WallpaperGlyph } from './glyph';

export default defineMiniapp<null>({
  id: 'wallpaper',
  name: 'Wallpaper',
  description: 'The miniapps screen’s background: a built-in colour, or a picture of your own.',
  about: [
    'Built-in backgrounds that follow the site’s colours, and a few quiet solids.',
    'Up to 15 pictures of your own, resized and stripped of location and other details.',
    'The pictures are kept in Documents › Miniapps › wallpaper, managed from here only.',
  ],
  version: '1.0.0',
  category: 'tools',
  author: 'Notebook',
  system: true,
  permissions: {
    'system.wallpaper':
      'Sets the miniapps screen’s background, and keeps the pictures you add for it.',
    'app.notify': 'Tells you when a picture is added or deleted.',
  },
  icon: { glyph: WallpaperGlyph, background: '#ffffff', gradient: ['#ffffff', '#eef1f5'] },
  App: lazy(() => import('./App')),
  initialData: null,
});
