/**
 * The frame's side of the bridge to the site (runs only inside an app's sandboxed frame).
 * An app's frame has no network, no storage and no cookies: everything it reaches goes through
 * these messages to its parent, the site, which checks each one against the app's own
 * permissions (`frame/FrameHost.tsx`). The site never trusts what a message says about which
 * app sent it: it knows the frame.
 */

/** Messages both ways carry this mark, so stray messages are ignored. */
export const MARK = '__miniapp';

export type Message =
  | { [MARK]: 1; kind: 'call'; id: number; method: string; args?: unknown }
  | { [MARK]: 1; kind: 'reply'; id: number; ok: boolean; value?: unknown; error?: BridgeError }
  | { [MARK]: 1; kind: 'event'; name: string; value?: unknown };

/** An error as it crosses the bridge (an API error keeps its status and code). */
export interface BridgeError {
  status: number;
  code: string;
  message: string;
  details?: unknown;
}

let seq = 0;
const waiting = new Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>();
const handlers = new Map<string, Set<(value: unknown) => void>>();
/** Turns a bridge error into the error the toolkit throws (`net.ts` sets it). */
let toError: (e: BridgeError) => unknown = (e) => new Error(e.message);
export const setErrorMaker = (fn: (e: BridgeError) => unknown) => {
  toError = fn;
};

const isMessage = (d: unknown): d is Message =>
  !!d && typeof d === 'object' && (d as Record<string, unknown>)[MARK] === 1;

if (typeof window !== 'undefined')
  window.addEventListener('message', (e) => {
    // Only the site above this frame speaks to it.
    if (e.source !== window.parent || !isMessage(e.data)) return;
    const m = e.data;
    if (m.kind === 'reply') {
      const w = waiting.get(m.id);
      if (!w) return;
      waiting.delete(m.id);
      if (m.ok) w.resolve(m.value);
      else w.reject(toError(m.error ?? { status: 0, code: 'UNKNOWN', message: 'Failed' }));
    } else if (m.kind === 'event') handlers.get(m.name)?.forEach((fn) => fn(m.value));
  });

/** Asks the site for something; resolves with its answer. */
export function call<T = unknown>(method: string, args?: unknown): Promise<T> {
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    window.parent.postMessage({ [MARK]: 1, kind: 'call', id, method, args } satisfies Message, '*');
  });
}

/** Tells the site something, wanting no answer. */
export function send(method: string, args?: unknown): void {
  window.parent.postMessage(
    { [MARK]: 1, kind: 'call', id: 0, method, args } satisfies Message,
    '*',
  );
}

/** Hears what the site tells the frame (`grants`, `invalidate`, `back`...). */
export function on<T = unknown>(name: string, fn: (value: T) => void): () => void {
  let set = handlers.get(name);
  if (!set) handlers.set(name, (set = new Set()));
  const h = fn as (value: unknown) => void;
  set.add(h);
  return () => void set.delete(h);
}
