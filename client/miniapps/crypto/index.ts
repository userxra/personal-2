import { lazy } from 'react';
import { defineMiniapp } from '@miniapp/sdk';
import type { CryptoData } from './logic';

// What the app is, asks for and looks like: manifest.json and icon.svg. This is its code.
export default defineMiniapp<CryptoData>({
  App: lazy(() => import('./App')),
  Widget: lazy(() => import('./Widget')),
});
