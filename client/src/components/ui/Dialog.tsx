import { X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useBackToClose } from '../../lib/backClose';
import { useHoldWork } from '../../lib/busy';
import { cn } from '../../lib/cn';
import { IconButton } from './Button';

type Placement = 'top' | 'center' | 'panel';

const placements: Record<Placement, string> = {
  // Anchored near the top on phones so the on-screen keyboard never covers it.
  top: 'inset-x-2 top-[calc(env(safe-area-inset-top)+0.5rem)] max-h-[calc(100dvh-1rem-env(safe-area-inset-top))] sm:inset-x-auto sm:left-1/2 sm:top-[12vh] sm:w-[36rem] sm:-translate-x-1/2',
  center:
    'inset-x-4 top-1/2 -translate-y-1/2 sm:inset-x-auto sm:left-1/2 sm:w-[26rem] sm:-translate-x-1/2',
  // Full screen on phones, a side panel on larger screens.
  panel:
    'inset-0 pt-safe pb-safe sm:inset-y-0 sm:left-auto sm:right-0 sm:w-[28rem] sm:border-l sm:border-line sm:pb-0 sm:pt-0',
};

let openCount = 0;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface DialogProps {
  open: boolean;
  onClose: () => void;
  /** Accessible name; shown as a heading unless `hideTitle`. */
  title: string;
  hideTitle?: boolean;
  placement?: Placement;
  children: ReactNode;
  className?: string;
  /** Element to focus first; defaults to the first focusable element. */
  initialFocus?: React.RefObject<HTMLElement>;
  /**
   * Back (the phone's or the browser's) closes it, rather than leaving the page under it.
   * Default true; false when its open state is already in the address (`?doc=`...).
   */
  history?: boolean;
  /** Fades and lifts in and out (default). False: it appears and goes at once. */
  animate?: boolean;
}

export function Dialog({
  open,
  onClose,
  title,
  hideTitle,
  placement = 'top',
  children,
  className,
  initialFocus,
  history = true,
  animate = true,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  // Drawn a moment longer than it is open, to fade away.
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  // While it fades away, it shows what it showed (its owner may have cleared it already).
  const last = useRef({ title, children });
  if (open) last.current = { title, children };
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // An open dialog is often a form; pull to refresh and updates wait until it closes.
  useHoldWork(open);
  useBackToClose(open, onClose, history);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    openCount++;
    document.body.style.overflow = 'hidden';

    const panel = panelRef.current!;
    const focusables = () =>
      [
        ...panel.querySelectorAll<HTMLElement>(
          'a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])',
        ),
      ].filter((el) => el.offsetParent !== null);

    (initialFocus?.current ?? focusables()[0] ?? panel).focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      } else if (e.key === 'Tab') {
        const els = focusables();
        if (!els.length) return;
        const first = els[0]!;
        const last = els.at(-1)!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    panel.addEventListener('keydown', onKey);
    return () => {
      panel.removeEventListener('keydown', onKey);
      if (--openCount === 0) document.body.style.overflow = '';
      previouslyFocused?.focus?.({ preventScroll: true });
    };
  }, [open, initialFocus]);

  // Opening: the shade fades in and the panel rises into place. `translate`, `scale` and
  // `opacity` only (the panel's own `transform` places it), so it stays smooth.
  useLayoutEffect(() => {
    if (!open || !animate || reducedMotion()) return;
    backdropRef.current?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 200,
      easing: 'ease-out',
    });
    panelRef.current?.animate(
      [
        { opacity: 0, translate: '0 10px', scale: '0.98' },
        { opacity: 1, translate: '0 0', scale: '1' },
      ],
      { duration: 220, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' },
    );
  }, [open, animate]);

  // Closing: the reverse, quicker, then it goes.
  useEffect(() => {
    if (open || !mounted) return;
    if (!animate || reducedMotion() || !panelRef.current) return setMounted(false);
    const opts = { duration: 140, easing: 'ease-in', fill: 'forwards' as const };
    const shade = backdropRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], opts);
    const panel = panelRef.current.animate(
      [
        { opacity: 1, translate: '0 0', scale: '1' },
        { opacity: 0, translate: '0 6px', scale: '0.985' },
      ],
      opts,
    );
    const t = setTimeout(() => setMounted(false), 140);
    return () => {
      clearTimeout(t);
      shade?.cancel();
      panel.cancel();
    };
  }, [open, mounted, animate]);

  // Without the animation it goes the moment it closes, as it always did.
  if (!mounted || (!open && !animate)) return null;

  return createPortal(
    <div className={cn('fixed inset-0 z-50', !open && 'pointer-events-none')}>
      <div
        ref={backdropRef}
        className="absolute inset-0 bg-[rgb(8_11_16/0.6)]"
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={last.current.title}
        tabIndex={-1}
        className={cn(
          'absolute flex flex-col overflow-hidden border border-line bg-raised shadow-[0_16px_48px_-12px_rgb(0_0_0/0.5)] outline-none',
          placement !== 'panel' && 'rounded-md',
          placement === 'panel' && 'border-0',
          placements[placement],
          className,
        )}
      >
        {!hideTitle && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line py-2 pl-4 pr-2">
            <h2 className="text-sm font-medium text-ink">{last.current.title}</h2>
            <IconButton label="Close" onClick={onClose}>
              <X className="h-4 w-4" />
            </IconButton>
          </div>
        )}
        {last.current.children}
      </div>
    </div>,
    document.body,
  );
}
