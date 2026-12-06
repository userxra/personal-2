import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, useInternet } from '@miniapp/sdk';
import {
  AUTO_STOP_AT,
  cmcIdOf,
  COINS,
  creditsThisMonth,
  MANUAL_MIN_MS,
  monthOf,
  readCmc,
  simplePriceUrl,
  STALE_MS,
  STALE_ONE_PER_CALL_MS,
  type CmcAnswer,
  type CryptoData,
  type PriceKey,
  type Quote,
} from './logic';

const KEYS: PriceKey[] = ['btc', ...COINS];

/** What went wrong, for the owner. */
function problemOf(status: number, cmc: string | null): string {
  if (status === 401) return 'CoinMarketCap refused the API key. Check it in Settings.';
  if (status === 403) return cmc ?? 'Your CoinMarketCap plan doesn’t include this.';
  if (status === 429)
    return 'CoinMarketCap says too many requests, or this month’s credits are used up.';
  return cmc ?? `CoinMarketCap answered ${status}.`;
}

/**
 * Live prices from CoinMarketCap, kept in the app's data: shown at once, refreshed while the app
 * is open when older than 5 minutes (15 when each coin needs its own call), all coins in one call
 * (1 credit). Credits are counted per month; past `AUTO_STOP_AT` nothing refreshes by itself.
 * Every device shares the kept prices, so a second device doesn't ask again.
 */
export function useLivePrices(
  data: CryptoData,
  update: (fn: (d: CryptoData) => CryptoData) => void,
) {
  const net = useInternet();
  const { request } = net;
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  /** When it last tried by itself (a failed try waits as long as fresh prices would). */
  const lastTry = useRef(0);
  const latest = useRef(data);
  latest.current = data;

  const ask = useCallback(
    async (ids: number[]): Promise<CmcAnswer & { status: number }> => {
      const r = await request(simplePriceUrl(ids), {
        headers: { 'X-CMC_PRO_API_KEY': latest.current.apiKey.trim(), Accept: 'application/json' },
      });
      let json: unknown = null;
      try {
        json = r.json();
      } catch {
        // Not JSON: an error page.
      }
      return { ...readCmc(json), status: r.status };
    },
    [request],
  );

  const refresh = useCallback(async () => {
    const d = latest.current;
    if (running.current || net.denied || !d.apiKey.trim()) return;
    running.current = true;
    setBusy(true);
    const ids = KEYS.map((k) => cmcIdOf(d, k));
    let spent = 0;
    const found = new Map<number, Quote>();
    let problem: string | null = null;
    let onePerCall = d.onePerCall;
    try {
      if (!onePerCall) {
        const a = await ask(ids);
        spent += a.credits;
        a.quotes.forEach((q, id) => found.set(id, q));
        // Several ids refused in one call: from now on, one call per coin.
        if (a.status === 400 && !a.quotes.size) onePerCall = true;
        else if (a.status !== 200 || a.error) problem = problemOf(a.status, a.error);
      }
      if (onePerCall)
        for (const id of ids) {
          const a = await ask([id]);
          spent += a.credits;
          a.quotes.forEach((q, i) => found.set(i, q));
          if (a.status !== 200 || a.error) {
            problem = problemOf(a.status, a.error);
            if (a.status === 401 || a.status === 429) break;
          }
        }
      if (!problem && found.size < ids.length)
        problem = 'CoinMarketCap didn’t return every coin. Check the ids in Settings.';
    } catch (err) {
      problem =
        err instanceof ApiError
          ? err.message
          : 'Prices couldn’t be fetched. Check your connection and try again.';
    } finally {
      running.current = false;
      setBusy(false);
    }
    const month = monthOf();
    update((x) => {
      const quotes = { ...x.prices.quotes };
      for (const k of KEYS) {
        const q = found.get(cmcIdOf(x, k));
        if (q) quotes[k] = q;
      }
      return {
        ...x,
        onePerCall,
        prices: {
          // A failed refresh keeps the last prices and their time; the problem is shown.
          at: found.size ? new Date().toISOString() : x.prices.at,
          quotes,
          error: problem,
        },
        credits: {
          month,
          used: (x.credits.month === month ? x.credits.used : 0) + spent,
        },
      };
    });
  }, [ask, net.denied, update]);

  const age = data.prices.at ? Date.now() - new Date(data.prices.at).getTime() : Infinity;
  const staleAfter = data.onePerCall ? STALE_ONE_PER_CALL_MS : STALE_MS;
  const canRefresh =
    !net.denied && !!data.apiKey.trim() && !busy && (age > MANUAL_MIN_MS || !!data.prices.error);

  // While the app is open and shown: refresh stale prices, checked every half minute. Kept
  // apart from rendering (refs), so nothing here can repeat a request by re-rendering.
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const check = useRef(() => {
    const d = latest.current;
    if (document.visibilityState !== 'visible') return;
    if (creditsThisMonth(d) >= AUTO_STOP_AT) return;
    const at = d.prices.at ? new Date(d.prices.at).getTime() : 0;
    const limit = d.onePerCall ? STALE_ONE_PER_CALL_MS : STALE_MS;
    if (Date.now() - at > limit && Date.now() - lastTry.current > limit) {
      lastTry.current = Date.now();
      void refreshRef.current();
    }
  }).current;
  useEffect(() => {
    const t = setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', check);
    };
  }, [check]);
  // On opening, and when the key changes, it may try at once.
  const key = data.apiKey.trim();
  useEffect(() => {
    lastTry.current = 0;
    check();
  }, [key, check]);

  return {
    refresh,
    busy,
    canRefresh,
    stale: age > staleAfter,
    denied: net.denied,
    autoStopped: creditsThisMonth(data) >= AUTO_STOP_AT,
  };
}
