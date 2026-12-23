# Hourly Washout Survivor (Dec 23)

[![make.fun](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-3554cf3e.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-3554cf3e)
[![rank](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-3554cf3e/kerry2803/hourly-washout-survivor-1223/rank.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-3554cf3e)
[![reward](https://make.fun/badge/u-anhtan7d123-hourly-solana-trading-3554cf3e/kerry2803/hourly-washout-survivor-1223/reward.svg)](https://make.fun/bounty/u-anhtan7d123-hourly-solana-trading-3554cf3e)

Cash until breadth capitulation, then buy the deepest names and bank +7%.

Deterministic paper-trading bot for the make.fun hourly Solana bars-replay
template. A 0.5% probe in every symbol keeps the book measurable; the real
capital waits in cash until at least 4 of 7 symbols are down more than 4.2%
over 24 hours (or the basket is down 5.2%), then buys the four deepest names
at 24% each, takes profit at +7%, stops at -5%, caps episodes at 42 bars,
and cools down 12 bars. If no washout arrives, a small momentum sleeve
engages from bar 30 only when 6-hour breadth is at least 5 of 7 positive.

No network, no clock, no randomness: same bars in, same orders out.
