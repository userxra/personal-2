import { lazy } from 'react';
import { defineMiniapp } from '@miniapp/sdk';
import type { TimeData } from './logic';

// What the app is, asks for and looks like: manifest.json and icon.svg. This is its code.
export default defineMiniapp<TimeData>({
  App: lazy(() => import('./App')),
  Widget: lazy(() => import('./Widget')),
});
