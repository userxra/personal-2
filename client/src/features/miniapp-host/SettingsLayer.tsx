import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { MiniappState } from '../../../../shared/types';
import { useBackToClose } from '../../lib/backClose';
import { miniappById } from './registry';
import { FrameHost } from './frame/FrameHost';

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The system app that answers for the owner, as a phone's Settings does. */
export const SETTINGS_APP = 'settings';

/**
 * Whether Settings can take a request now: in this build, published as a system app, and
 * granted what answering needs (`kernel.permissions`). Until then nothing can be asked.
 */
export function settingsReady(state: MiniappState | undefined): boolean {
  const e = state?.catalog[SETTINGS_APP];
  return (
    !!miniappById(SETTINGS_APP) &&
    e?.status === 'published' &&
    !!e.system &&
    e.granted.includes('kernel.permissions')
  );
}

/**
 * Settings opened on top of an app, for one request (shown by the permission controller,
 * client/kernel/permission-controller/) (`opened`: `ask:<app>:<p1>+<p2>`, or
 * `pick:<app>` to choose what it may read). The app stays where it was underneath, and gets its
 * answer when Settings closes (its Done, or Back). The site itself never answers: it only opens
 * Settings, and Settings answers through its own permission (`kernel.permissions`).
 */
export function SettingsLayer({ opened, onClose }: { opened: string; onClose: () => void }) {
  const def = miniappById(SETTINGS_APP);
  const layer = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  /** Closing slides it back down, then it goes (and the request is settled). */
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const el = layer.current;
    if (!el || reduced()) return onCloseRef.current();
    const a = el.animate(
      [
        { opacity: 1, translate: '0 0' },
        { opacity: 0, translate: '0 2.5rem' },
      ],
      { duration: 200, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' },
    );
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      onCloseRef.current();
    };
    a.onfinish = finish;
    setTimeout(finish, 400);
  }, []);
  useBackToClose(true, close);
  // Opening: it rises into place over the app.
  useLayoutEffect(() => {
    if (reduced()) return;
    layer.current?.animate(
      [
        { opacity: 0, translate: '0 3rem' },
        { opacity: 1, translate: '0 0' },
      ],
      { duration: 300, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' },
    );
  }, []);
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = before;
    };
  }, []);
  if (!def) return null;
  return createPortal(
    // Above the site's navigation, under dialogs and toasts. Settings runs in its own frame,
    // filling the screen; its page is centred in it (no site navigation beside it).
    <div
      ref={layer}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      className="fixed inset-0 z-[45] bg-bg"
    >
      <FrameHost
        app={def}
        place="app"
        layout="layer"
        opened={opened}
        onClose={close}
        className="h-full"
      />
    </div>,
    document.body,
  );
}
