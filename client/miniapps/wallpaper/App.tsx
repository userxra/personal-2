import { Check, ImagePlus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  Button,
  cn,
  SectionLabel,
  useConfirm,
  useToast,
  useWallpaper,
  WALLPAPER_TEMPLATES,
} from '@miniapp/sdk';

const SWATCH = 'relative block aspect-[9/16] w-full overflow-hidden rounded-md border';
const GRID = 'grid grid-cols-4 gap-2.5 sm:grid-cols-5 sm:gap-3';
const ring = (on: boolean) => (on ? 'border-accent ring-1 ring-accent' : 'border-line');
const errorText = (err: unknown) =>
  err instanceof Error && err.message ? err.message : 'Something went wrong';

type Choice = { template: string } | { file: string } | { image: string };

/**
 * The miniapps screen's background, in two parts: the built-in wallpapers (the site's colours
 * and a few quiet solids), and the owner's own pictures, up to a limit. Everything goes through
 * the toolkit's `useWallpaper` (`system.wallpaper`); the pictures are kept in Documents /
 * Miniapps / wallpaper, managed from here only.
 */
export default function WallpaperApp() {
  const wp = useWallpaper();
  const toast = useToast();
  const confirm = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const onError = (err: unknown) => toast({ message: errorText(err), tone: 'error' });

  if (wp.denied)
    return (
      <p className="text-sm text-ink-muted">
        Wallpaper needs the permission to set the screen’s background, and it wasn’t granted.
      </p>
    );
  if (wp.isLoading) return <div className="h-64" />;
  if (wp.error || !wp.data)
    return (
      <p className="text-sm text-bad">Couldn’t load your wallpapers. Try again in a moment.</p>
    );

  const list = wp.data;
  const current = list.current;
  // An old or unknown template shows as Plain, which is what the screen falls back to.
  const templateId =
    current.kind === 'template'
      ? (WALLPAPER_TEMPLATES.find((w) => w.id === current.id)?.id ?? 'plain')
      : null;
  const count = list.items.length + (list.legacy ? 1 : 0);
  const room = Math.max(0, list.limit - count);
  const working = busy || !!progress;

  const choose = async (c: Choice) => {
    setBusy(true);
    try {
      await wp.choose(c);
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  };

  /** Uploads one by one (the server checks the limit each time), then shows the last one. */
  async function addPictures(files: File[]) {
    const take = files.slice(0, room);
    if (files.length > take.length)
      toast({
        message: `Only ${room} more ${room === 1 ? 'picture fits' : 'pictures fit'} (at most ${list.limit}).`,
        tone: 'error',
      });
    let last: string | null = null;
    let failed = 0;
    for (let i = 0; i < take.length; i++) {
      setProgress({ done: i, of: take.length });
      try {
        last = (await wp.upload(take[i]!)).id;
      } catch (err) {
        failed++;
        if (failed === 1) onError(err);
      }
    }
    setProgress(null);
    if (last) {
      await choose({ file: last });
      toast({ message: take.length - failed > 1 ? 'Pictures added' : 'Wallpaper set' });
    }
  }

  async function deletePicture(id: string, on: boolean) {
    const ok = await confirm({
      title: 'Delete this picture?',
      message: on
        ? 'It is your wallpaper now: the screen goes back to Plain.'
        : 'It is deleted for good.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await wp.remove(id);
      toast({ message: 'Picture deleted' });
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8 pb-6">
      <section>
        <SectionLabel>Built-in</SectionLabel>
        <ul className={GRID}>
          {WALLPAPER_TEMPLATES.map((w) => {
            const on = templateId === w.id;
            return (
              <li key={w.id}>
                <button
                  type="button"
                  disabled={working}
                  aria-pressed={on}
                  aria-label={w.name}
                  onClick={() => void choose({ template: w.id })}
                  className={cn(SWATCH, ring(on))}
                  style={{ background: w.background }}
                >
                  {on && <Selected />}
                </button>
                <p className="mt-1.5 text-center text-2xs text-ink-muted">
                  {w.name}
                  {w.id === 'plain' && <span className="text-ink-faint"> (site)</span>}
                </p>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <div className="mb-2 flex items-center gap-3">
          <h2 className="section-label">Your pictures</h2>
          <span className="text-2xs tabular-nums text-ink-faint">
            {count} of {list.limit}
          </span>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            disabled={working || room === 0}
            onClick={() => fileRef.current?.click()}
          >
            <ImagePlus className="h-4 w-4" aria-hidden />
            {progress ? `Uploading ${progress.done + 1} of ${progress.of}…` : 'Add pictures'}
          </Button>
        </div>
        <ul className={GRID}>
          {list.legacy && (
            <Picture
              label="Your first picture"
              thumb={wp.legacyUrl(list.legacy.version)}
              on={current.kind === 'image' && current.version === list.legacy.version}
              busy={working}
              onPick={() => void choose({ image: list.legacy!.version })}
              onDelete={() => void deletePicture('legacy', current.kind === 'image')}
            />
          )}
          {list.items.map((f) => {
            const on = current.kind === 'file' && current.id === f.id;
            return (
              <Picture
                key={f.id}
                label={f.name}
                thumb={wp.urlOf(f.id, { thumb: f.hasThumb })}
                on={on}
                busy={working}
                onPick={() => void choose({ file: f.id })}
                onDelete={() => void deletePicture(f.id, on)}
              />
            );
          })}
          {room > 0 && (
            <li>
              <button
                type="button"
                disabled={working}
                onClick={() => fileRef.current?.click()}
                aria-label="Add pictures"
                className={cn(SWATCH, 'border-dashed border-line-strong bg-surface')}
              >
                <ImagePlus className="absolute left-1/2 top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 text-ink-faint" />
              </button>
              <p className="mt-1.5 text-center text-2xs text-ink-muted">
                {progress ? 'Uploading…' : 'Add'}
              </p>
            </li>
          )}
        </ul>
        <p className="mt-3 text-xs text-ink-faint">
          {room === 0
            ? `That’s the most you can keep (${list.limit}). Delete one to add another.`
            : 'Pick several at once if you like. They’re kept in Documents › Miniapps › wallpaper, and managed here.'}
        </p>
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif,image/gif"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            if (files.length) void addPictures(files);
          }}
        />
      </section>
    </div>
  );
}

function Picture({
  label,
  thumb,
  on,
  busy,
  onPick,
  onDelete,
}: {
  label: string;
  thumb: string;
  on: boolean;
  busy: boolean;
  onPick: () => void;
  onDelete: () => void;
}) {
  return (
    <li className="relative">
      <button
        type="button"
        disabled={busy}
        aria-pressed={on}
        aria-label={label}
        onClick={onPick}
        className={cn(SWATCH, ring(on), 'bg-surface')}
      >
        <img
          src={thumb}
          alt=""
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover"
        />
        {on && <Selected />}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={onDelete}
        aria-label={`Delete ${label}`}
        title="Delete"
        className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/45 text-white hover:bg-black/65 active:bg-black/75"
      >
        <X className="h-3.5 w-3.5" strokeWidth={2.5} />
      </button>
    </li>
  );
}

function Selected() {
  return (
    <span className="absolute bottom-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-accent-strong text-accent-ink">
      <Check className="h-3 w-3" strokeWidth={2.75} />
    </span>
  );
}
