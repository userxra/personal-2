import type { NextFunction, Request, Response } from 'express';
import { forbidden } from '../lib/errors.js';

/**
 * Refuses requests from an opaque origin (`Origin: null`): sandboxed frames (miniapps run in
 * them, docs/miniapps/PLATFORM.md), `data:` pages and the like. The site itself never sends one;
 * an app's frame has no network of its own, and this makes sure that even if one got a request
 * out, the API would not answer it, signed in or not.
 */
export function refuseOpaqueOrigins(req: Request, _res: Response, next: NextFunction) {
  if (req.headers.origin === 'null')
    return next(forbidden('Requests from sandboxed pages are not accepted', 'OPAQUE_ORIGIN'));
  next();
}
