import { Check, ImagePlus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { MiniappWallpaper } from '../../../../shared/types';
import { Button } from '../../components/ui/Button';
import { ErrorNote, Loading } from '../../components/ui/misc';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { errorMessage } from '../../lib/apiFetch';
import { cn } from '../../lib/cn';
import { useMiniappState, useSetWallpaper, useWallpapers } from './api';
import { WALLPAPER_ICON } from './builtins';
import { MiniappFrame } from './Frame';
import { MiniappIcon } from './MiniappIcon';
import { pictureOf, wallpaperFileUrl } from './pictureTone';
import { WALLPAPERS } from './wallpapers';

const SWATCH = 'relative block aspect-[9/16] w-full overflow-hidden rounded-md border';
const GRID = 'grid grid-cols-4 gap-2.5 sm:grid-cols-5 sm:gap-3';
const ring = (on: boolean) => (on ? 'border-accent ring-1 ring-accent' : 'border-line');

/**
 * The miniapps screen's background, in two parts: the built-in wallpapers (the site's colours
 * and a few quiet solids), and the owner's own pictures, up to a limit. The pictures are kept in
 * Documents / Miniapps / wallpaper, managed from here only.
 */
export default function WallpaperPage() {
  const state = useMiniappState();
  const pictures = useWallpapers();
  const { choose, upload, remove } = useSetWallpaper();
  const toast = useToast();
  const confirm = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const current = state.data?.settings.wallpaper;
  const onError = (err: unknown) => toast({ message: errorMessage(err), tone: 'error' });

  const isCurrent = (w: MiniappWallpaper) =>
    current?.kind === w.kind &&
    (w.kind === 'template'
      ? current.kind === 'template' && current.id === w.id
      : w.kind === 'file'
        ? current.kind === 'file' && current.id === w.id
        : current.kind === 'image' && current.version === w.version);
  // An old or unknown template shows as Plain, which is what the screen falls back to.
  const templateId =
    current?.kind === 'template'
      ? (WALLPAPERS.find((w) => w.id === current.id)?.id ?? 'plain')
      : null;

  const list = pictures.data;
  const count = (list?.items.length ?? 0) + (list?.legacy ? 1 : 0);
  const limit = list?.limit ?? 15;
  const room = Math.max(0, limit - count);
  const busy = choose.isPending || remove.isPending || !!progress;

  /** Uploads one by one (the server checks the limit each time), then shows the last one. */
  async function addPictures(files: File[]) {
    const take = files.slice(0, room);
    if (files.length > take.length)
      toast({
        message: `Only ${room} more ${room === 1 ? 'picture fits' : 'pictures fit'} (at most ${limit}).`,
        tone: 'error',
      });
    let last: string | null = null;
    let failed = 0;
    for (let i = 0; i < take.length; i++) {
      setProgress({ done: i, of: take.length });
      try {
        last = (await upload.mutateAsync(take[i]!)).file.id;
      } catch (err) {
        failed++;
        if (failed === 1) onError(err);
      }
    }
    setProgress(null);
    if (last)
      choose.mutate(
        { file: last },
        {
          onSuccess: () =>
            toast({
              message: take.length - failed > 1 ? 'Pictures added' : 'Wallpaper set',
            }),
          onError,
        },
      );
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
    if (ok) remove.mutate(id, { onSuccess: () => toast({ message: 'Picture deleted' }), onError });
  }

  return (
    <MiniappFrame title="Wallpaper" icon={<MiniappIcon {...WALLPAPER_ICON} size="sm" />}>
      {state.isLoading ? (
        <Loading />
      ) : state.isError ? (
        <ErrorNote onRetry={() => void state.refetch()}>{errorMessage(state.error)}</ErrorNote>
      ) : (
        <div className="space-y-8">
          <section aria-labelledby="wp-builtin">
            <h2 id="wp-builtin" className="section-label mb-3">
              Built-in
            </h2>
            <ul className={GRID}>
              {WALLPAPERS.map((w) => {
                const on = templateId === w.id;
                return (
                  <li key={w.id}>
                    <button
                      type="button"
                      disabled={busy}
                      aria-pressed={on}
                      aria-label={w.name}
                      onClick={() => choose.mutate({ template: w.id }, { onError })}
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

          <section aria-labelledby="wp-own">
            <div className="mb-3 flex items-center gap-3">
              <h2 id="wp-own" className="section-label">
                Your pictures
              </h2>
              {list && (
                <span className="text-2xs tabular-nums text-ink-faint">
                  {count} of {limit}
                </span>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto"
                disabled={busy || !list || room === 0}
                onClick={() => fileRef.current?.click()}
              >
                <ImagePlus className="h-4 w-4" aria-hidden />
                {progress ? `Uploading ${progress.done + 1} of ${progress.of}…` : 'Add pictures'}
              </Button>
            </div>
            {pictures.isLoading ? (
              <Loading />
            ) : pictures.isError ? (
              <ErrorNote onRetry={() => void pictures.refetch()}>
                {errorMessage(pictures.error)}
              </ErrorNote>
            ) : (
              <>
                <ul className={GRID}>
                  {list?.legacy && (
                    <Picture
                      label="Your first picture"
                      thumb={pictureOf({ kind: 'image', version: list.legacy.version })!.url}
                      on={isCurrent({ kind: 'image', version: list.legacy.version })}
                      busy={busy}
                      onPick={() => choose.mutate({ image: list.legacy!.version }, { onError })}
                      onDelete={() =>
                        void deletePicture(
                          'legacy',
                          isCurrent({ kind: 'image', version: list.legacy!.version }),
                        )
                      }
                    />
                  )}
                  {list?.items.map((f) => {
                    const on = isCurrent({ kind: 'file', id: f.id });
                    return (
                      <Picture
                        key={f.id}
                        label={f.name}
                        thumb={wallpaperFileUrl(f.id, f.hasThumb)}
                        on={on}
                        busy={busy}
                        onPick={() => choose.mutate({ file: f.id }, { onError })}
                        onDelete={() => void deletePicture(f.id, on)}
                      />
                    );
                  })}
                  {room > 0 && (
                    <li>
                      <button
                        type="button"
                        disabled={busy}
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
                    ? `That’s the most you can keep (${limit}). Delete one to add another.`
                    : 'Pick several at once if you like. They’re kept in Documents › Miniapps › wallpaper, and managed here.'}
                </p>
              </>
            )}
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
      )}
    </MiniappFrame>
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
