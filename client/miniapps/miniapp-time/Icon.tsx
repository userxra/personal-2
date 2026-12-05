/**
 * The app icon: a stopwatch, filled white, its hand and marks cut out in the icon's colour.
 */
export function TimeGlyph({ className }: { className?: string; strokeWidth?: string | number }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor">
      <rect x="9.6" y="1.6" width="4.8" height="2.6" rx="1.2" />
      <rect x="17.4" y="4.6" width="2.6" height="3.4" rx="1.2" transform="rotate(45 18.7 6.3)" />
      <circle cx="12" cy="13.6" r="8.6" />
      <path d="M12 13.6V8.2a5.4 5.4 0 0 1 4.7 2.7Z" fill="var(--icon-bg)" />
      <circle cx="12" cy="13.6" r="1.5" fill="var(--icon-bg)" />
    </svg>
  );
}
