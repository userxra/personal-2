import { useEffect, useSyncExternalStore } from 'react';

/**
 * The permission controller's queue (Android's PermissionController): requests for the owner's
 * answer, from any app's frame, wait here one at a time. The kernel app holding the
 * `permissionController` role shows Settings for the first one and settles it when Settings
 * closes. The site's runtime only asks; it never answers, and neither does the app.
 */
export interface PermissionRequest {
  /** What Settings is opened for: `ask:<app>:<p1>+<p2>` or `pick:<app>`. */
  opened: string;
}

interface Waiting extends PermissionRequest {
  done: Promise<void>;
  settle: () => void;
}

let queue: Waiting[] = [];
let controllers = 0;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

/** Whether a permission controller is on the page to take requests. */
export const controllerReady = () => controllers > 0;

/**
 * Queues a request; resolves once the owner is done with it (Settings closed), or at once with
 * `false` when no controller is there to show it. The same request already waiting shares its
 * answer (one Settings page, not two). Read the outcome from the miniapps state afterwards.
 */
export function requestFromController(opened: string): Promise<boolean> {
  if (!controllerReady()) return Promise.resolve(false);
  const same = queue.find((r) => r.opened === opened);
  if (same) return same.done.then(() => true);
  let settle!: () => void;
  const done = new Promise<void>((resolve) => (settle = resolve));
  queue = [...queue, { opened, done, settle }];
  changed();
  return done.then(() => true);
}

/** Ends the first request (Settings closed). */
function settleFirst() {
  const [first, ...rest] = queue;
  if (!first) return;
  queue = rest;
  first.settle();
  changed();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/**
 * For the permission controller: the request to show now, and `settle` for when Settings
 * closes. Mounting it is what makes requests possible.
 */
export function usePermissionQueue(): { top: PermissionRequest | undefined; settle: () => void } {
  useEffect(() => {
    controllers++;
    return () => {
      controllers--;
      // Nobody left to show them: what was waiting ends without an answer.
      if (!controllers) while (queue.length) settleFirst();
    };
  }, []);
  const top = useSyncExternalStore(subscribe, () => queue[0]);
  return { top: top && { opened: top.opened }, settle: settleFirst };
}
