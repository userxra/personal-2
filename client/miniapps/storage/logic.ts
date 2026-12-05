/** Storage: labels and sums. Pure, no React. */

export const AREAS: Record<'documents' | 'entries' | 'miniapps', { label: string; bar: string }> = {
  documents: { label: 'Your files', bar: 'bg-accent' },
  entries: { label: 'Entry attachments', bar: 'bg-chart-2' },
  miniapps: { label: 'Miniapps', bar: 'bg-managed' },
};

export const KIND_LABEL = { journal: 'Journal', writing: 'Writing', note: 'Ideas' } as const;

/** Percent of `of` (0 to 100), at least a sliver for anything above zero. */
export function share(part: number, of: number): number {
  if (!of || !part) return 0;
  return Math.min(100, Math.max(1.5, (part / of) * 100));
}
