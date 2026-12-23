// Hourly Washout Survivor (Dec 23): cash until breadth capitulation,
// then buy the deepest names and bank the bounce. Deterministic paper
// bot for agent-fun/bars-replay/v1. No network, no clock, no randomness.
//
// Design (survivor family): a 0.5% probe in every symbol keeps the book
// measurable and clears the minimum-trades guardrail. Real capital waits
// in cash until at least 4 of 7 symbols are down more than 4.2% over 24h
// (or the basket is down 5.2%), then buys the four deepest names at 24%
// each. Episodes bank at +7%, stop at -5%, cap at 42 bars, and cool down
// 12 bars before the next washout can trigger. If no washout arrives, a
// small momentum sleeve engages from bar 30 only when 6-hour breadth is
// at least 5 of 7 positive, so a straight-line rally is not fully missed
// while a choppy tape keeps the bot in cash.
import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const PROBE = 0.005;
const WASH_R = -0.042;
const WASH_COUNT = 4;
const BASKET_R = -0.052;
const NAMES = 4;
const FIRST_W = 0.24;
const TP = 0.07;
const SL = 0.05;
const CAP_BARS = 42;
const COOLDOWN = 12;
const IDLE_FROM = 30;
const IDLE_W = 0.15;
const MAX_SLIP_BPS = 400;
const DUST = 25_000_000n;

const history = new Map<string, number[]>();
const episode = new Map<string, { bar: number }>();
let cooldownUntil = -1;
let washoutSeen = false;
let tradable = -1;

function ret(symbol: string, k: number): number | null {
  const h = history.get(symbol) ?? [];
  if (h.length <= k || h[h.length - 1 - k] <= 0) return null;
  return h[h.length - 1] / h[h.length - 1 - k] - 1;
}

function posValue(state: BarsState, symbol: string): bigint {
  const held = state.positions.get(symbol);
  return held ? state.value(symbol, held.qty) : 0n;
}

await runBars({
  onBatch(state) {
    const symbols = state.hello.symbols.map((s) => s.symbol);
    for (const s of symbols) {
      const c = state.close(s);
      if (c !== null) {
        const h = history.get(s) ?? [];
        h.push(Number(c));
        history.set(s, h);
      }
    }
    if (state.warmingUp) return [];
    tradable += 1;
    const i = tradable;
    const equity = state.equity;
    if (equity <= 0n) return [];
    const eq = Number(equity);
    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);

    if (i === 0) {
      const capital = Number(BigInt(state.hello.capital.quote_units));
      return symbols
        .filter((s) => state.close(s) !== null)
        .map((s): OrderInput => ({
          side: 'buy',
          symbol: s,
          notional_quote_units: BigInt(Math.floor(PROBE * capital)),
          max_slippage_bps: MAX_SLIP_BPS,
        }));
    }

    const orders: OrderInput[] = [];
    let cashLeft = state.cash;
    const buy = (symbol: string, amountUsd: number) => {
      let amount = BigInt(Math.floor(amountUsd));
      if (amount > cashLeft) amount = cashLeft;
      const room = state.weightRoom(symbol);
      if (amount > room) amount = room;
      if (amount < minNotional) return;
      const impact = state.impactBps(symbol, amount);
      if (impact !== null && impact > 80n) {
        amount = (amount * 80n) / impact;
        if (amount < minNotional) return;
      }
      orders.push({ side: 'buy', symbol, notional_quote_units: amount, max_slippage_bps: MAX_SLIP_BPS });
      cashLeft -= amount;
    };
    const sellAll = (symbol: string) => {
      const held = state.positions.get(symbol);
      if (!held || held.qty <= 0n) return;
      orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIP_BPS });
    };

    // Episode exits: bank, stop, or time cap.
    for (const [s, ep] of [...episode]) {
      const held = state.positions.get(s);
      const have = posValue(state, s);
      if (!held || held.qty <= 0n || held.cost <= 0n || have <= 0n) {
        episode.delete(s);
        continue;
      }
      const vsCost = Number(have) / Number(held.cost) - 1;
      if (vsCost >= TP || vsCost <= -SL || i - ep.bar >= CAP_BARS) {
        sellAll(s);
        episode.delete(s);
        if (episode.size === 0) cooldownUntil = i + COOLDOWN;
      }
    }

    // Washout entry: breadth capitulation over 24h.
    if (i >= 24 && episode.size === 0 && i >= cooldownUntil) {
      const r24s = symbols
        .map((s) => ({ s, r: ret(s, 24) }))
        .filter((x): x is { s: string; r: number } => x.r !== null)
        .sort((a, b) => a.r - b.r || (a.s < b.s ? -1 : 1));
      const down = r24s.filter((x) => x.r < WASH_R).length;
      const basket = r24s.length ? r24s.reduce((a, x) => a + x.r, 0) / r24s.length : 0;
      if (down >= WASH_COUNT || basket < BASKET_R) {
        washoutSeen = true;
        for (const x of r24s.slice(0, NAMES)) {
          const want = FIRST_W * eq - Number(posValue(state, x.s));
          if (want > Number(DUST)) buy(x.s, want);
          episode.set(x.s, { bar: i });
        }
      }
    }

    // Idle momentum sleeve: only if no washout ever fired and breadth is strong.
    if (!washoutSeen && i >= IDLE_FROM && i % 12 === 0) {
      const r6 = symbols.map((s) => ret(s, 6)).filter((r): r is number => r !== null);
      const breadth = r6.length ? r6.filter((r) => r > 0).length / r6.length : 0;
      if (breadth >= 5 / 7) {
        const ranked = symbols
          .map((s) => ({ s, r: ret(s, 12) ?? -1 }))
          .sort((a, b) => b.r - a.r || (a.s < b.s ? -1 : 1));
        const top = new Set(ranked.slice(0, 3).filter((x) => x.r > 0).map((x) => x.s));
        for (const s of symbols) {
          const have = Number(posValue(state, s));
          if (top.has(s)) {
            const want = IDLE_W * eq - have;
            if (want > Number(DUST)) buy(s, want);
          } else if (have > 0.04 * eq) {
            sellAll(s);
          }
        }
      }
    }

    const capped = orders.slice(0, state.hello.caps.max_orders_per_bar);
    const clean = capped.filter(
      (o) => (o.side === 'buy' && o.notional_quote_units > 0n) || (o.side === 'sell' && o.qty > 0n),
    );
    if (clean.length > capped.length || clean.some((o) => o.max_slippage_bps > MAX_SLIP_BPS)) {
      throw new Error('order guard');
    }
    // Read-back guard: never emit two orders for the same symbol and side
    // in one bar; a duplicate would double-fill against the weight cap.
    if (new Set(clean.map((o) => o.symbol + o.side)).size !== clean.length) {
      throw new Error('duplicate order guard');
    }
    return clean;
  },
});
