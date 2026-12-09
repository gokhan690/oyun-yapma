// Player models (--model). A model decides WHEN the simulated player looks at the game and WHAT it does on each look
// ("visit"). The engine calls themselves live in actor.mjs.
//
//   human   acts every 4-8 s; 11% of visits are followed by a 30-90 s pause; follows the Home coach 82% of the time
//           (otherwise wanders: buys the best firm move / upgrades / chores / IPO / nothing); notices claimable rewards
//           30% of visits; activates a pending boost 12% of visits; answers a pending decision modal 50% of visits;
//           taps a golden event 70% of visits. --burst N: after a coach tap, 0..N-1 extra quick taps.
//   onetap  same cadence as human, but exactly ONE action per visit: the top coach card. Nothing else (no wandering, no
//           spontaneous claims; rewards only through the coach's "claim all" card).
//   bot     looks every 0.5 s and does everything available instantly: claims, boosts, decisions, coach, upgrades,
//           branches, cities, IPO, chores.
//   idle    follows the coach until the first firm is bought, then never touches the game again (offline path only).

const CADENCE = {
  gap: (rng, pauseP = 0.11) => (rng() < pauseP ? 30000 + rng() * 60000 : 4000 + rng() * 4000),
}

function humanLike(opts, { wander, spontaneous }) {
  const burst = Number(opts.burst ?? 1)
  const follow = Number(opts.follow ?? 0.82)
  const notice = Number(opts.notice ?? 0.3)
  const decideP = Number(opts.decideP ?? 0.5)
  return {
    nextGapMs: (rng) => CADENCE.gap(rng, Number(opts.pauseP ?? 0.11)),
    visit(a, rng) {
      a.stats.visits = (a.stats.visits ?? 0) + 1
      if (spontaneous) {
        if (rng() < notice && a.claimableCount() > 0) a.doClaims()
        if (rng() < 0.12 && (a.g.pendingBoosts ?? []).length) a.doBoost()
        if (rng() < 0.7) a.doGolden()
        if (rng() < decideP && a.hasPendingDecision()) a.answerDecisions()
      }
      const list = a.coachList()
      const top = list[0]
      const wanders = wander && rng() >= follow
      if (top && !wanders) {
        a.stats.followed = (a.stats.followed ?? 0) + 1
        a.performCoach(top)
        const extra = Math.floor(rng() * burst)
        for (let k = 0; k < extra; k++) {
          const l2 = a.coachList()
          if (!l2[0] || !l2[0].ready || l2[0].id === 'explore') break
          a.stats.followed++
          a.performCoach(l2[0])
        }
        return
      }
      if (!wander) return
      a.stats.wandered = (a.stats.wandered ?? 0) + 1
      const r = rng()
      if (r < 0.45) a.buyBestMove(2)
      else if (r < 0.65) a.buyUpgradesAffordable()
      else if (r < 0.8) a.doChores()
      else if (r < 0.9) a.doIpo()
      // else: looks around, does nothing
    },
    onReturn(a) { a.claimReturnRewards() },
  }
}

export const MODELS = {
  human: (opts) => humanLike(opts, { wander: true, spontaneous: true }),
  onetap: (opts) => humanLike({ ...opts, burst: 1 }, { wander: false, spontaneous: false }),
  bot: () => ({
    nextGapMs: () => 500,
    visit(a) {
      a.stats.visits = (a.stats.visits ?? 0) + 1
      for (let round = 0; round < 6; round++) {
        const before = a.stats.firm + a.stats.upg + a.stats.branch + a.stats.cityUnlock + a.stats.ipo + a.stats.claims + a.stats.decisions + a.stats.mgr + a.stats.chores + a.stats.boosts + a.stats.golden
        a.doGolden()
        a.answerDecisions()
        a.doClaims()
        while (a.doBoost());
        a.doChores()
        a.doIpo()
        a.buyUpgradesAffordable()
        a.doCityUnlock()
        a.doBranchMove()
        a.doStepBranches()
        a.buyBestMove(5)
        for (const c of a.coachList().slice(0, 4)) {
          if (!c.ready || c.id === 'explore' || c.id === 'wait_day') continue
          if (c.id === 'hire_manager' || c.target.kind === 'rest' || c.target.kind === 'treat' || c.id === 'rival_event' || c.id === 'rival_offer') a.performCoach(c)
        }
        const after = a.stats.firm + a.stats.upg + a.stats.branch + a.stats.cityUnlock + a.stats.ipo + a.stats.claims + a.stats.decisions + a.stats.mgr + a.stats.chores + a.stats.boosts + a.stats.golden
        if (after === before) break
      }
    },
    onReturn(a) { a.claimReturnRewards() },
  }),
  idle: () => ({
    nextGapMs: (rng) => CADENCE.gap(rng, 0),
    done: false,
    visit(a) {
      if (this.done) return
      if (Object.values(a.g.producers).some((n) => n > 0)) { this.done = true; return }
      const top = a.coachList()[0]
      if (top) a.performCoach(top)
    },
    onReturn() { /* never claims */ },
  }),
}

export function makeModel(name, opts = {}) {
  const f = MODELS[name]
  if (!f) throw new Error(`unknown --model "${name}" (human|onetap|bot|idle)`)
  return { name, ...f(opts) }
}
