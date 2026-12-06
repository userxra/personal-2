/** A shopping bag, cut out in the icon's own colour. */
export function StoreGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none">
      <path
        d="M8.4 8.3V7a3.6 3.6 0 0 1 7.2 0v1.3"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
      />
      <path
        d="M4.8 9c0-.6.5-1.1 1.1-1.1h12.2c.6 0 1.1.5 1.1 1.1l-.8 10.3a2.2 2.2 0 0 1-2.2 2H7.8a2.2 2.2 0 0 1-2.2-2Z"
        fill="currentColor"
      />
      <path
        d="M9.2 12.4a2.8 2.8 0 0 0 5.6 0"
        stroke="var(--icon-bg)"
        strokeWidth={2}
        strokeLinecap="round"
      />
    </svg>
  );
}
