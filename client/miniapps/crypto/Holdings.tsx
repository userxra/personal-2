import { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { Button, cn, dayKey, useBackToClose, useConfirm, useToast } from '@miniapp/sdk';
import {
  coinHolding,
  coins,
  COINS,
  costOf,
  holdingOf,
  INFO,
  money,
  nameOf,
  newId,
  priceOf,
  resultOf,
  type Buy,
  type CoinKey,
  type CryptoData,
  type Position,
} from './logic';
import { CoinDot, NumberField, Profit, Segmented, Stat } from './ui';

type Update = (fn: (d: CryptoData) => CryptoData) => void;

/** What you hold: each coin's positions and their buys, valued at the live price. */
export function Holdings({ data, update }: { data: CryptoData; update: Update }) {
  return (
    <div className="space-y-8">
      {COINS.map((c) => (
        <CoinSection key={c} coin={c} data={data} update={update} />
      ))}
    </div>
  );
}

function CoinSection({ coin, data, update }: { coin: CoinKey; data: CryptoData; update: Update }) {
  const price = priceOf(data, coin);
  const h = coinHolding(data, coin);
  const r = price !== null ? resultOf(h, price, data.fees[coin].sellPct) : null;
  const positions = data.positions[coin];
  const addPosition = () =>
    update((d) => ({
      ...d,
      positions: {
        ...d.positions,
        [coin]: [
          ...d.positions[coin],
          { id: newId(), name: `Position ${d.positions[coin].length + 1}`, buys: [] },
        ],
      },
    }));

  return (
    <section aria-label={nameOf(data, coin)}>
      <div className="flex items-baseline gap-2 border-b border-line pb-2">
        <CoinDot color={INFO[coin].color} className="self-center" />
        <h2 className="font-serif text-xl text-ink">{nameOf(data, coin)}</h2>
        <span className="text-xs text-ink-faint">{INFO[coin].symbol}</span>
        <span className="ml-auto text-sm tabular-nums text-ink-muted">{money(price)}</span>
      </div>

      {h.coins > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          <Stat label="Holding">
            {coins(h.coins)} {INFO[coin].symbol}
          </Stat>
          <Stat label="Paid, with fees">{money(h.cost)}</Stat>
          <Stat label="If sold now">{r ? money(r.value) : '--'}</Stat>
          <Stat label="Profit / loss">{r ? <Profit r={r} /> : '--'}</Stat>
        </div>
      )}

      <div className="mt-3 space-y-3">
        {positions.map((p) => (
          <PositionCard key={p.id} coin={coin} position={p} data={data} update={update} />
        ))}
      </div>

      <div className="mt-3">
        {positions.length === 0 ? (
          <button
            type="button"
            onClick={addPosition}
            className="flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-line-strong py-3 text-sm text-ink-muted hover:text-ink"
          >
            <Plus className="h-4 w-4" /> Add your first {INFO[coin].symbol} position
          </button>
        ) : (
          <Button size="sm" variant="ghost" onClick={addPosition}>
            <Plus className="mr-1 h-4 w-4" /> New position
          </Button>
        )}
      </div>
    </section>
  );
}

function PositionCard({
  coin,
  position,
  data,
  update,
}: {
  coin: CoinKey;
  position: Position;
  data: CryptoData;
  update: Update;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState(position.name);
  const price = priceOf(data, coin);
  const h = holdingOf(position.buys);
  const r = price !== null && h.coins > 0 ? resultOf(h, price, data.fees[coin].sellPct) : null;
  const buys = [...position.buys].sort((a, b) => b.date.localeCompare(a.date));

  const change = (fn: (p: Position) => Position | null) =>
    update((d) => ({
      ...d,
      positions: {
        ...d.positions,
        [coin]: d.positions[coin].flatMap((p) => {
          if (p.id !== position.id) return [p];
          const next = fn(p);
          return next ? [next] : [];
        }),
      },
    }));

  const removeBuy = (b: Buy) => {
    change((p) => ({ ...p, buys: p.buys.filter((x) => x.id !== b.id) }));
    toast({
      message: 'Buy deleted',
      action: {
        label: 'Undo',
        onClick: () => change((p) => ({ ...p, buys: [...p.buys, b] })),
      },
    });
  };
  const removePosition = async () => {
    if (
      position.buys.length &&
      !(await confirm({
        title: `Delete ${position.name}?`,
        message: `Its ${position.buys.length} ${position.buys.length === 1 ? 'buy goes' : 'buys go'} too.`,
        confirmLabel: 'Delete',
        danger: true,
      }))
    )
      return;
    change(() => null);
  };

  return (
    <div className="rounded-md border border-line bg-surface">
      <div className="flex items-center gap-2 px-3 pt-2.5">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            const n = name.trim().slice(0, 40) || position.name;
            setName(n);
            if (n !== position.name) change((p) => ({ ...p, name: n }));
          }}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          aria-label="Position name"
          className="min-w-0 flex-1 bg-transparent text-sm font-medium text-ink outline-none"
        />
        <button
          type="button"
          onClick={() => void removePosition()}
          aria-label={`Delete ${position.name}`}
          className="touch-target rounded p-1 text-ink-faint hover:text-bad"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {h.coins > 0 && (
        <div className="grid grid-cols-3 gap-3 px-3 pt-2">
          <Stat label="Coins">{coins(h.coins)}</Stat>
          <Stat label="Avg. cost">{money(h.average)}</Stat>
          <Stat label="Now">{r ? <Profit r={r} /> : '--'}</Stat>
        </div>
      )}

      {buys.length > 0 && (
        <ul className="mt-2 divide-y divide-line/60 border-t border-line/60">
          {buys.map((b) => (
            <li key={b.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="w-[5.5rem] shrink-0 text-xs tabular-nums text-ink-faint">
                {new Date(`${b.date}T12:00:00`).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </span>
              <span className="min-w-0 flex-1 tabular-nums text-ink">
                {coins(b.amount)} <span className="text-ink-faint">at</span> {money(b.price)}
                <span className="block text-xs text-ink-faint">
                  {money(costOf(b))} with {b.feePct}% fee
                </span>
              </span>
              <button
                type="button"
                onClick={() => removeBuy(b)}
                aria-label="Delete this buy"
                className="touch-target rounded p-1 text-ink-faint hover:text-bad"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="border-t border-line/60 p-2">
        {adding ? (
          <BuyForm
            coin={coin}
            data={data}
            onCancel={() => setAdding(false)}
            onSave={(b) => {
              change((p) => ({ ...p, buys: [...p.buys, b] }));
              setAdding(false);
            }}
          />
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
            <Plus className="mr-1 h-4 w-4" /> Add a buy
          </Button>
        )}
      </div>
    </div>
  );
}

/** A buy: when, at what price, and either the coins received or the dollars spent. */
function BuyForm({
  coin,
  data,
  onSave,
  onCancel,
}: {
  coin: CoinKey;
  data: CryptoData;
  onSave: (b: Buy) => void;
  onCancel: () => void;
}) {
  // Back closes the form, not the app.
  useBackToClose(true, onCancel);
  const [date, setDate] = useState(dayKey());
  const [price, setPrice] = useState<number | null>(priceOf(data, coin));
  const [by, setBy] = useState<'usd' | 'coins'>('usd');
  const [qty, setQty] = useState<number | null>(null);
  const [fee, setFee] = useState<number | null>(data.fees[coin].buyPct);
  const feePct = fee ?? 0;
  // Spent in dollars: the fee comes out of it, so fewer coins arrive.
  const amount =
    qty && price && qty > 0 && price > 0
      ? by === 'coins'
        ? qty
        : qty / (price * (1 + feePct / 100))
      : null;
  const valid = !!amount && amount > 0 && !!price && price > 0 && feePct >= 0 && feePct < 50;

  const save = () => {
    if (valid) onSave({ id: newId(), date, amount: amount!, price: price!, feePct });
  };
  // No <form>: the app's frame may not submit forms. Enter in a field adds the buy.
  return (
    <div
      className="space-y-3 p-1"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') save();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <label className="block min-w-0">
          <span className="text-xs text-ink-muted">Date</span>
          <input
            type="date"
            value={date}
            max={dayKey()}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="mt-1 h-11 w-full rounded border border-line-strong bg-surface px-3 text-[0.9375rem] text-ink outline-none focus:border-accent sm:h-10"
          />
        </label>
        <NumberField label="Price per coin" prefix="$" value={price} onChange={setPrice} />
      </div>
      <Segmented
        label="Enter the buy as"
        value={by}
        onChange={(v) => {
          setBy(v);
          setQty(null);
        }}
        options={[
          { value: 'usd', label: 'Dollars spent' },
          { value: 'coins', label: `${INFO[coin].symbol} received` },
        ]}
      />
      <div className="grid grid-cols-2 gap-3">
        <NumberField
          label={by === 'usd' ? 'Spent, fee included' : 'Coins received'}
          prefix={by === 'usd' ? '$' : undefined}
          suffix={by === 'coins' ? INFO[coin].symbol : undefined}
          value={qty}
          onChange={setQty}
          autoFocus
        />
        <NumberField label="Buy fee" suffix="%" value={fee} onChange={setFee} />
      </div>
      <p className={cn('text-xs text-ink-muted', !amount && 'invisible')}>
        {amount !== null &&
          price !== null &&
          `${coins(amount)} ${INFO[coin].symbol}, ${money(amount * price * (1 + feePct / 100))} with the fee.`}
      </p>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" variant="primary" onClick={save} disabled={!valid}>
          Add buy
        </Button>
      </div>
    </div>
  );
}
