import { useEffect, useRef } from 'react';

/**
 * The phone's (or browser's) Back button closes what is open on top of a page (a dialog, a
 * details panel, a viewer, a miniapp's inner page) instead of leaving the page under it.
 *
 * How: opening one adds a history entry for the same address, marked `overlay: <depth>`. Back
 * arrives at the entry below it, and every overlay deeper than that entry closes. Closing one
 * from the screen (its X, Escape, a choice) steps back over its own entry, so history stays as
 * it was; that step is hidden from the router, and any navigation asked for meanwhile (a
 * dialog's "Open" link, a page left after a confirmation) waits until it is done, so it never
 * gets undone by it. An entry left behind by an overlay that went away with its page (a link
 * followed from inside it) is skipped when Back reaches it.
 *
 * Overlays whose open state is already in the address (`?doc=`, `?task=`) don't need this.
 */

let depth = 0;
/** Steps back this module started and the rest of the page must not see. */
let hidden = 0;
let queued: (() => void)[] = [];
let fallback: ReturnType<typeof setTimeout> | undefined;

const original =
  typeof window === 'undefined'
    ? null
    : {
        push: window.history.pushState.bind(window.history),
        replace: window.history.replaceState.bind(window.history),
      };

const levelOf = (state: unknown): number => {
  const v = (state as { overlay?: unknown } | null)?.overlay;
  return typeof v === 'number' ? v : 0;
};

function flush() {
  clearTimeout(fallback);
  const calls = queued;
  queued = [];
  calls.forEach((call) => call());
}

/** Steps back over an overlay's entry, out of sight of the router. */
function hiddenBack() {
  hidden++;
  window.history.back();
  // Should the step never arrive, nothing stays held up.
  clearTimeout(fallback);
  fallback = setTimeout(() => {
    hidden = 0;
    flush();
  }, 1500);
}

let installed = false;
function install() {
  if (installed || !original) return;
  installed = true;
  // Anything left from before a reload is an ordinary entry now.
  if (levelOf(window.history.state))
    original.replace({ ...(window.history.state as object), overlay: undefined }, '');
  // Navigation asked for while a hidden step is on its way waits for it.
  const hold =
    (fn: typeof window.history.pushState) =>
    (...args: Parameters<typeof window.history.pushState>) => {
      if (hidden > 0) queued.push(() => fn(...args));
      else fn(...args);
    };
  window.history.pushState = hold(original.push);
  window.history.replaceState = hold(original.replace);
  // Capture, so this runs before the router hears of the step.
  window.addEventListener(
    'popstate',
    (e) => {
      if (hidden > 0) {
        hidden--;
        e.stopImmediatePropagation();
        if (!hidden) flush();
        return;
      }
      if (levelOf(e.state) > depth) {
        // An overlay that is gone left this entry behind: keep going.
        e.stopImmediatePropagation();
        window.history.back();
      }
    },
    { capture: true },
  );
}
install();

/**
 * While `open`, Back calls `onClose` instead of leaving the page. Call `onClose` as usual when
 * it closes from the screen; this takes care of history. `enabled: false` turns it off (when
 * the open state is already in the address).
 */
export function useBackToClose(open: boolean, onClose: () => void, enabled = true) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open || !enabled || !original) return;
    install();
    const mine = ++depth;
    // After a hidden step back still on its way (one overlay closed, this one opened at
    // once), the entry is added once it lands; cancelled if this closes first.
    const push = () => original.push({ ...(window.history.state as object), overlay: mine }, '');
    if (hidden > 0) queued.push(push);
    else push();
    let gone = false;
    const onPop = (e: PopStateEvent) => {
      if (!gone && levelOf(e.state) < mine) {
        gone = true;
        onCloseRef.current();
      }
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      depth = Math.min(depth, mine - 1);
      const waiting = queued.indexOf(push);
      if (waiting !== -1) queued.splice(waiting, 1);
      // Closed from the screen, and still on its own entry: step back over it.
      else if (!gone && levelOf(window.history.state) === mine) hiddenBack();
    };
  }, [open, enabled]);
}

/**
 * How many history steps lead back to the page under the current one: one, plus one for each
 * overlay entry (a dialog, an app's inner page) the page has added on top of its own entry.
 * `navigate(-backSteps())` returns to the previous page in one go, as the phone's Back would
 * after closing what is open.
 */
export function backSteps(): number {
  return levelOf(typeof window === 'undefined' ? null : window.history.state) + 1;
}

/**
 * Navigation state marking a page opened from another one (`{ from: path }`): its own back
 * button can then step back in history to it, instead of adding another entry for it.
 */
export const openedFrom = (path: string) => ({ from: path });
export const cameFrom = (state: unknown): string | null => {
  const f = (state as { from?: unknown } | null)?.from;
  return typeof f === 'string' ? f : null;
};

/**
 * For overlays whose open state is a search parameter (`?task=`, `?entry=`): open them with
 * `PARAM_OVERLAY` as the navigation state (a new history entry), and close them with this.
 * Opened that way, closing goes back to the entry they were opened from, so Back afterwards
 * doesn't land on a copy of the same page; opened from a typed or shared address, it just
 * removes the parameter.
 */
export const PARAM_OVERLAY = { paramOverlay: true } as const;

export function closeParamOverlay(
  location: { state: unknown },
  navigate: (delta: number) => void,
  removeParam: () => void,
) {
  if ((location.state as { paramOverlay?: boolean } | null)?.paramOverlay) navigate(-1);
  else removeParam();
}
