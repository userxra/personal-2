import type { ReactNode } from 'react';
import { useCallback, useContext } from 'react';
import { useToast as useSiteToast } from '../../../context/ToastContext';
import { cn } from '../../../lib/cn';
import { deny, MiniappContext } from './context';

export { Button, IconButton } from '../../../components/ui/Button';
export { useConfirm } from '../../../context/ConfirmContext';
export { useBackToClose } from '../../../lib/backClose';
export { cn };

/** "12 KB", "3.4 MB": sizes as the site shows them. */
export { formatSize as formatBytes } from '../../documents/api';

/**
 * Short messages at the bottom of the screen, optionally with one action ("Undo"). Needs
 * `app.notify`; without it nothing is shown.
 */
export function useToast() {
  const site = useSiteToast();
  const app = useContext(MiniappContext);
  const allowed = !app || app.grants.has('app.notify');
  const id = app?.definition.id ?? '';
  return useCallback(
    (t: Parameters<typeof site>[0]) => (allowed ? site(t) : deny(id, 'app.notify')),
    [site, allowed, id],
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
