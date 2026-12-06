import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '@miniapp/sdk';
import { parseNumber, pct, signedMoney, type Result } from './logic';

/** Green for a profit, red for a loss, quiet for nothing. */
export const toneOf = (n: number | null | undefined) =>
  !n || Math.abs(n) < 0.005 ? 'text-ink-muted' : n > 0 ? 'text-ok' : 'text-bad';

/** "+$120.00 (+12.0%)" in its colour. */
export function Profit({ r, className }: { r: Result; className?: string }) {
  return (
    <span className={cn('tabular-nums', toneOf(r.profit), className)}>
      {signedMoney(r.profit)}
      {r.pct !== null && <span className="ml-1 text-[0.85em] opacity-90">({pct(r.pct)})</span>}
    </span>
  );
}

/** A label above a value, as on the site's cards. */
export function Stat({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <p className="text-2xs uppercase tracking-[0.1em] text-ink-faint">{label}</p>
      <p className="mt-0.5 break-words text-sm tabular-nums text-ink">{children}</p>
    </div>
  );
}

/**
 * A number typed in: decimal keyboard on phones, a comma or a point for decimals. It reports
 * the number (null when empty or not a number) on every change, and follows `value` from outside
 * unless it is being typed in.
 */
export function NumberField({
  label,
  value,
  onChange,
  placeholder,
  prefix,
  suffix,
  className,
  autoFocus,
}: {
  label: string;
  value: number | null;
  onChange: (n: number | null) => void;
  placeholder?: string;
  prefix?: string;
  suffix?: string;
  className?: string;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState(value === null ? '' : String(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(value === null ? '' : String(value));
  }, [value, focused]);
  const bad = text.trim() !== '' && parseNumber(text) === null;
  return (
    <label className={cn('block min-w-0', className)}>
      <span className="text-xs text-ink-muted">{label}</span>
      <span
        className={cn(
          'mt-1 flex h-11 items-center gap-1 rounded border bg-surface px-3 focus-within:border-accent sm:h-10',
          bad ? 'border-bad' : 'border-line-strong',
        )}
      >
        {prefix && <span className="text-sm text-ink-faint">{prefix}</span>}
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          autoFocus={autoFocus}
          value={text}
          placeholder={placeholder}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            setText(e.target.value);
            onChange(parseNumber(e.target.value));
          }}
          className="min-w-0 flex-1 bg-transparent text-[0.9375rem] tabular-nums text-ink outline-none placeholder:text-ink-faint"
        />
        {suffix && <span className="text-sm text-ink-faint">{suffix}</span>}
      </span>
    </label>
  );
}

/** A row of choices, one picked (the site's segmented control). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex rounded-md bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-9 flex-1 rounded px-3 text-sm transition-colors',
            o.value === value
              ? 'bg-raised font-medium text-ink shadow-[0_1px_2px_rgb(0_0_0/0.2)]'
              : 'text-ink-muted hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A coin's small round mark in its colour. */
export function CoinDot({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('inline-block h-2.5 w-2.5 shrink-0 rounded-full', className)}
      style={{ background: color }}
    />
  );
}
