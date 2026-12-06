import { lazy } from 'react';
import { defineMiniapp } from '@miniapp/sdk';
import { LOOKS } from './art';
import { dueNow, formStreak, merge, moodOf, stageOf, stats, type BrushData } from './logic';
import { molarGlyph } from './Molar';

// What the app is, asks for and looks like: manifest.json and icon.svg (Molar, happy). This is
// its code.
export default defineMiniapp<BrushData>({
  liveIcon: (data, now) => {
    const s = stats(data, now);
    const { mood } = moodOf(s, now);
    const { stage } = stageOf(formStreak(s, mood));
    return { glyph: molarGlyph(stage.id, mood), background: LOOKS[stage.id].icon };
  },
  badge: dueNow,
  App: lazy(() => import('./App')),
  Widget: lazy(() => import('./Widget')),
  merge,
});
