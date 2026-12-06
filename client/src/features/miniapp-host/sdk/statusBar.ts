import { useEffect } from 'react';
import { deny, useMiniapp } from './context';
import { send } from './frame/bridge';

/**
 * Colours the phone's status bar (the page's `theme-color`) while the component is on screen,
 * for an app whose top is a colour of its own. Back to the site's colour when it goes. Needs
 * `app.fullScreen` (the site checks it too).
 */
export function useStatusBarColor(color: string | null) {
  const { grants, definition, place } = useMiniapp();
  const allowed = grants.has('app.fullScreen');
  const id = definition.id;
  useEffect(() => {
    if (!color || place !== 'app') return;
    if (!allowed) return deny(id, 'app.fullScreen');
    send('status-bar', { color });
    return () => send('status-bar', { color: null });
  }, [color, allowed, id, place]);
}
