import { useEffect } from 'react';
import { setAppView } from '../place';
import { useMiniapp } from './context';

/**
 * Names the part of the app on screen (`'stats'`, `'history'`...), so time in the app is also
 * recorded per part: lower-case letters, digits and dashes, at most 40. Call it in the
 * component that shows that part; when it goes, time counts for the app as a whole again.
 * Only the app's own screen records it (not its widget).
 */
export function useView(name: string | null) {
  const { definition, place } = useMiniapp();
  const id = definition.id;
  useEffect(() => {
    if (place !== 'app' || !name) return;
    setAppView(id, name);
    return () => setAppView(id, null);
  }, [id, place, name]);
}
