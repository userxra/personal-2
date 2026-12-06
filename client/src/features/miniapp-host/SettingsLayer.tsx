import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type { MiniappState } from '../../../../shared/types';
import { useBackToClose } from '../../lib/backClose';
import { miniappById } from './registry';
import { MiniappRuntime } from './Runtime';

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
 * Settings opened on top of an app, for one request (`opened`: `ask:<app>:<p1>+<p2>`, or
 * `pick:<app>` to choose what it may read). The app stays where it was underneath, and gets its
 * answer when Settings closes (its Done, or Back). The site itself never answers: it only opens
 * Settings, and Settings answers through its own permission (`kernel.permissions`).
 */
export function SettingsLayer({ opened, onClose }: { opened: string; onClose: () => void }) {
  const def = miniappById(SETTINGS_APP);
  useBackToClose(true, onClose);
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = before;
    };
  }, []);
  if (!def) return null;
  const App = def.App;
  return createPortal(
    // Above the site's navigation, under dialogs (Settings' own confirmations) and toasts.
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      className="fixed inset-0 z-[45] overflow-y-auto overscroll-contain bg-bg"
    >
      {/* Centred on the whole screen: no site navigation beside it. */}
      <div className="mx-auto w-full max-w-[43rem] px-4 pb-safe pt-safe sm:px-6">
        <div className="pb-8 pt-6 lg:pt-10">
          <MiniappRuntime definition={def} place="app" opened={opened} close={onClose}>
            <App />
          </MiniappRuntime>
        </div>
      </div>
    </div>,
    document.body,
  );
}
