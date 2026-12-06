import { ArrowUpLeft, Info, LayoutGrid } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BadgeDot, type Tone } from './tiles';
import { cn, iconLookOf, MiniappIcon, PointMenu, useBackToClose } from '@miniapp/kernel';
import type { Badge, IconTile, MenuItem } from '@miniapp/kernel';

/** How long an icon is held for its menu, and how far the finger may wander meanwhile. */
const HOLD_MS = 420;
const SLOP = 10;

/** Folder panels on the wallpaper: frosted, a little lighter or darker than what's behind. */
const PANEL: Record<Tone, string> = {
  light: 'bg-white/[0.16] ring-white/10',
  dark: 'bg-white/55 ring-black/5',
  theme: 'bg-surface/80 ring-line/50',
};

/**
 * An open folder, over a blurred screen, grown from the folder's icon: its name (tap to
 * rename), its icons (tap to open). Holding an icon (or right-clicking it) shows its menu, as on
 * the screen: Miniapp info, take it out of the folder, or edit the folder. "Edit" shows a button
 * on each icon to take it out.
 */
export function FolderView({
  name,
  items,
  origin,
  tone,
  ink,
  badges,
  editing: startEditing,
  onClose,
  onRename,
  onTakeOut,
  onOpen,
  onInfo,
}: {
  name: string;
  items: IconTile[];
  /** The folder icon's box, for the opening animation. */
  origin: DOMRect | null;
  tone: Tone;
  ink: string;
  badges: Record<string, Badge>;
  editing: boolean;
  onClose: () => void;
  onRename: (name: string) => void;
  onTakeOut: (key: string) => void;
  onOpen: (tile: IconTile, iconEl: HTMLElement | null) => void;
  /** Settings' page about the app ("Miniapp info"). */
  onInfo: (tile: IconTile) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(startEditing);
  const [title, setTitle] = useState(name);
  /** The icon being pressed: held long enough, it shows its menu instead of opening. */
  const press = useRef<{ x: number; y: number; timer: number; held: boolean } | null>(null);
  const [menu, setMenu] = useState<{ tile: IconTile; at: { x: number; y: number } } | null>(null);
  const menuOpen = useRef(false);
  menuOpen.current = !!menu;
  useEffect(() => setTitle(name), [name]);

  const backdrop = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Where the panel starts and ends: shrunk onto the folder's icon. */
  const fromOrigin = () => {
    const el = panel.current;
    if (!el || !origin) return null;
    const r = el.getBoundingClientRect();
    const dx = origin.left + origin.width / 2 - (r.left + r.width / 2);
    const dy = origin.top + origin.height / 2 - (r.top + r.height / 2);
    return `translate(${dx}px, ${dy}px) scale(${origin.width / r.width}, ${origin.height / r.height})`;
  };

  // Opening: the blur fades in while the panel grows out of the folder icon, then the icons
  // and the name settle in. Only transform and opacity animate, so it stays smooth.
  useLayoutEffect(() => {
    if (reduced()) return;
    const ease = 'cubic-bezier(0.32, 0.72, 0, 1)';
    backdrop.current?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 280,
      easing: 'ease-out',
    });
    const from = fromOrigin();
    if (from)
      panel.current!.animate(
        [
          { transform: from, borderRadius: '30%', opacity: 0.6 },
          { transform: 'none', borderRadius: '2rem', opacity: 1 },
        ],
        { duration: 420, easing: ease },
      );
    panel.current?.querySelectorAll<HTMLElement>('[data-folder-item]').forEach((el, i) =>
      el.animate(
        [
          { opacity: 0, transform: 'scale(0.85)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 260, delay: 90 + i * 18, easing: ease, fill: 'backwards' },
      ),
    );
    header.current?.animate(
      [
        { opacity: 0, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 260, delay: 120, easing: ease, fill: 'backwards' },
    );
    // Only on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Closing runs the opening backwards, into the folder icon. */
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    const from = fromOrigin();
    if (reduced() || !from) return onClose();
    const opts = {
      duration: 240,
      easing: 'cubic-bezier(0.4, 0, 0.8, 0.4)',
      fill: 'forwards' as const,
    };
    header.current?.animate([{ opacity: 1 }, { opacity: 0 }], { ...opts, duration: 120 });
    backdrop.current?.animate([{ opacity: 1 }, { opacity: 0 }], opts);
    const a = panel.current!.animate(
      [
        { transform: 'none', opacity: 1 },
        { transform: from, opacity: 0 },
      ],
      opts,
    );
    a.onfinish = onClose;
    setTimeout(onClose, 400);
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  // Back closes the folder, not the miniapps screen.
  useBackToClose(true, () => closeRef.current());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Escape closes the icon's menu first (the menu sees it), then the folder.
      if (e.key === 'Escape' && !menuOpen.current) closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, []);

  const showMenu = (tile: IconTile, el: HTMLElement) => {
    const r = (el.querySelector('[data-icon]') ?? el).getBoundingClientRect();
    window.getSelection()?.removeAllRanges();
    setMenu({ tile, at: { x: r.left, y: r.bottom + 8 } });
  };
  const menuItems: MenuItem[] = menu
    ? [
        ...(menu.tile.kind === 'app'
          ? [{ label: 'Miniapp info', icon: <Info />, onSelect: () => onInfo(menu.tile) }]
          : []),
        {
          label: 'Take out of folder',
          icon: <ArrowUpLeft />,
          onSelect: () => onTakeOut(menu.tile.key),
        },
        { label: 'Edit folder', icon: <LayoutGrid />, onSelect: () => setEditing(true) },
      ]
    : [];

  const commitTitle = () => {
    const t = title.trim() || 'Folder';
    setTitle(t);
    if (t !== name) onRename(t);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-40"
      onClick={(e) => (e.target as HTMLElement).dataset.closes && close()}
      role="dialog"
      aria-modal="true"
      aria-label={`${name} folder`}
    >
      <div
        ref={backdrop}
        data-closes="1"
        className="absolute inset-0 bg-black/20 backdrop-blur-2xl backdrop-saturate-150"
      />
      <div className="relative mx-auto mt-[18vh] w-[min(100%-2rem,22rem)]">
        <div ref={header} className="mb-4 flex items-center gap-2 px-1">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            maxLength={40}
            aria-label="Folder name"
            className={cn(
              'min-w-0 flex-1 bg-transparent font-serif text-[1.75rem] leading-tight outline-none',
              ink,
            )}
          />
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className={cn(
              'h-8 shrink-0 rounded-full px-3.5 text-sm font-medium',
              tone === 'dark' ? 'bg-black/10 text-[#1d222b]' : 'bg-white/15 text-white',
              tone === 'theme' && 'bg-surface-2 text-ink',
            )}
          >
            {editing ? 'Done' : 'Edit'}
          </button>
        </div>
        <div
          ref={panel}
          className={cn(
            'grid grid-cols-3 gap-x-2 gap-y-5 rounded-[2rem] px-3 py-6 ring-1 ring-inset [will-change:transform]',
            PANEL[tone],
          )}
        >
          {items.map((t, i) => {
            const look = iconLookOf(t);
            return (
              <div key={t.key} data-folder-item className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    // The click ending a hold doesn't open the app: its menu is showing.
                    if (press.current?.held || editing) return;
                    onOpen(t, e.currentTarget.querySelector<HTMLElement>('[data-icon]'));
                  }}
                  onPointerDown={(e) => {
                    if (editing || (e.pointerType === 'mouse' && e.button !== 0)) return;
                    const el = e.currentTarget;
                    const p = {
                      x: e.clientX,
                      y: e.clientY,
                      held: false,
                      timer: window.setTimeout(() => {
                        p.held = true;
                        navigator.vibrate?.(12);
                        showMenu(t, el);
                      }, HOLD_MS),
                    };
                    press.current = p;
                  }}
                  onPointerMove={(e) => {
                    const p = press.current;
                    if (p && !p.held && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP)
                      window.clearTimeout(p.timer);
                  }}
                  onPointerUp={() => press.current && window.clearTimeout(press.current.timer)}
                  onPointerCancel={() => press.current && window.clearTimeout(press.current.timer)}
                  onPointerLeave={() => press.current && window.clearTimeout(press.current.timer)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    // A touch's long press already showed it (by the timer); this is a right-click.
                    if (editing || press.current?.held) return;
                    showMenu(t, e.currentTarget);
                  }}
                  className="group flex w-full select-none flex-col items-center gap-1.5 [-webkit-touch-callout:none]"
                >
                  <span
                    className={cn(
                      'relative inline-flex transition-transform duration-200 ease-out',
                      editing && cn('tile-jiggle', i % 2 && 'tile-jiggle-b'),
                      menu?.tile.key === t.key && 'scale-110',
                    )}
                  >
                    <MiniappIcon
                      {...look}
                      className={cn(
                        !editing &&
                          menu?.tile.key !== t.key &&
                          'transition-transform duration-150 ease-out group-active:scale-[0.92]',
                      )}
                    />
                    {badges[t.key] !== undefined && <BadgeDot value={badges[t.key]!} />}
                  </span>
                  <span className={cn('max-w-full truncate px-1 text-[0.8125rem] leading-4', ink)}>
                    {look.name}
                  </span>
                </button>
                {editing && (
                  <button
                    type="button"
                    aria-label={`Take ${look.name} out of the folder`}
                    title="Take out of the folder"
                    onClick={() => onTakeOut(t.key)}
                    className="absolute left-[calc(50%-2.25rem)] top-[-0.25rem] z-10 flex h-6 w-6 items-center justify-center rounded-full bg-[#e6e8ec] text-[#1d222b] shadow-[0_1px_4px_rgb(0_0_0/0.35)] active:scale-90"
                  >
                    <ArrowUpLeft className="h-3.5 w-3.5" strokeWidth={2.75} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <PointMenu
        at={menu?.at ?? null}
        items={menuItems}
        label={menu ? iconLookOf(menu.tile).name : 'Icon'}
        onClose={() => {
          setMenu(null);
          press.current = null;
        }}
      />
    </div>,
    document.body,
  );
}
