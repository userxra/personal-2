import { frameDocument, hasFrameCode } from './frame/document';
import { onAppShown } from './frame/FrameHost';

const EASE = 'cubic-bezier(0.2, 0.85, 0.25, 1)';
/** How long the layer waits, at most, for the app's screen to be drawn under it. */
const WAIT_FOR_APP = 450;

/** An opening in progress: a second tap meanwhile opens nothing more. */
let launching = false;

/** The app a path of the miniapps area opens (`/miniapps/<id>`), if any. */
const appOf = (to: string) => to.match(/^\/miniapps\/([a-z0-9-]+)(?:[/?]|$)/)?.[1] ?? null;

/**
 * Opening an app the way a phone does: the icon grows into the screen, its picture fading into
 * the page's background, then the app's screen appears underneath as the layer fades away.
 * Drawn as a separate layer on `document.body`, so it survives the page change. `go` changes
 * the page; it is called straight away when motion is reduced.
 *
 * Only `clip-path`, `transform` and `opacity` animate (no layout on every frame), the app's
 * frame is put together while the icon grows, and the layer lifts once the app has drawn its
 * screen (or after a short wait), so the app appears whole rather than in pieces.
 */
export function launchFrom(icon: HTMLElement | null, go: () => void, to?: string) {
  if (launching) return;
  const appId = to ? appOf(to) : null;
  // Get the app's frame ready while the animation plays.
  if (appId && hasFrameCode(appId)) frameDocument(appId).catch(() => {});
  if (!icon || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    go();
    return;
  }
  launching = true;
  const r = icon.getBoundingClientRect();
  // The page area: the whole screen on phones, right of the sidebar on large screens.
  const main = document.querySelector('main')?.getBoundingClientRect();
  const left = main && main.width < window.innerWidth ? main.left : 0;
  const width = window.innerWidth - left;
  const height = window.innerHeight;

  const layer = document.createElement('div');
  layer.setAttribute('aria-hidden', 'true');
  Object.assign(layer.style, {
    position: 'fixed',
    left: `${left}px`,
    top: '0px',
    width: `${width}px`,
    height: `${height}px`,
    zIndex: '60',
    pointerEvents: 'none',
    overflow: 'hidden',
    background: 'rgb(var(--bg))',
    willChange: 'clip-path',
  } satisfies Partial<CSSStyleDeclaration>);
  const picture = icon.cloneNode(true) as HTMLElement;
  // The picture starts on the icon and moves to the middle of the page as it grows.
  const fromX = r.left - left;
  const fromY = r.top;
  const toX = (width - r.width) / 2;
  const toY = (height - r.height) / 2;
  Object.assign(picture.style, {
    position: 'absolute',
    left: '0px',
    top: '0px',
    width: `${r.width}px`,
    height: `${r.height}px`,
    margin: '0',
    willChange: 'transform, opacity',
  });
  layer.appendChild(picture);
  document.body.appendChild(layer);

  const radius = r.width * 0.26;
  const inset = (t: number, rt: number, b: number, l: number, round: number) =>
    `inset(${t}px ${rt}px ${b}px ${l}px round ${round}px)`;
  const grow = layer.animate(
    [
      {
        clipPath: inset(
          r.top,
          width - (r.left - left) - r.width,
          height - r.top - r.height,
          r.left - left,
          radius,
        ),
      },
      { clipPath: inset(0, 0, 0, 0, 0) },
    ],
    { duration: 360, easing: EASE, fill: 'forwards' },
  );
  picture.animate(
    [
      { opacity: 1, transform: `translate(${fromX}px, ${fromY}px) scale(1)` },
      {
        opacity: 0.9,
        transform: `translate(${fromX + (toX - fromX) * 0.45}px, ${fromY + (toY - fromY) * 0.45}px) scale(1.5)`,
        offset: 0.3,
      },
      { opacity: 0, transform: `translate(${toX}px, ${toY}px) scale(2.4)` },
    ],
    { duration: 320, easing: 'ease-out', fill: 'forwards' },
  );

  let lifted = false;
  /** The app is on show (or waited for long enough): the layer fades off it. */
  const lift = () => {
    if (lifted) return;
    lifted = true;
    stopWaiting();
    const fade = layer.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 200,
      easing: 'ease-out',
      fill: 'forwards',
    });
    fade.onfinish = () => layer.remove();
    setTimeout(() => layer.remove(), 600);
    launching = false;
  };
  let shown = false;
  const stopWaiting = appId ? onAppShown(appId, () => (shown = true)) : () => {};

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    go();
    // Give the new page a frame to draw; then wait for the app's own screen, briefly.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (shown || !appId) return lift();
        stopWaiting();
        const stop = onAppShown(appId, () => {
          stop();
          lift();
        });
        setTimeout(() => {
          stop();
          lift();
        }, WAIT_FOR_APP);
      }),
    );
  };
  grow.onfinish = finish;
  // Never leave the layer over the page, whatever happens to the animation.
  setTimeout(finish, 520);
  setTimeout(lift, 520 + WAIT_FOR_APP + 300);
}
