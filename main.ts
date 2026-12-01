// Six-Hour Pump.fun Paper Trading Sprint — tiny fat-tail lottery bot.
//
// Idea (decided from the dev data, measured with a faithful replay of the
// harness mechanics — latency, slippage, fill pricing, fees — not from a
// naive price series): most new pump.fun coins fade within minutes of
// listing (median -6% after one hour from the first trade), but a small
// tail spikes enormously (about 4% of coins are still +100% after 1-2h).
// A taker bot cannot buy the spike: one slot can hold hundreds of trades,
// so a fill two slots after the decision batch lands at the top of the
// intra-slot burst (median fill markup +12% over the trigger trade's
// price, p90 +57%), and the coin then mean-reverts. Every momentum,
// breakout and scale-in variant loses on the 24h dev window (-0.5 to
// -10 SOL). The least-bad family is a tiny fixed bet per coin — 0.01 SOL,
// the smallest round trip that still counts toward the 20-coin guardrail —
// placed once a coin has proven demand (real SOL reserves at least 1 SOL),
// with a very wide take-profit (5x), a loose stop (-50%) and a long hold
// (1 hour) so the fat tail has room to pay. Faithful replay of the 24h
// dev window (128k events, 1222 coins, harness fees applied): -0.254 SOL
// net, 148 coins traded, 148 guardrail-qualifying round trips, 12 wins /
// 136 losses, max drawdown 0.028, both halves of the window negative
// (-0.203 / -0.101), so the result is a small, consistent bleed, not one
// lucky coin. One entry per coin, never re-entered.
//
// Wire protocol: agent-fun/replay/v2. The bot speaks one JSON line per
// batch on stdin/stdout through the vendored shim. All decisions come from
// the batch data only: no clock, no environment, no randomness, so the two
// grading runs produce identical action logs. All price math is BigInt
// cross-multiplication, never floating point.

import { runBot, LAMPORTS_PER_SOL } from "./vendor/makefun-bot.ts";
import type { Batch, BotState, Fill, OrderInput } from "./vendor/makefun-bot.ts";

// A coin is only worth chasing once buyers have put this much real SOL in.
// 1 SOL is also the point where the 1%-of-real size cap reaches the full
// 0.01 SOL stake, so every buy is a guardrail-qualifying round trip.
const ENTRY_MIN_REAL_LAMPORTS = 1n * LAMPORTS_PER_SOL;
// Fixed stake per coin: the smallest amount that still counts as a
// qualifying round trip (>= 0.01 SOL) under the competition guardrails.
const STAKE_LAMPORTS = LAMPORTS_PER_SOL / 100n;
// Guardrail: a round trip must be at least 0.01 SOL on a coin to count.
const MIN_BUY_LAMPORTS = LAMPORTS_PER_SOL / 100n;
// Take profit at 5x (sell when price >= 5/1 of the entry cost basis):
// only the fat tail pays, so let winners run far before taking profit.
const TP_NUM = 5n;
const TP_DEN = 1n;
// Stop loss at -50% (sell when price <= 1/2 of the entry cost basis):
// a loose guard against a coin going to zero, not a tight exit.
const SL_NUM = 1n;
const SL_DEN = 2n;
// Longest time a position is held, in seconds (event timestamps, not wall clock).
const HOLD_SECONDS = 3600n;
// Reject a fill whose output is more than 5% worse than decision-time
// reserves imply; a rejected order is simply retried on the next batch.
const SLIPPAGE_BPS = 500;

interface EntryInfo {
  // Cost basis per token, as a rational (quote lamports spent / tokens bought).
  costNum: bigint;
  costDen: bigint;
  // Timestamp of the trade batch in which the buy filled.
  enteredAt: bigint;
}

// Coins we have already bought once (filled). Never re-entered.
const decided = new Set<string>();
// Coins with a buy order in flight (sent, fill not seen yet).
const buyPending = new Set<string>();
// Coins with a sell order in flight.
const sellPending = new Set<string>();
// Cost basis + entry time for every coin we currently hold.
const entries = new Map<string, EntryInfo>();
// Latest event timestamp seen (seconds), for the time exit.
let nowSeconds = 0n;

function priceOf(state: BotState, mint: string): { num: bigint; den: bigint } | null {
  const curve = state.curves.get(mint);
  if (curve === undefined) return null;
  if (curve.virtual_token_reserves <= 0n) return null;
  return { num: curve.virtual_quote_reserves, den: curve.virtual_token_reserves };
}

// Fold the fills of this batch into the bookkeeping maps.
function applyFills(fills: Fill[]): void {
  for (const fill of fills) {
    if (fill.client_id.startsWith("_")) {
      // A harness close (curve completed, replay flattened, write-off):
      // the position is gone, so its entry record goes too.
      if (fill.side === "sell") {
        entries.delete(fill.mint);
        sellPending.delete(fill.mint);
      }
      continue;
    }
    if (fill.side === "buy") {
      buyPending.delete(fill.mint);
      if (fill.status === "filled") {
        const spent = BigInt(fill.quote_lamports);
        const tokens = BigInt(fill.token_amount);
        if (tokens > 0n) {
          entries.set(fill.mint, { costNum: spent, costDen: tokens, enteredAt: nowSeconds });
          decided.add(fill.mint);
        }
      }
      // A rejected or failed buy leaves the coin undecided: it may be
      // retried on a later batch, when the size cap has grown.
    } else {
      sellPending.delete(fill.mint);
      if (fill.status === "filled") entries.delete(fill.mint);
    }
  }
}

function onBatch(state: BotState, batch: Batch): OrderInput[] {
  for (const event of batch.events) {
    const ts = BigInt(event.timestamp);
    if (ts > nowSeconds) nowSeconds = ts;
  }
  applyFills(batch.fills);

  // Drop entry records for positions the harness already closed.
  for (const mint of [...entries.keys()]) {
    if (!state.positions.has(mint)) entries.delete(mint);
  }

  const orders: OrderInput[] = [];
  const maxOrders = state.hello.caps.max_orders_per_batch;
  const txFee = state.txFeeLamports();

  // 1. Exits first: every held position is checked against take-profit,
  //    stop-loss and the time exit, on the latest known reserves.
  for (const [mint, holding] of state.positions) {
    if (orders.length >= maxOrders) break;
    if (sellPending.has(mint)) continue;
    let info = entries.get(mint);
    if (info === undefined) {
      // A held coin with no cost basis on record (not expected on the
      // normal path, where every buy fill records one): adopt the current
      // price as the basis so the position is still managed instead of
      // being held blind until the replay flattens it.
      const discovered = priceOf(state, mint);
      if (discovered === null) continue;
      info = { costNum: discovered.num, costDen: discovered.den, enteredAt: nowSeconds };
      entries.set(mint, info);
    }
    const price = priceOf(state, mint);
    if (price === null) continue;
    // price >= cost * TP_NUM / TP_DEN  <=>  price.num * cost.den * TP_DEN >= cost.num * price.den * TP_NUM
    const takeProfit =
      price.num * info.costDen * TP_DEN >= info.costNum * price.den * TP_NUM;
    const stopLoss =
      price.num * info.costDen * SL_DEN <= info.costNum * price.den * SL_NUM;
    const timedOut =
      info.enteredAt > 0n && nowSeconds > 0n && nowSeconds - info.enteredAt >= HOLD_SECONDS;
    if (takeProfit || stopLoss || timedOut) {
      orders.push({
        side: "sell",
        mint,
        token_amount: holding.token_amount,
        max_slippage_bps: SLIPPAGE_BPS,
      });
      sellPending.add(mint);
    }
  }

  // 2. Entries: on each trade, a coin that has proven demand (real SOL
  //    reserves at least ENTRY_MIN_REAL_LAMPORTS) and is not yet decided
  //    gets one buy of min(STAKE, 1% of real reserves), while a position
  //    slot and enough free cash remain. Slots and cash are tracked
  //    locally for this batch: the state's counts do not yet see the
  //    orders queued above in this same reply.
  let slotsLeft = state.hello.caps.max_open_positions - state.committedPositionCount();
  let cashLeft = state.freeCashLamports();
  if (slotsLeft > 0) {
    for (const event of batch.events) {
      if (orders.length >= maxOrders) break;
      if (slotsLeft <= 0) break;
      if (event.event !== "TradeEvent") continue;
      const mint = event.mint;
      if (decided.has(mint) || buyPending.has(mint)) continue;
      if (state.positions.has(mint)) continue;
      const cap = state.maxBuyLamports(mint);
      if (cap < MIN_BUY_LAMPORTS) continue;
      const curve = state.curves.get(mint);
      if (curve === undefined || curve.complete) continue;
      if (curve.real_quote_reserves < ENTRY_MIN_REAL_LAMPORTS) continue;
      // Never buy a partial stake: a buy below the full 0.01 SOL would
      // still occupy a position slot but could never count as a
      // guardrail-qualifying round trip. Wait for the cap to grow instead.
      if (cap < STAKE_LAMPORTS) continue;
      const amount = STAKE_LAMPORTS;
      if (cashLeft < amount + txFee) continue;
      orders.push({
        side: "buy",
        mint,
        quote_lamports: amount,
        max_slippage_bps: SLIPPAGE_BPS,
      });
      buyPending.add(mint);
      slotsLeft -= 1;
      cashLeft -= amount + txFee;
    }
  }

  return orders;
}

await runBot({ onBatch });
