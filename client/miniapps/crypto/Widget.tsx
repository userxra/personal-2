import { useAppData, useMiniapp } from '@miniapp/sdk';
import {
  coinHolding,
  COINS,
  money,
  priceOf,
  resultOf,
  sum,
  withDefaults,
  type CryptoData,
} from './logic';
import { Profit } from './ui';

/**
 * Home widget: what you hold is worth now, and the profit or loss, at the prices the app last
 * fetched. It never asks CoinMarketCap itself (no credits spent by a widget).
 */
export default function CryptoWidget() {
  const { data: raw, isLoading } = useAppData<CryptoData>();
  const { open } = useMiniapp();
  if (isLoading) return <div className="h-14" />;
  const data = withDefaults(raw);
  const results = COINS.flatMap((c) => {
    const p = priceOf(data, c);
    const h = coinHolding(data, c);
    return p !== null && h.coins > 0 ? [resultOf(h, p, data.fees[c].sellPct)] : [];
  });
  const total = results.length ? sum(results) : null;
  return (
    <button type="button" onClick={open} className="flex w-full items-center gap-4 text-left">
      <div className="min-w-0">
        <p className="font-serif text-[1.75rem] leading-none tabular-nums text-ink">
          {total ? money(total.value, { whole: true }) : '--'}
        </p>
        <p className="mt-1 text-2xs uppercase tracking-wide text-ink-faint">if sold now</p>
      </div>
      <div className="min-w-0 flex-1 text-sm">
        {total ? (
          <Profit r={total} />
        ) : (
          <span className="text-ink-muted">Add your buys to follow them here.</span>
        )}
        {data.prices.at && (
          <span className="block text-xs text-ink-faint">
            Prices of{' '}
            {new Date(data.prices.at).toLocaleTimeString('en-US', {
              hour: 'numeric',
              minute: '2-digit',
            })}
          </span>
        )}
      </div>
    </button>
  );
}
