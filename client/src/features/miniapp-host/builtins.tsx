import type { IconLook } from './MiniappIcon';

/**
 * The built-in icons, drawn like phone system apps: bold filled shapes, a few clear colours,
 * cut-outs in the icon's own colour (`var(--icon-bg)`).
 */
type GlyphProps = { className?: string; strokeWidth?: string | number };
const cut = { stroke: 'var(--icon-bg)' };

/** A shield with a tick: Review, where apps are approved for the Store. */
function ReviewGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none">
      <path
        d="M12 2.6 4.6 5.4v5.9c0 4.6 3.1 8.6 7.4 10.1 4.3-1.5 7.4-5.5 7.4-10.1V5.4Z"
        fill="currentColor"
      />
      <path
        d="m8.6 12.1 2.4 2.4 4.6-4.8"
        style={cut}
        strokeWidth={2.1}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ClockGlyph({ className }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none">
      <circle cx="12" cy="12" r="9.4" fill="#fff" />
      <path d="M12 6.6V12l3.6 2.2" stroke="#1c1c1e" strokeWidth={2} strokeLinecap="round" />
      <path d="M12 12 8.2 16" stroke="#ff8a1f" strokeWidth={1.4} strokeLinecap="round" />
      <circle cx="12" cy="12" r="1.2" fill="#ff8a1f" />
    </svg>
  );
}

export const REVIEW_ICON: IconLook = {
  glyph: ReviewGlyph,
  background: '#2f8f6b',
  gradient: ['#4fc08f', '#24795a'],
};
export const CLOCK_ICON: IconLook = {
  glyph: ClockGlyph,
  background: '#1c1c1e',
  gradient: ['#3a3a3e', '#141416'],
};
