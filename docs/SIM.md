# Balance simulator (`scripts/sim/`)

Plays the REAL engine (`src/game/**`, loaded through Vite SSR in plain node, no browser) with a fake clock and seeded
randomness, with simulated players, and measures progression. Used to judge every balance change: record a baseline
before, run after, compare.

## Run

```
npm run sim:quick        # CI: 1 seed, human, 30 min continuous, --check against thresholds.json (~10-30 s)
npm run sim              # full matrix: human / onetap / bot x 90 min continuous + human x 28 days of sessions, seeds 1,2,3
node scripts/sim/run.mjs --model human --schedule continuous --minutes 45 --seed 2
node scripts/sim/run.mjs --model human --schedule sessions --days 7 --seeds 1
node scripts/sim/run.mjs --model human --burst 3 --follow 1 --check     # tuning knobs; --help lists all
node scripts/sim/run.mjs --matrix --json out.json && node scripts/sim/inventory.mjs out.json --config human/continuous/90m --at 90m
```

Every run is its own node process (engine module state cannot leak between runs) and is bit-for-bit deterministic for a
given code + arguments. Runs execute in parallel (`--jobs`, default = CPU count). Wall time: quick ~10-30 s; the full
matrix is dominated by the 28-day session runs (~3-8 min each) and the bot runs (many firms and branches make every evaluation slow: ~5-10 min each); in parallel on 4 cores the whole matrix takes ~10-15 min.

## Models and schedules

`--model`
- `human`: acts every 4-8 s; 11% of visits are followed by a 30-90 s pause; follows the Home coach (`computeNextActions`) 82% of
  the time, otherwise wanders (best firm move / affordable upgrades / career chores / IPO / nothing); notices claimable
  rewards 30% of visits; activates a pending boost 12%; answers a pending decision 50%; taps a golden event 70%.
  `--burst N`: after a coach tap, 0..N-1 extra quick taps (default 1 = none).
- `onetap`: same cadence, exactly ONE action per visit: the top coach card. No wandering, no spontaneous claims.
- `bot`: looks every 10 s and does everything available (claims, boosts, decisions, upgrades, branches, cities, IPO, chores, coach).
- `idle`: follows the coach until the first firm exists, then never touches the game again (only the offline path acts).

`--schedule`
- `continuous --minutes N`: N minutes of play straight, checkpoints at 5/10/15/20/30/45/60/90 min.
- `sessions --days N`: per real day 3 sessions x 10 min (09:00, 14:00, 21:00 on the fake clock, first day starts 2026-03-02 09:00 UTC),
  offline in between. A return goes through the real boot path: `toJSON` -> JSON round-trip -> `new GameState().loadFrom()` ->
  `applyOfflineEarnings(lastSaveTime)` (what `src/main.ts` does) -> the player claims the offline-earnings and comeback cards
  at x1 (no rewarded ad) -> `startTick`. Checkpoints at the end of day 1/3/7/14/21/28.

Decisions (crisis, life events, annual/age focus, marriage crisis, rival events and offers, enemy, child crisis, death/succession)
are answered with "first affordable choice". Golden events are scheduled by the engine (virtual timers) and tapped by the models.

## What the output means

- **timeline**: income/day (`incomePerDay()`, includes active boosts), net worth (`financeNetWorth()`), IPO rounds, unlocked cities,
  distinct firms owned, share of income that comes from city branches. `a / b / c` = seeds 1/2/3.
- **first IPO**: active minute of the first prestige.
- **longest nothing-affordable**: longest stretch (s) with no meaningful purchase (>= 0.3% income gain), claim, chore, IPO or city available. Sampled every 5 s (10 s in sessions).
- **coach not ready, longest**: longest stretch the Home coach's top card was not actionable (continuous only).
- **longest plateau**: longest span income did not grow >= 3% over its previous best (boosts and calendar/weekly/news multipliers divided out). In sessions the clock is active time.
- **largest 1-min income jump >8m**: max ratio of income now / income 60 s ago after minute 8 of active time.
- **victory**: active minute (and real day) each victory condition unlocked.
- **income share per system**: attribution of income/day. Producer factors come from the engine (`producerIncomeFactors`), the global
  multiplier terms are listed in `attribution.mjs` using the engine's own helper functions. Purely multiplicative, so each factor gets its
  log share of the income above plain firm income; `firms base` is `base x owned`. A penalty is a negative share. Shares add up to 100%.
  If the engine gets a new multiplier the file does not know, the report prints a `factor table drifted` warning - add it to `passiveComponents`.
  `--detail` prints the fine-grained ids; the grouping lives in `GROUPS`.
- JSON (`--json FILE`) additionally has: money flow by source (`moneyFlow`, from the engine's money ledger), every engine method the
  player called with counts (`interactions`, per hour in `interactionsPerHour`), per-day series for sessions, victory progress, caught errors.

## System inventory

`node scripts/sim/inventory.mjs out.json --config human/continuous/90m --at 90m` lists every `src/game/*.ts` module with: income share
(module -> income ids map `MODULE_INCOME`, hand-maintained), number of live-UI files importing it (`src/ui/ref/**`, `main.ts`,
`OnboardingOverlay`), whether `GameState` uses it, and player taps per hour (GameState methods the simulated player called whose body
directly references the module's exports; found with the TypeScript AST).

## Thresholds, baseline, CI

- `baseline.json`: measured per-seed metrics of the CURRENT balance for each configuration the matrix and quick run use.
- `thresholds.json`: tolerance bands derived from it (income/net worth x2 around the seed spread, counts +-15% +-1, times +-30%, stall
  seconds x1.5 +30, jump ratio x2, `errors` must be 0, income-share groups +-15 points).
- `--check` (also implied by `--quick`) runs the selected configuration and exits 1 listing each metric outside its band; 2 if there are
  no thresholds for that configuration.
- A balance change is INTENDED -> re-record: `node scripts/sim/run.mjs --write-baseline` (runs matrix + quick set, ~15 min) and commit both json files
  in the same change, saying why. Hand edits to `thresholds.json` are allowed (e.g. to widen a band); re-recording overwrites them.
- Early trajectories are chaotic (one extra `Math.random()` call re-shuffles a seed: income at minute 10 can differ 10x between seeds), so the
  bands are wide on purpose; they catch order-of-magnitude regressions, not 5% drifts. Compare tables (not just `--check`) when judging fine tuning.

## Known blind spots

- The player never uses the browser UI: no taps on shop/stock/commodity/bank/real-estate/lifestyle shops beyond what the coach or the models call;
  no onboarding choices (fixed start: `onboardingComplete`, 500 money, job "kurye", default profile/country).
- Not simulated: IAP/ads/rewarded-ad multipliers (rewards claimed at x1), notifications, stock/commodity trading, bank loans and repayment (except
  via the coach), lifestyle purchases beyond coach `rest`/`treat`, underground market, football/politics management, hobbies, travel, education,
  dating/marriage choices, children actions, achievements screens, season-pass premium. The engine still runs them passively (tick), so their
  automatic effects are included.
- Decision pacing of the real UI (modal queue, nav guard, park times) is not modelled: decisions are answered when the model decides to.
- The save round trip is `toJSON`/JSON/`loadFrom` only; `SaveManager` envelope, migration and tab-conflict logic are not exercised.
- Offline path: only the cold-boot return (`applyOfflineEarnings`); the tab-backgrounded `creditAwayTime` path is not used.
- Fake clock starts on a fixed Monday (calendar/weekly events follow the fake date); real players start on any date.
- Performance patch: `cityBonusOf` is memoised per (frame, player action, cityVer) on the live instance (the engine rebuilds a cache key string over all
  branches on every call, which makes late-game income evaluation O(branches^2)). Values are identical (verified); `SIM_NO_PATCH=1` disables it.
- 3 seeds is a small sample; use more seeds (`--seeds 1,2,3,4,5,6`) before trusting a small difference.
