import { lazy } from 'react';
import { defineMiniapp } from '@miniapp/sdk';

// What the app is, asks for and looks like: manifest.json and icon.svg. This is its code.
export default defineMiniapp<{ tries: number }>({
  App: lazy(() => import('./App')),
});
