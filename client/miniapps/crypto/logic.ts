/**
 * Crypto: the data, the money math and reading CoinMarketCap's answers. Everything is in USD;
 * fees are percentages, taken when buying (on top of what the coins cost) and when selling (off
 * what the coins bring).
 */

/** The coins you hold or plan for. Bitcoin is shown read-only (`BTC`). */
export const COINS = ['ltc', 'sol', 'ton'] as const;
export type CoinKey = (typeof COINS)[number];
export type PriceKey = CoinKey | 'btc';

export interface CoinInfo {
  /** Shown until CoinMarketCap gives its own name. */
  name: string;
  symbol: string;
  /** CoinMarketCap's id (its numeric id is stable; names and symbols can change). */
  cmcId: number;
  /** A colour of its own, for its marks. */
  color: string;
}

export const INFO: Record<PriceKey, CoinInfo> = {
  btc: { name: 'Bitcoin', symbol: 'BTC', cmcId: 1, color: '#f2a33a' },
  ltc: { name: 'Litecoin', symbol: 'LTC', cmcId: 2, color: '#9aa8bd' },
  sol: { name: 'Solana', symbol: 'SOL', cmcId: 5426, color: '#9b7bf0' },
  ton: { name: 'Gram', symbol: 'TON', cmcId: 11419, color: '#3ba4e6' },
};

export interface Buy {
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  /** Coins received. */
  amount: number;
  /** USD per coin paid. */
  price: number;
  /** The buy fee, % of what the coins cost, as it was then. */
  feePct: number;
}

export interface Position {
  id: string;
  name: string;
  buys: Buy[];
}

export interface Fees {
  buyPct: number;
  sellPct: number;
}

export interface Plan {
  /** USD to put in. */
  invest: number | null;
  /** The price it is bought at (empty: the live price). */
  entry: number | null;
  /** The price you think it could reach. */
  target: number | null;
}

export interface Quote {
  /** As CoinMarketCap names it now. */
  name: string;
  symbol: string;
  price: number;
}

export interface CryptoData {
  /** The CoinMarketCap API key (the owner's own; sent only to CoinMarketCap). */
  apiKey: string;
  fees: Record<CoinKey, Fees>;
  positions: Record<CoinKey, Position[]>;
  plans: Record<CoinKey, Plan>;
  /** What if: start from what you hold instead of the amounts typed in. */
  fromHoldings: boolean;
  /** CoinMarketCap ids changed by the owner (the defaults are in `INFO`). */
  ids: Partial<Record<PriceKey, number>>;
  /** The last prices, kept so the app shows them at once and asks CoinMarketCap rarely. */
  prices: { at: string | null; quotes: Partial<Record<PriceKey, Quote>>; error: string | null };
  /** Credits this app spent, by calendar month (UTC), to stay inside the free plan. */
  credits: { month: string; used: number };
  /** CoinMarketCap refused several ids in one call: one call per coin, less often. */
  onePerCall: boolean;
}

const fees = (): Fees => ({ buyPct: 0.5, sellPct: 0.5 });
const plan = (): Plan => ({ invest: null, entry: null, target: null });

export const INITIAL: CryptoData = {
  apiKey: '',
  fees: { ltc: fees(), sol: fees(), ton: fees() },
  positions: { ltc: [], sol: [], ton: [] },
  plans: { ltc: plan(), sol: plan(), ton: plan() },
  fromHoldings: false,
  ids: {},
  prices: { at: null, quotes: {}, error: null },
  credits: { month: '', used: 0 },
  onePerCall: false,
};

/** Saved data with anything missing filled in (older saves, a fresh install). */
export function withDefaults(d: Partial<CryptoData> | null | undefined): CryptoData {
  const x = d ?? {};
  const each = <T>(v: Partial<Record<CoinKey, T>> | undefined, fill: () => T) =>
    Object.fromEntries(COINS.map((c) => [c, v?.[c] ?? fill()])) as Record<CoinKey, T>;
  return {
    ...INITIAL,
    ...x,
    fees: each(x.fees, fees),
    positions: each(x.positions, () => []),
    plans: each(x.plans, plan),
    ids: x.ids ?? {},
    prices: { ...INITIAL.prices, ...x.prices, quotes: x.prices?.quotes ?? {} },
    credits: x.credits ?? INITIAL.credits,
  };
}

export const cmcIdOf = (d: CryptoData, k: PriceKey) => d.ids[k] ?? INFO[k].cmcId;
export const priceOf = (d: CryptoData, k: PriceKey): number | null =>
  d.prices.quotes[k]?.price ?? null;
export const nameOf = (d: CryptoData, k: PriceKey) => d.prices.quotes[k]?.name ?? INFO[k].name;

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

// ---------------------------------------------------------------- the math

/** What a buy cost, its fee included. */
export const costOf = (b: Buy) => b.amount * b.price * (1 + b.feePct / 100);

/** What selling `coins` at `price` brings, the sell fee taken off. */
export const proceeds = (coins: number, price: number, sellPct: number) =>
  coins * price * (1 - sellPct / 100);

export interface Holding {
  coins: number;
  /** USD paid, fees included. */
  cost: number;
  /** Cost per coin, fees included (null with no coins). */
  average: number | null;
}

export function holdingOf(buys: Buy[]): Holding {
  const coins = buys.reduce((s, b) => s + b.amount, 0);
  const cost = buys.reduce((s, b) => s + costOf(b), 0);
  return { coins, cost, average: coins > 0 ? cost / coins : null };
}

export const coinHolding = (d: CryptoData, c: CoinKey) =>
  holdingOf(d.positions[c].flatMap((p) => p.buys));

export interface Result {
  /** USD in, fees included. */
  cost: number;
  /** USD out if sold at the price, the sell fee taken off. */
  value: number;
  profit: number;
  /** Profit against cost (null when nothing went in). */
  pct: number | null;
}

export function resultOf(h: Holding, price: number, sellPct: number): Result {
  const value = proceeds(h.coins, price, sellPct);
  const profit = value - h.cost;
  return { cost: h.cost, value, profit, pct: h.cost > 0 ? profit / h.cost : null };
}

export function sum(results: Result[]): Result {
  const cost = results.reduce((s, r) => s + r.cost, 0);
  const value = results.reduce((s, r) => s + r.value, 0);
  const profit = value - cost;
  return { cost, value, profit, pct: cost > 0 ? profit / cost : null };
}

/** The coins a plan buys: `invest` USD at `entry`, the buy fee on top. */
export function planHolding(p: Plan, entry: number | null, f: Fees): Holding | null {
  if (!p.invest || !entry || p.invest <= 0 || entry <= 0) return null;
  const coins = p.invest / (entry * (1 + f.buyPct / 100));
  return { coins, cost: p.invest, average: p.invest / coins };
}

/**
 * Every coin moves by `move` (0.25: up 25%) from its base price at once: the total's result.
 * Linear in `move`, so the break-even move is exact (`breakEven`).
 */
export interface Basket {
  coin: CoinKey;
  holding: Holding;
  base: number;
  sellPct: number;
}

export const basketAt = (items: Basket[], move: number): Result =>
  sum(items.map((i) => resultOf(i.holding, i.base * (1 + move), i.sellPct)));

/** The move at which the basket breaks even (null when it can't). */
export function breakEven(items: Basket[]): number | null {
  const at0 = basketAt(items, 0);
  const slope = items.reduce((s, i) => s + proceeds(i.holding.coins, i.base, i.sellPct), 0);
  if (slope <= 0) return null;
  // value(m) = slope * (1 + m); profit = 0 when 1 + m = cost / slope.
  return at0.cost / slope - 1;
}

// ---------------------------------------------------------------- CoinMarketCap

export const CMC_HOST = 'pro-api.coinmarketcap.com';
/** The free (Basic) plan's credits a month. */
export const MONTHLY_CREDITS = 15_000;
/** Past this, prices refresh only when asked (the rest is a margin for the owner's own use). */
export const AUTO_STOP_AT = 12_000;
/** Prices older than this are refreshed while the app is open. */
export const STALE_MS = 5 * 60_000;
/** One call per coin costs more: refreshed less often then. */
export const STALE_ONE_PER_CALL_MS = 15 * 60_000;
/** Refreshing by hand, at most this often. */
export const MANUAL_MIN_MS = 60_000;

export const monthOf = (d = new Date()) => d.toISOString().slice(0, 7);

export const creditsThisMonth = (d: CryptoData) =>
  d.credits.month === monthOf() ? d.credits.used : 0;

export const simplePriceUrl = (ids: number[]) =>
  `https://${CMC_HOST}/v2/simple/price?id=${ids.join(',')}`;

interface CmcStatus {
  error_code?: number | string;
  error_message?: string | null;
  credit_count?: number;
}

export interface CmcAnswer {
  /** Prices by CoinMarketCap id. */
  quotes: Map<number, Quote>;
  credits: number;
  /** CoinMarketCap's own error, if it gave one. */
  error: string | null;
}

/** The USD price in an item, in the shapes CoinMarketCap uses (`quotes` list or `quote.USD`). */
function usdOf(item: Record<string, unknown>): number | null {
  const q = item.quotes ?? item.quote;
  let price: unknown;
  if (Array.isArray(q))
    price = (q as Record<string, unknown>[]).find(
      (x) => String(x.symbol ?? x.name ?? '').toUpperCase() === 'USD',
    )?.price;
  else if (q && typeof q === 'object')
    price = (q as Record<string, { price?: unknown }>).USD?.price;
  const n = typeof price === 'string' ? Number(price) : price;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
}

/** Reads an answer of `/v2/simple/price` (or the quotes endpoints): tolerant of its shapes. */
export function readCmc(json: unknown): CmcAnswer {
  const root = (json && typeof json === 'object' ? json : {}) as {
    data?: unknown;
    status?: CmcStatus;
  };
  const status = root.status ?? {};
  const code = Number(status.error_code ?? 0);
  const quotes = new Map<number, Quote>();
  const raw = root.data;
  const items = (
    Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.values(raw) : []
  ).flat() as Record<string, unknown>[];
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const id = Number(item.id);
    const price = usdOf(item);
    if (!Number.isInteger(id) || price === null) continue;
    quotes.set(id, {
      name: String(item.name ?? '').slice(0, 40),
      symbol: String(item.symbol ?? '').slice(0, 12),
      price,
    });
  }
  return {
    quotes,
    // As CoinMarketCap counts it; a refusal without a count is taken as costing nothing.
    credits:
      status.credit_count !== undefined && Number.isFinite(Number(status.credit_count))
        ? Number(status.credit_count)
        : code !== 0
          ? 0
          : 1,
    error: code !== 0 ? String(status.error_message || `Error ${code}`).slice(0, 200) : null,
  };
}

// ---------------------------------------------------------------- showing numbers

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const usdWhole = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

/** $1,234.56; small prices with more digits ($0.004213). */
export function money(n: number | null | undefined, opts: { whole?: boolean } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '--';
  const a = Math.abs(n);
  if (opts.whole && a >= 1000) return usdWhole.format(n);
  if (a > 0 && a < 1)
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumSignificantDigits: 4,
    }).format(n);
  return usd.format(n);
}

/** +$12.30 / -$4.00. */
export const signedMoney = (n: number) => (n > 0 ? '+' : n < 0 ? '-' : '') + money(Math.abs(n));

/** +12.3%. */
export function pct(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '--';
  const v = n * 100;
  const digits = Math.abs(v) < 10 ? 1 : 0;
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}%`;
}

/** Coin amounts: up to 8 digits after the point, no trailing zeros. */
export function coins(n: number): string {
  if (!Number.isFinite(n)) return '--';
  return n.toLocaleString('en-US', { maximumFractionDigits: n >= 100 ? 2 : n >= 1 ? 4 : 8 });
}

/** A typed number: commas or a point for decimals, spaces ignored; null when empty or bad. */
export function parseNumber(s: string): number | null {
  const t = s.replace(/[\s$]/g, '');
  if (!t) return null;
  // "1,234.5" (thousands) or "1,5" (a decimal comma).
  const norm = t.includes('.') ? t.replace(/,/g, '') : t.replace(',', '.');
  if (!/^-?\d*\.?\d+$/.test(norm)) return null;
  const n = Number(norm);
  return Number.isFinite(n) ? n : null;
}

/** "3 min ago". */
export function ago(iso: string | null, now: Date): string {
  if (!iso) return 'never';
  const s = Math.max(0, (now.getTime() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
