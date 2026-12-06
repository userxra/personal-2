/**
 * The frame runtime's entry (built to `miniapp-frames/runtime-<hash>.js`, see
 * client/build/miniappFrames.ts): React and the toolkit, shared by every app's bundle through
 * `globalThis.__miniapp`, so each app's own bundle stays small. Runs only inside a frame.
 */
import * as react from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import * as reactDom from 'react-dom';
import * as reactDomClient from 'react-dom/client';
import * as sdk from '../index';
import { start } from './start';

(globalThis as unknown as { __miniapp: unknown }).__miniapp = {
  react,
  jsxRuntime,
  reactDom,
  reactDomClient,
  sdk,
  start,
};
