import type { ReactNode } from 'react';
import { useCallback, useContext } from 'react';
import { cn } from '../../../lib/cn';
import { deny, MiniappContext } from './context';
import { on, send } from './frame/bridge';

export { Button, IconButton } from '../../../components/ui/Button';
export { useConfirm } from '../../../context/ConfirmContext';
export { useBackToClose } from './frame/back';
export { cn };

/** "12 KB", "3.4 MB": sizes as the site shows them (as `formatSize` in Documents). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3)
    return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

interface ToastInput {
  message: string;
  action?: { label: string; onClick: () => void };
  tone?: 'default' | 'error';
}

let toasts = 0;
const actions = new Map<number, () => void>();
on<number>('toast-action', (id) => {
  const fn = actions.get(id);
  actions.delete(id);
  fn?.();
});

/**
 * Short messages at the bottom of the screen, optionally with one action ("Undo"). Needs
 * `app.notify`; without it nothing is shown (the site checks it too).
 */
export function useToast() {
  const app = useContext(MiniappContext);
  const allowed = !!app?.grants.has('app.notify');
  const id = app?.definition.id ?? '';
  return useCallback(
    (t: ToastInput) => {
      if (!allowed) return deny(id, 'app.notify');
      const key = ++toasts;
      if (t.action) {
        actions.set(key, t.action.onClick);
        // Forgotten after a while: the toast is long gone.
        setTimeout(() => actions.delete(key), 60_000);
      }
      send('toast', {
        id: key,
        message: String(t.message),
        tone: t.tone === 'error' ? 'error' : 'default',
        action: t.action ? String(t.action.label) : undefined,
      });
    },
    [allowed, id],
  );
}

/** A plain card in the site's style. */
export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-lg border border-line bg-surface p-4', className)}>{children}</div>
  );
}

/** A small uppercase label with a hairline, as section headings across the site. */
export function SectionLabel({ children }: { children: ReactNode }) {
  return <h2 className="section-label mb-2">{children}</h2>;
}
