import { useId, useState } from 'react';
import { cn } from '@miniapp/sdk';
import {
  basketAt,
  breakEven,
  coinHolding,
  coins,
  COINS,
  INFO,
  money,
  nameOf,
  pct,
  planHolding,
  priceOf,
  resultOf,
  signedMoney,
  sum,
  type Basket,
  type CoinKey,
  type CryptoData,
  type Holding,
  type Plan,
  type Result,
} from './logic';
import { CoinDot, NumberField, Profit, Segmented, Stat, toneOf } from './ui';

type Update = (fn: (d: CryptoData) => CryptoData) => void;

/** Each coin as planned (or as held), and where it starts from. */
interface Line {
  coin: CoinKey;
  holding: Holding | null;
  /** The price the "all together" moves start from: live, else what it was bought at. */
  base: number | null;
  plan: Plan;
}

/**
 * What if: put money in each coin (or start from what you hold), name a price it could reach,
 * and see the result after fees; then move every coin together and watch the total.
 */
export function WhatIf({ data, update }: { data: CryptoData; update: Update }) {
  const setPlan = (c: CoinKey, patch: Partial<Plan>) =>
    update((d) => ({ ...d, plans: { ...d.plans, [c]: { ...d.plans[c], ...patch } } }));

  const lines: Line[] = COINS.map((c) => {
    const plan = data.plans[c];
    const live = priceOf(data, c);
    const holding = data.fromHoldings
      ? coinHolding(data, c)
      : planHolding(plan, plan.entry ?? live, data.fees[c]);
    const usable = holding && holding.coins > 0 ? holding : null;
    return {
      coin: c,
      holding: usable,
      base: live ?? (data.fromHoldings ? usable?.average : plan.entry) ?? null,
      plan,
    };
  });
  const atTargets = lines.flatMap((l) =>
    l.holding && l.plan.target
      ? [resultOf(l.holding, l.plan.target, data.fees[l.coin].sellPct)]
      : [],
  );

  return (
    <div className="space-y-8">
      <Segmented
        label="Start from"
        value={data.fromHoldings ? 'held' : 'typed'}
        onChange={(v) => update((d) => ({ ...d, fromHoldings: v === 'held' }))}
        options={[
          { value: 'typed', label: 'Amounts I type' },
          { value: 'held', label: 'What I hold' },
        ]}
      />

      <div className="space-y-6">
        {lines.map((l) => (
          <CoinPlan key={l.coin} line={l} data={data} onPlan={(patch) => setPlan(l.coin, patch)} />
        ))}
      </div>

      {atTargets.length > 0 && (
        <section className="rounded-md border border-line bg-surface p-4">
          <p className="section-label mb-3">At your prices</p>
          <TotalLine r={sum(atTargets)} />
        </section>
      )}

      <Together lines={lines} data={data} />
    </div>
  );
}

function TotalLine({ r }: { r: Result }) {
  return (
    <div className="grid grid-cols-3 gap-3">
      <Stat label="In, with fees">{money(r.cost)}</Stat>
      <Stat label="Out, after fees">{money(r.value)}</Stat>
      <Stat label="Profit / loss">
        <Profit r={r} />
      </Stat>
    </div>
  );
}

function CoinPlan({
  line,
  data,
  onPlan,
}: {
  line: Line;
  data: CryptoData;
  onPlan: (patch: Partial<Plan>) => void;
}) {
  const { coin, holding, plan } = line;
  const live = priceOf(data, coin);
  const fees = data.fees[coin];
  const r = holding && plan.target ? resultOf(holding, plan.target, fees.sellPct) : null;
  const sym = INFO[coin].symbol;
  return (
    <section aria-label={nameOf(data, coin)}>
      <div className="flex items-baseline gap-2 border-b border-line pb-2">
        <CoinDot color={INFO[coin].color} className="self-center" />
        <h2 className="font-serif text-xl text-ink">{nameOf(data, coin)}</h2>
        <span className="ml-auto text-sm tabular-nums text-ink-muted">now {money(live)}</span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {data.fromHoldings ? (
          <div className="col-span-1 sm:col-span-2">
            <p className="text-xs text-ink-muted">You hold</p>
            <p className="mt-1 flex h-11 items-center text-sm tabular-nums text-ink sm:h-10">
              {holding
                ? `${coins(holding.coins)} ${sym}, paid ${money(holding.cost)}`
                : `No ${sym} yet`}
            </p>
          </div>
        ) : (
          <>
            <NumberField
              label="Put in"
              prefix="$"
              value={plan.invest}
              onChange={(invest) => onPlan({ invest })}
              placeholder="amount"
            />
            <NumberField
              label="Buy at"
              prefix="$"
              value={plan.entry}
              onChange={(entry) => onPlan({ entry })}
              placeholder={live ? String(Number(live.toPrecision(live >= 1 ? 6 : 4))) : 'price'}
            />
          </>
        )}
        <NumberField
          label="Could reach"
          prefix="$"
          value={plan.target}
          onChange={(target) => onPlan({ target })}
          placeholder="price"
          className={data.fromHoldings ? '' : 'col-span-2 sm:col-span-1'}
        />
      </div>
      {holding && (
        <p className="mt-2 text-xs text-ink-faint">
          {!data.fromHoldings && `${coins(holding.coins)} ${sym} after the ${fees.buyPct}% fee. `}
          Selling costs {fees.sellPct}%.
        </p>
      )}
      {r && (
        <div className="mt-3 grid grid-cols-3 gap-3">
          <Stat label="Out, after fees">{money(r.value)}</Stat>
          <Stat label="Profit / loss" className="col-span-2">
            <Profit r={r} />
          </Stat>
        </div>
      )}
    </section>
  );
}

const STEPS = [-0.5, -0.25, -0.1, 0.1, 0.25, 0.5, 1, 2];

/** Every coin up or down by the same share at once, from today's prices. */
function Together({ lines, data }: { lines: Line[]; data: CryptoData }) {
  const [move, setMove] = useState(0.25);
  const items: Basket[] = lines.flatMap((l) =>
    l.holding && l.base
      ? [{ coin: l.coin, holding: l.holding, base: l.base, sellPct: data.fees[l.coin].sellPct }]
      : [],
  );
  if (!items.length)
    return (
      <section>
        <p className="section-label mb-3">All together</p>
        <p className="text-sm text-ink-muted">
          {data.fromHoldings
            ? 'Add a buy under Now to see how your total moves.'
            : 'Put an amount in a coin above to see how your total moves.'}
        </p>
      </section>
    );
  const r = basketAt(items, move);
  const even = breakEven(items);
  return (
    <section>
      <p className="section-label mb-3">All together</p>
      <p className="text-sm text-ink-muted">
        Every coin {move >= 0 ? 'up' : 'down'}{' '}
        <span className="tabular-nums text-ink">{Math.abs(Math.round(move * 100))}%</span> from{' '}
        {lines.every((l) => priceOf(data, l.coin) !== null) ? 'today’s prices' : 'the prices above'}
        :
      </p>
      <p className={cn('mt-1 font-serif text-[2rem] leading-tight tabular-nums', toneOf(r.profit))}>
        {signedMoney(r.profit)}
      </p>
      <p className="text-sm tabular-nums text-ink-muted">
        {money(r.value)} out for {money(r.cost)} in ({pct(r.pct)})
      </p>
      <input
        type="range"
        min={-90}
        max={300}
        step={1}
        value={Math.round(move * 100)}
        onChange={(e) => setMove(Number(e.target.value) / 100)}
        aria-label="How much every coin moves, in percent"
        className="mt-4 w-full accent-[rgb(var(--accent))]"
      />
      <div className="mt-1 flex justify-between text-2xs tabular-nums text-ink-faint">
        <span>-90%</span>
        <span>0</span>
        <span>+300%</span>
      </div>
      <Chart items={items} move={move} even={even} />
      {even !== null && (
        <p className="mt-2 text-xs text-ink-muted">
          You break even, fees included, when everything is {pct(even)} from{' '}
          {lines.every((l) => priceOf(data, l.coin) !== null) ? 'today' : 'these prices'}.
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-1.5">
        {STEPS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setMove(s)}
            className={cn(
              'h-8 rounded-full border px-3 text-xs tabular-nums',
              Math.abs(move - s) < 0.001
                ? 'border-accent bg-accent/10 text-ink'
                : 'border-line text-ink-muted hover:text-ink',
            )}
          >
            {pct(s)}
          </button>
        ))}
      </div>
      <ul className="mt-4 divide-y divide-line/60 rounded-md border border-line">
        {items.map((i) => {
          const one = resultOf(i.holding, i.base * (1 + move), i.sellPct);
          return (
            <li key={i.coin} className="flex items-center gap-2 px-3 py-2 text-sm">
              <CoinDot color={INFO[i.coin].color} />
              <span className="text-ink">{nameOf(data, i.coin)}</span>
              <span className="ml-auto tabular-nums text-ink-muted">
                {money(i.base * (1 + move))}
              </span>
              <Profit r={one} className="w-[7.5rem] text-right" />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The total's profit or loss across moves of -90% to +300%, with today and break-even marked. */
function Chart({ items, move, even }: { items: Basket[]; move: number; even: number | null }) {
  const id = useId().replace(/:/g, '');
  const W = 320;
  const H = 140;
  const from = -0.9;
  const to = 3;
  const lo = basketAt(items, from).profit;
  const hi = basketAt(items, to).profit;
  const top = Math.max(hi, 0);
  const bottom = Math.min(lo, 0);
  const x = (m: number) => ((m - from) / (to - from)) * W;
  const y = (p: number) => (top === bottom ? H / 2 : ((top - p) / (top - bottom)) * (H - 16) + 8);
  const zero = y(0);
  const here = basketAt(items, move).profit;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mt-4 h-auto w-full"
      role="img"
      aria-label={`Profit or loss from ${signedMoney(lo)} at -90% to ${signedMoney(hi)} at +300%`}
    >
      <defs>
        <clipPath id={`${id}up`}>
          <rect x="0" y="0" width={W} height={zero} />
        </clipPath>
        <clipPath id={`${id}down`}>
          <rect x="0" y={zero} width={W} height={H - zero} />
        </clipPath>
      </defs>
      <line x1="0" x2={W} y1={zero} y2={zero} className="stroke-line" strokeWidth="1" />
      <line x1={x(0)} x2={x(0)} y1="0" y2={H} className="stroke-line" strokeDasharray="2 3" />
      {/* A straight line: the result moves in step with the prices. Green above zero, red below. */}
      {(['up', 'down'] as const).map((part) => (
        <line
          key={part}
          x1={x(from)}
          y1={y(lo)}
          x2={x(to)}
          y2={y(hi)}
          clipPath={`url(#${id}${part})`}
          className={part === 'up' ? 'stroke-ok' : 'stroke-bad'}
          strokeWidth="2"
          strokeLinecap="round"
        />
      ))}
      {even !== null && even >= from && even <= to && (
        <circle cx={x(even)} cy={zero} r="3" className="fill-ink-muted" />
      )}
      <circle
        cx={x(move)}
        cy={y(here)}
        r="5"
        className={cn(here >= 0 ? 'fill-ok' : 'fill-bad', 'stroke-bg')}
        strokeWidth="2"
      />
      <text x="2" y={H - 2} className="fill-ink-faint text-[9px]">
        -90%
      </text>
      <text x={x(0) + 3} y={H - 2} className="fill-ink-faint text-[9px]">
        0%
      </text>
      <text x={W - 2} y={H - 2} textAnchor="end" className="fill-ink-faint text-[9px]">
        +300%
      </text>
    </svg>
  );
}
