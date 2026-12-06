import { useCallback, useState } from 'react';
import { RefreshCw, Settings2 } from 'lucide-react';
import { cn, useAppData, useNow, useView } from '@miniapp/sdk';
import { Holdings } from './Holdings';
import {
  ago,
  coinHolding,
  COINS,
  INFO,
  money,
  nameOf,
  priceOf,
  resultOf,
  sum,
  withDefaults,
  type CryptoData,
} from './logic';
import { useLivePrices } from './prices';
import { Settings } from './Settings';
import { CoinDot, Profit, Segmented, Stat } from './ui';
import { WhatIf } from './WhatIf';

type Tab = 'now' | 'whatif' | 'settings';

export default function CryptoApp() {
  const { data: raw, update: rawUpdate, isLoading } = useAppData<CryptoData>();
  // Saved data with anything missing filled in, so older saves keep working.
  const update = useCallback(
    (fn: (d: CryptoData) => CryptoData) => rawUpdate((prev) => fn(withDefaults(prev))),
    [rawUpdate],
  );
  if (isLoading) return <div className="h-64" />;
  return <Loaded data={withDefaults(raw)} update={update} />;
}

function Loaded({
  data,
  update,
}: {
  data: CryptoData;
  update: (fn: (d: CryptoData) => CryptoData) => void;
}) {
  const [tab, setTab] = useState<Tab>(() => (data.apiKey ? 'now' : 'whatif'));
  useView(tab === 'now' ? null : tab);
  const prices = useLivePrices(data, update);
  const now = useNow(30_000);

  return (
    <div className="space-y-6 pb-6">
      <Overview data={data} />

      <PriceStatus data={data} now={now} prices={prices} onSettings={() => setTab('settings')} />

      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Segmented
            label="View"
            value={tab === 'settings' ? ('' as Tab) : tab}
            onChange={setTab}
            options={[
              { value: 'now', label: 'Now' },
              { value: 'whatif', label: 'What if' },
            ]}
          />
        </div>
        <button
          type="button"
          onClick={() => setTab('settings')}
          aria-label="Settings"
          aria-pressed={tab === 'settings'}
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-md',
            tab === 'settings' ? 'bg-surface-2 text-ink' : 'text-ink-muted hover:text-ink',
          )}
        >
          <Settings2 className="h-5 w-5" />
        </button>
      </div>

      <div key={tab} className="page-in-forward">
        {tab === 'now' ? (
          <Holdings data={data} update={update} />
        ) : tab === 'whatif' ? (
          <WhatIf data={data} update={update} />
        ) : (
          <Settings data={data} update={update} />
        )}
      </div>
    </div>
  );
}

/** Your total if you sold everything now, and Bitcoin's price for reference. */
function Overview({ data }: { data: CryptoData }) {
  const results = COINS.flatMap((c) => {
    const p = priceOf(data, c);
    const h = coinHolding(data, c);
    return p !== null && h.coins > 0 ? [resultOf(h, p, data.fees[c].sellPct)] : [];
  });
  const total = results.length ? sum(results) : null;
  const btc = priceOf(data, 'btc');
  return (
    <section className="rounded-lg border border-line bg-surface p-4">
      {total ? (
        <>
          <p className="text-2xs uppercase tracking-[0.1em] text-ink-faint">If you sold all now</p>
          <p className="mt-1 font-serif text-[2.25rem] leading-none tabular-nums text-ink">
            {money(total.value)}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Stat label="Paid, with fees">{money(total.cost)}</Stat>
            <Stat label="Profit / loss">
              <Profit r={total} />
            </Stat>
          </div>
        </>
      ) : (
        <p className="text-sm text-ink-muted">
          Add what you bought under <span className="text-ink">Now</span>, or try amounts under{' '}
          <span className="text-ink">What if</span>.
        </p>
      )}
      <div className="mt-4 flex items-center gap-2 border-t border-line/70 pt-3 text-sm">
        <CoinDot color={INFO.btc.color} />
        <span className="text-ink">{nameOf(data, 'btc')}</span>
        <span className="text-xs text-ink-faint">for reference</span>
        <span className="ml-auto tabular-nums text-ink">{money(btc)}</span>
      </div>
    </section>
  );
}

function PriceStatus({
  data,
  now,
  prices,
  onSettings,
}: {
  data: CryptoData;
  now: Date;
  prices: ReturnType<typeof useLivePrices>;
  onSettings: () => void;
}) {
  if (prices.denied)
    return (
      <p className="text-sm text-ink-muted">
        Live prices need “Use the internet”, which this app wasn’t granted in Review. The calculator
        works with prices you type.
      </p>
    );
  if (!data.apiKey)
    return (
      <p className="text-sm text-ink-muted">
        For live prices, add your CoinMarketCap API key in{' '}
        <button type="button" onClick={onSettings} className="text-accent hover:underline">
          Settings
        </button>
        . The calculator works without it.
      </p>
    );
  return (
    <div className="text-sm">
      <div className="flex items-center gap-2 text-ink-muted">
        <span>
          Prices {ago(data.prices.at, now)}
          {prices.autoStopped && ' (refreshing by hand only this month)'}
        </span>
        <button
          type="button"
          onClick={() => void prices.refresh()}
          disabled={!prices.canRefresh}
          className="ml-auto inline-flex h-9 items-center gap-1.5 rounded px-2 text-accent hover:bg-surface-2 disabled:text-ink-faint disabled:hover:bg-transparent"
        >
          <RefreshCw className={cn('h-4 w-4', prices.busy && 'animate-spin')} />
          {prices.busy ? 'Refreshing' : 'Refresh'}
        </button>
      </div>
      {data.prices.error && <p className="mt-1 text-bad">{data.prices.error}</p>}
    </div>
  );
}
