/** A small photo: sky, sun and two hills, in colour on a white icon. */
export function WallpaperGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className}>
      <defs>
        <clipPath id="wp-glyph-frame">
          <rect x="2" y="3.5" width="20" height="17" rx="4" />
        </clipPath>
      </defs>
      <g clipPath="url(#wp-glyph-frame)">
        <rect x="2" y="3.5" width="20" height="17" fill="#5aaeff" />
        <circle cx="16.4" cy="8.6" r="2.3" fill="#ffc83d" />
        <path d="M2 16.5 8.5 10.4l7 7.6V21H2Z" fill="#2fbf71" />
        <path d="m10.5 21 5.6-6.2a1.3 1.3 0 0 1 1.9 0L22 19.2V21Z" fill="#14995a" />
      </g>
    </svg>
  );
}
