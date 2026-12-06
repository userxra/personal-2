import type { MiniappIconImage } from '@miniapp/sdk';

/** Another app's icon, small: its colour and picture on a rounded square. */
export function AppIcon({ icon, size = 32 }: { icon: MiniappIconImage | null; size?: number }) {
  if (!icon)
    return (
      <span
        aria-hidden
        className="inline-block shrink-0 rounded-[8px] bg-surface-2"
        style={{ width: size, height: size }}
      />
    );
  const background = icon.gradient
    ? `linear-gradient(135deg, ${icon.gradient[0]}, ${icon.gradient[1]})`
    : icon.background;
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[8px]"
      style={{ width: size, height: size, background }}
    >
      <img alt="" src={icon.image} className={icon.fill ? 'h-full w-full' : 'h-[62%] w-[62%]'} />
    </span>
  );
}
