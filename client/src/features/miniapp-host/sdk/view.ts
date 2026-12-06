import { useEffect } from 'react';
import { useMiniapp } from './context';
import { send } from './frame/bridge';

/**
 * Names the part of the app on screen (`'stats'`, `'history'`...), so time in the app is also
 * recorded per part: lower-case letters, digits and dashes, at most 40. Call it in the
 * component that shows that part; when it goes, time counts for the app as a whole again.
 * Only the app's own screen records it (not its widget).
 */
export function useView(name: string | null) {
  const { place } = useMiniapp();
  useEffect(() => {
    if (place !== 'app' || !name) return;
    send('view', { name });
    return () => send('view', { name: null });
  }, [place, name]);
}
