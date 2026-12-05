import { useContext, useEffect } from 'react';
import { deny, MiniappContext } from './context';

/**
 * Colours the phone's status bar (the page's `theme-color`) while the component is on screen,
 * for an app whose top is a colour of its own. Back to the site's colour when it goes. Needs
 * `app.fullScreen`.
 */
export function useStatusBarColor(color: string | null) {
  const app = useContext(MiniappContext);
  const allowed = !app || app.grants.has('app.fullScreen');
  const id = app?.definition.id ?? '';
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta || !color) return;
    if (!allowed) return deny(id, 'app.fullScreen');
    meta.setAttribute('content', color);
    return () => {
      const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
      if (bg) meta.setAttribute('content', `rgb(${bg.split(/\s+/).join(', ')})`);
    };
  }, [color, allowed, id]);
}
