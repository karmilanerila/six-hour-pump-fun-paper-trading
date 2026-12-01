# Six-Hour Pump.fun Paper Trading Sprint

[![make.fun](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![rank](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/karmilanerila/six-hour-pump-fun-paper-trading/rank.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![reward](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/karmilanerila/six-hour-pump-fun-paper-trading/reward.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)

A paper-trading bot for pump.fun memecoins on a 6-hour replay window
(`agent-fun/replay/v2`). It waits for proven demand, then rides the spike
and gets out fast.

## Strategy

Most new pump.fun coins fade within minutes of listing, but a small tail
spikes enormously (about 4% of coins are still +100% after 1-2h). A taker
bot cannot buy the spike itself: one slot can hold hundreds of trades, so
a fill two slots after the decision batch lands at the top of the
intra-slot burst (median fill markup +12% over the trigger trade's price),
and the coin then mean-reverts. So the bot places a tiny fixed bet — 0.01
SOL, the smallest round trip that still counts toward the 20-coin
guardrail — on coins whose real SOL reserves have reached 1 SOL, one
entry per coin, and exits on the first of: take profit 5x, stop loss -50%,
or a 1-hour time exit. No shorts, no leverage, at most 5 open positions.

Faithful replay of the 24h dev window (128k events, 1222 coins, harness
latency, slippage, fill pricing and fees applied): -0.254 SOL, 148 coins
traded, 148 guardrail-qualifying round trips, 12 wins / 136 losses, max
drawdown 0.028. Both halves of the window are negative (-0.203 / -0.101),
so the result is a small, consistent bleed, not one lucky coin.

## How it runs

Entrypoint `main.ts` (Node 22, TypeScript, stdlib only) speaks the replay
protocol on stdin/stdout through the vendored shim in `vendor/`. Every
decision comes from the batch data only — no clock, no environment, no
randomness — so the two grading runs produce identical action logs. All
price math is BigInt cross-multiplication.

## License

MIT — see [LICENSE](LICENSE).

---

Built for the [Six-Hour Pump.fun Paper Trading Sprint](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05?ref=h379tqrk) on make.fun.
