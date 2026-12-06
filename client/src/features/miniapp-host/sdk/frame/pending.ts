import { send } from './bridge';

/**
 * Changes not saved yet (offline), kept by the site for this app: the frame has no storage of
 * its own. The site gives them to the frame when it starts and keeps what the frame sends,
 * under this app's id only.
 */
let pending: unknown = null;

export const setInitialPending = (value: unknown) => {
  pending = value ?? null;
};

export function readPending<T>(): T | null {
  return (pending as T | null) ?? null;
}

export function writePending(value: unknown): void {
  pending = value;
  send('pending-set', { value });
}

export function clearPending(): void {
  if (pending === null) return;
  pending = null;
  send('pending-set', { value: null });
}
