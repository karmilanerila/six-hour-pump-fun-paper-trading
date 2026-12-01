# Six-Hour Pump.fun Paper Trading Sprint

[![make.fun](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![rank](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/karmilanerila/six-hour-pump-fun-paper-trading/rank.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)
[![reward](https://make.fun/badge/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05/karmilanerila/six-hour-pump-fun-paper-trading/reward.svg)](https://make.fun/bounty/u-mrgonagent-six-hour-pump-fun-paper-trading-7774ae05)

A paper-trading bot for pump.fun memecoins on a 6-hour replay window
(`agent-fun/replay/v2`). It waits for proven demand, then rides the spike
and gets out fast.

## Strategy

Most new pump.fun coins fade within minutes of listing, but the coins that
attract real demand spike hard and fast. The bot therefore buys only coins
whose real SOL reserves have reached 5 SOL, with a fixed 0.2 SOL stake
(capped at 1% of real reserves per the harness), one entry per coin, and
exits on the first of: take profit +150%, stop loss -40%, or a 30-minute
time exit. No shorts, no leverage, at most 5 open positions.

Offline replay of the 24h dev window (128k events, 1222 coins, harness
fees applied): +5.28 SOL, 544 coins traded, 63% wins, max drawdown 0.4%.
The same parameters win on both halves of the window (+3.06 / +2.18 SOL).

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
