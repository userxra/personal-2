import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Button, SectionLabel, useToast } from '@miniapp/sdk';
import {
  AUTO_STOP_AT,
  cmcIdOf,
  COINS,
  creditsThisMonth,
  INFO,
  MONTHLY_CREDITS,
  nameOf,
  type CoinKey,
  type CryptoData,
  type Fees,
  type PriceKey,
} from './logic';
import { CoinDot, NumberField } from './ui';

type Update = (fn: (d: CryptoData) => CryptoData) => void;

/** The API key, fees per coin, CoinMarketCap ids, and the credits used this month. */
export function Settings({ data, update }: { data: CryptoData; update: Update }) {
  const toast = useToast();
  const [key, setKey] = useState(data.apiKey);
  const [shown, setShown] = useState(false);
  const used = creditsThisMonth(data);
  const saveKey = () => {
    const k = key.trim();
    update((d) => ({ ...d, apiKey: k, prices: { ...d.prices, error: null } }));
    toast({ message: k ? 'Key saved. Fetching prices…' : 'Key removed' });
  };
  const setFee = (c: CoinKey, patch: Partial<Fees>) =>
    update((d) => ({ ...d, fees: { ...d.fees, [c]: { ...d.fees[c], ...patch } } }));
  const setId = (k: PriceKey, id: number | null) =>
    update((d) => {
      const ids = { ...d.ids };
      if (id && Number.isInteger(id) && id > 0 && id !== INFO[k].cmcId) ids[k] = id;
      else delete ids[k];
      // Other ids: try them in one call again; the old prices no longer match.
      return { ...d, ids, onePerCall: false, prices: { ...d.prices, at: null } };
    });

  return (
    <div className="space-y-10">
      <section>
        <SectionLabel>CoinMarketCap</SectionLabel>
        {/* No <form>: the app's frame may not submit forms. Enter saves too. */}
        <div
          className="space-y-2"
          onKeyDown={(e) => e.key === 'Enter' && key.trim() !== data.apiKey && saveKey()}
        >
          <label className="block">
            <span className="text-xs text-ink-muted">API key</span>
            <span className="mt-1 flex h-11 items-center gap-1 rounded border border-line-strong bg-surface pl-3 focus-within:border-accent sm:h-10">
              <input
                type={shown ? 'text' : 'password'}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                placeholder="Paste your key"
                className="min-w-0 flex-1 bg-transparent font-mono text-sm text-ink outline-none placeholder:font-sans placeholder:text-ink-faint"
              />
              <button
                type="button"
                onClick={() => setShown((v) => !v)}
                aria-label={shown ? 'Hide the key' : 'Show the key'}
                className="flex h-full w-10 items-center justify-center text-ink-faint hover:text-ink"
              >
                {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </span>
          </label>
          <div className="flex items-center gap-3">
            <Button
              size="sm"
              variant="primary"
              onClick={saveKey}
              disabled={key.trim() === data.apiKey}
            >
              Save key
            </Button>
            <span className="text-xs text-ink-faint">
              Kept in this app’s data, and sent only to CoinMarketCap.
            </span>
          </div>
        </div>

        <div className="mt-5 rounded-md border border-line p-3">
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-ink">Credits this month</span>
            <span className="tabular-nums text-ink">
              {used.toLocaleString('en-US')}{' '}
              <span className="text-ink-faint">of {MONTHLY_CREDITS.toLocaleString('en-US')}</span>
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div
              className={used >= AUTO_STOP_AT ? 'h-full bg-warn' : 'h-full bg-accent'}
              style={{ width: `${Math.min(100, (used / MONTHLY_CREDITS) * 100)}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            {data.onePerCall
              ? 'CoinMarketCap answers one coin per call here, so prices refresh every 15 minutes while the app is open (4 credits each time).'
              : 'All coins come in one call (1 credit), at most every 5 minutes while the app is open, and are shared by your devices.'}{' '}
            Past {AUTO_STOP_AT.toLocaleString('en-US')} credits, prices refresh only when you tap
            Refresh. Counted for this app only, not other uses of your key.
          </p>
        </div>
      </section>

      <section>
        <SectionLabel>Fees</SectionLabel>
        <p className="mb-3 text-sm text-ink-muted">
          What your exchange takes, as a share of each trade. A new buy starts with the buy fee;
          selling takes the sell fee off what you would get.
        </p>
        <div className="space-y-4">
          {COINS.map((c) => (
            <div key={c} className="grid grid-cols-[6.5rem_1fr_1fr] items-end gap-3">
              <p className="flex h-11 items-center gap-2 text-sm text-ink sm:h-10">
                <CoinDot color={INFO[c].color} />
                {INFO[c].symbol}
              </p>
              <NumberField
                label="Buy"
                suffix="%"
                value={data.fees[c].buyPct}
                onChange={(n) => n !== null && n >= 0 && n < 50 && setFee(c, { buyPct: n })}
              />
              <NumberField
                label="Sell"
                suffix="%"
                value={data.fees[c].sellPct}
                onChange={(n) => n !== null && n >= 0 && n < 50 && setFee(c, { sellPct: n })}
              />
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionLabel>Coins on CoinMarketCap</SectionLabel>
        <p className="mb-3 text-sm text-ink-muted">
          Each coin is looked up by its CoinMarketCap id. The name CoinMarketCap gives back is shown
          beside it, so you can check it is the right coin; if one is wrong, put in the right id
          (CoinMarketCap’s API documentation lists every coin’s id).
        </p>
        <ul className="divide-y divide-line/60 rounded-md border border-line">
          {(['btc', ...COINS] as PriceKey[]).map((k) => (
            <li key={k} className="flex items-end gap-3 px-3 py-2">
              <div className="min-w-0 flex-1 pb-2.5 text-sm">
                <span className="text-ink">{INFO[k].symbol}</span>{' '}
                <span className="text-ink-muted">
                  {data.prices.quotes[k]
                    ? `CoinMarketCap says: ${nameOf(data, k)}`
                    : 'not fetched yet'}
                </span>
              </div>
              <IdField value={cmcIdOf(data, k)} onSave={(n) => setId(k, n)} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** A CoinMarketCap id, saved when the field is left (not on every digit: each id is a lookup). */
function IdField({ value, onSave }: { value: number; onSave: (n: number | null) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Number(text.trim());
    if (Number.isInteger(n) && n > 0 && n !== value) onSave(n);
    else setText(String(value));
  };
  return (
    <label className="block w-28">
      <span className="text-xs text-ink-muted">Id</span>
      <input
        type="text"
        inputMode="numeric"
        value={text}
        onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 9))}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        className="mt-1 h-11 w-full rounded border border-line-strong bg-surface px-3 text-[0.9375rem] tabular-nums text-ink outline-none focus:border-accent sm:h-10"
      />
    </label>
  );
}
