import { lazy } from 'react';
import { defineMiniapp } from '@miniapp/sdk';
import { merge, type SpeedData } from './logic';

// What the app is, asks for and looks like: manifest.json and icon.svg. This is its code.
export default defineMiniapp<SpeedData>({
  App: lazy(() => import('./App')),
  Widget: lazy(() => import('./Widget')),
  merge,
});
