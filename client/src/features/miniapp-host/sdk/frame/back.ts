import { useEffect, useRef } from 'react';
import { on, send } from './bridge';

/**
 * Back closes what is open on top in an app (a dialog, an inner page), as on the rest of the
 * site. The frame has no history of its own: the site adds the history entry and tells the
 * frame when Back reaches it. Same use as the site's `useBackToClose` (it replaces it inside
 * frames).
 */
let next = 0;

export function useBackToClose(open: boolean, onClose: () => void, enabled = true) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open || !enabled) return;
    const token = ++next;
    let gone = false;
    const off = on<number>('back', (t) => {
      if (t !== token || gone) return;
      gone = true;
      onCloseRef.current();
    });
    send('back-push', { token });
    return () => {
      off();
      if (!gone) send('back-release', { token });
    };
  }, [open, enabled]);
}
