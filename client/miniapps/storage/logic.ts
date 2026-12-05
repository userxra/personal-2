/** Storage: sums and shares. Pure, no React. */

/** Percent of `of` (0 to 100), at least a sliver for anything above zero. */
export function share(part: number, of: number): number {
  if (!of || !part) return 0;
  return Math.min(100, Math.max(1.5, (part / of) * 100));
}

/** Colour of a meter: amber from 90% of its limit. */
export const meterTone = (part: number, of: number) =>
  of && part / of >= 0.9 ? 'bg-warn' : 'bg-managed';

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
