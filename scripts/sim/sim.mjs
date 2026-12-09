// One simulation run: (model x schedule x seed) -> result object. Runs in its OWN process (see run.mjs) so module-level
// engine state can never leak between runs; given the same code + arguments the result is bit-identical.
import { createHarness } from './harness.mjs'
import { Actor } from './actor.mjs'
import { makeModel } from './models.mjs'
import { incomeShares } from './attribution.mjs'

const FRAME = 500
const MODULES = ['ExpansionMap', 'Prestige', 'NamedManagers', 'CalendarEvents', 'CrisisEvents', 'LifeEvents', 'PrestigeTree', 'Synergies', 'Research', 'Dynasty',
  'Franchise', 'UndergroundMarket', 'Lifestyle', 'PlayerPersonality', 'PlayerSkills', 'Friendships', 'MentorEnemy', 'Education', 'Travel',
  'EmpireDepartments', 'PrestigeShop', 'Hobby', 'Career', 'GameClock', 'VictoryConditions', 'Cities']

export const CHECKPOINTS_CONTINUOUS = [5, 10, 15, 20, 30, 45, 60, 90]
export const CHECKPOINTS_SESSIONS = [1, 3, 7, 14, 21, 28]
const SESSION_START_HOURS = [9, 14, 21]   // local hour-of-day of the three sessions (first = the fake clock's 09:00 start)

const r1 = (x, d = 1) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d)

export async function runSimulation(cfg) {
  const {
    model: modelName = 'human', schedule = 'continuous', seed = 1, minutes = 90,
    days = 28, sessionsPerDay = 3, sessionMinutes = 10, modelOpts = {},
  } = cfg
  const h = await createHarness({ seed, modules: MODULES })
  const M = { ...h.mods, Econ: h.Econ, UPGRADE_BY_ID: new Map(h.Econ.UPGRADES.map((u) => [u.id, u])), gameDay: h.mods.GameClock.gameDay }
  const { GameState } = h.GS
  const { rng, clock } = h
  const model = makeModel(modelName, modelOpts)
  const t0 = process.hrtime.bigint()

  // ---------- new game (same start the onboarding produces for the default profile) ----------
  const newGame = () => {
    const g = new GameState()
    g.onboardingComplete = true
    g.money = 500
    g.setCareerJob('kurye')
    return g
  }
  let g = newGame()
  const A = new Actor(h, g)
  A.minute = () => activeMs / 60000      // IPO/tap logs use ACTIVE play minutes (offline gaps excluded)
  // PERFORMANCE PATCH (sim only): the engine's cityBonusOf rebuilds a cache-key string over every branch on EVERY call
  // (GameState.ts ~8721), making one income evaluation O(branches^2). Here the per-city bonus is memoised per
  // (virtual frame, player action, cityVer). Same values, ~10x faster late game. Disable with SIM_NO_PATCH=1.
  const patchCity = (gs) => {
    if (process.env.SIM_NO_PATCH) return
    const C = h.mods.Cities
    let memo = null
    gs.cityBonusOf = function (cityId) {
      const key = `${clock.vt}|${A.seq}|${this.cityVer}`
      if (!memo || memo.key !== key) memo = { key, bonus: new Map() }
      let v = memo.bonus.get(cityId)
      if (v === undefined) {
        const info = C.computeShare(this.cityRt(), this.cityMetaOf(cityId))
        v = C.tierBonus(C.effectiveTier(info.pct, this.cities.tiers?.[cityId] ?? 0))
        memo.bonus.set(cityId, v)
      }
      return v
    }
  }
  patchCity(g)

  // money ledger by source (wraps the engine's own recordMoneyTx on the live instance)
  const ledger = { credit: {}, debit: {} }
  const hookLedger = (gs) => {
    const orig = gs.recordMoneyTx.bind(gs)
    gs.recordMoneyTx = (amount, direction, source, earned, meta) => {
      const key = source === 'expense' && meta?.kind ? `expense:${meta.kind}` : source
      const bucket = ledger[direction]
      if (amount > 0) bucket[key] = (bucket[key] ?? 0) + amount
      return orig(amount, direction, source, earned, meta)
    }
  }
  hookLedger(g)

  // ---------- measurement state ----------
  let activeMs = 0                       // time the app was open (sum of session lengths)
  let nextVisit = 6000
  const victoryAt = {}                   // id -> { activeMin, day }
  const rows = []                        // checkpoint rows
  const dayRows = []
  const incHist = []                     // [activeMs, baseline-adjusted income]
  let noThingRun = 0, noThingMax = 0, noThingMaxAt = 0
  let noCoachRun = 0, noCoachMax = 0, noCoachMaxAt = 0
  const plateaus = { p3: { max: 0, at: 0, lastInc: 0, lastVt: 0 }, p3u45: { max: 0, at: 0, lastInc: 0, lastVt: 0 }, p1: { max: 0, at: 0, lastInc: 0, lastVt: 0 } }
  let prevRaw = 0
  const jumps = []
  let maxJump = { ratio: 0, atMin: 0 }
  let day = 0
  const sampleFastMs = schedule === 'sessions' ? 10000 : 5000

  const UP = h.Econ.UPGRADES
  const affordableMeaningful = () => {
    const { safe, g } = A
    const NBA = h.NBA
    const inc = Math.max(1, g.incomePerDay())
    const best = safe('best', () => NBA.bestPurchaseMove(g))
    if (best && best.affordable && best.gain / inc >= 0.003) return true
    const bm = safe('bm', () => g.bestBranchMove(1e9, true, 0)); if (bm && bm.gain / inc >= 0.003) return true
    for (const u of UP) {
      if (g.purchasedUpgrades.has(u.id)) continue
      if (safe('uc', () => g.upgradeCostFor(u)) > g.money) continue
      const pv = safe('up', () => g.upgradeEffectPreview(u.id)); if (pv && pv.hasEffect && !pv.blocked && pv.deltaPerDay / inc >= 0.003) return true
    }
    if (A.claimableCount() > 0 || (g.pendingBoosts ?? []).length) return true
    if (NBA.remainingCareerActions(g).length > 0 && g.career.jobId != null) return true
    if (safe('ipo', () => g.ipoProgress().ready)) return true
    if (safe('city', () => g.nextCityToUnlock?.() && g.cityUnlockStatus(g.nextCityToUnlock().id).ok)) return true
    return false
  }

  const adjIncome = () => {
    // timed boosts (baseline()) and the calendar/weekly/news multipliers (they switch by wall-clock date) are divided out:
    // a plateau is about real growth, not about a holiday ending
    const adj = (A.safe('cal', () => M.CalendarEvents.calendarPassiveMult()) ?? 1) * (A.safe('wk', () => g.weeklyGlobalMult()) ?? 1) * (A.safe('nw', () => g.marketNewsGlobalMult()) ?? 1)
    return g.baseline(() => g.incomePerDay()) / Math.max(0.01, adj)
  }

  function sampleFast() {
    const thing = affordableMeaningful()
    if (!thing) { noThingRun += sampleFastMs / 1000; if (noThingRun > noThingMax) { noThingMax = noThingRun; noThingMaxAt = (activeMs - noThingRun * 1000) / 60000 } } else noThingRun = 0
    if (schedule !== 'continuous') return          // coach sampling is expensive; only the continuous runs report it
    const top = A.coachList()[0]
    const coachReady = !!(top && top.ready && top.id !== 'explore')
    if (!coachReady) { noCoachRun += sampleFastMs / 1000; if (noCoachRun > noCoachMax) { noCoachMax = noCoachRun; noCoachMaxAt = (activeMs - noCoachRun * 1000) / 60000 } } else noCoachRun = 0
  }

  function sampleIncome() {
    const raw = g.incomePerDay()
    if (prevRaw > 0 && raw / prevRaw > 2.5 && activeMs > 8 * 60000) jumps.push({ min: r1(activeMs / 60000, 2), ratio: r1(raw / prevRaw), ipos: g.ipoCount, last: A.tapLog.slice(-3).map((x) => x.id) })
    prevRaw = raw
    const inc = adjIncome()
    incHist.push([activeMs, inc])
    const bump = (p, lim) => {
      if (lim != null && activeMs > lim) return
      if (inc >= p.lastInc * (p === plateaus.p1 ? 1.01 : 1.03)) { p.lastInc = inc; p.lastVt = activeMs }
      else if (activeMs - p.lastVt > p.max) { p.max = activeMs - p.lastVt; p.at = p.lastVt / 60000 }
    }
    bump(plateaus.p3); bump(plateaus.p3u45, 45 * 60000); bump(plateaus.p1)
  }

  function checkVictories() {
    for (const id of g.victoriesUnlocked ?? []) if (!victoryAt[id]) victoryAt[id] = { activeMin: r1(activeMs / 60000, 1), day: day + 1 }
  }

  function snapshot(label) {
    const income = g.incomePerDay()
    const br = A.safe('bi', () => g.branchIncomeTotal()) ?? 0
    const sh = A.safe('shares', () => incomeShares(g, M)) ?? { shares: {}, unattributed: 1 }
    const owned = Object.values(g.producers).filter((n) => n > 0).length
    return {
      label, activeMin: r1(activeMs / 60000, 1), day: day + 1,
      income, nw: A.safe('nw', () => g.financeNetWorth()) ?? 0, money: g.money, ipos: g.ipoCount, cities: g.cities.unlocked.length,
      branches: (g.cities.branches ?? []).length, firms: owned, units: Object.values(g.producers).reduce((a, b) => a + b, 0),
      upgrades: g.purchasedUpgrades.size, cityShare: income > 0 ? br / income : 0,
      shares: sh.shares, unattributed: sh.unattributed,
    }
  }

  // ---------- play ----------
  g.startTick()
  const playMs = (durMs) => {
    const end = clock.vt + durMs
    for (let t = clock.vt + FRAME; t <= end; t += FRAME) {
      clock.vt = t
      h.frame()
      activeMs += FRAME
      if (t >= nextVisit) { model.visit(A, rng); nextVisit = t + model.nextGapMs(rng) }
      if (activeMs % sampleFastMs === 0) sampleFast()
      if (activeMs % 10000 === 0) sampleIncome()
      if (activeMs % 60000 === 0) {
        checkVictories()
        if (schedule === 'continuous' && CHECKPOINTS_CONTINUOUS.includes(activeMs / 60000)) rows.push(snapshot(`${activeMs / 60000}m`))
      }
    }
  }

  const bootFromSave = () => {
    // The returning player: the app was closed, the save is read back and the engine's own offline path runs
    // (src/main.ts bootstrap: SaveManager.load -> state.applyOfflineEarnings(lastSaveTime) -> startTick).
    g.stopTick()
    h.dropAll()
    const data = JSON.parse(JSON.stringify(g.toJSON()))
    data.lastSaveTime = Date.now()          // SaveManager.save stamps this
    return data
  }
  const returnToGame = (data, awayMs) => {
    clock.vt += awayMs
    const ng = new GameState()
    ng.loadFrom(data)
    g = ng
    A.setGame(g)
    hookLedger(g)
    patchCity(g)
    const amount = g.applyOfflineEarnings(data.lastSaveTime)
    model.onReturn(A)
    if (g.isIntroFlowReady()) g.startTick()
    g.ensureDailyPlan()
    nextVisit = clock.vt + 2000 + rng() * 3000
    return amount
  }

  const returns = []
  if (schedule === 'continuous') {
    playMs(minutes * 60000)
    checkVictories()
  } else {
    const sessionMs = sessionMinutes * 60000
    const hours = SESSION_START_HOURS.slice(0, sessionsPerDay)
    for (day = 0; day < days; day++) {
      for (let s = 0; s < hours.length; s++) {
        const startVt = day * 86400000 + (hours[s] - SESSION_START_HOURS[0]) * 3600000
        if (!(day === 0 && s === 0)) {
          const data = bootFromSave()
          const before = g.money
          const away = Math.max(0, startVt - clock.vt)
          returnToGame(data, away)
          returns.push({ day: day + 1, awayH: r1(away / 3600000, 2), offlinePending: Math.round(g.pendingOfflineEarnings), moneyGained: Math.round(g.money - before) })
        }
        playMs(sessionMs)
        // a plateau sample at the end of each session (income at session granularity)
        checkVictories()
      }
      if (CHECKPOINTS_SESSIONS.includes(day + 1)) rows.push(snapshot(`d${day + 1}`))
      if (process.env.SIM_PROGRESS) process.stderr.write(`day ${day + 1} ${((Number(process.hrtime.bigint() - t0)) / 1e9).toFixed(0)}s income ${g.incomePerDay().toExponential(2)} ipos ${g.ipoCount} cities ${g.cities.unlocked.length} firms ${Object.values(g.producers).filter((n) => n > 0).length}\n`)
      dayRows.push({ day: day + 1, income: g.incomePerDay(), nw: A.safe('nw', () => g.financeNetWorth()) ?? 0, ipos: g.ipoCount, cities: g.cities.unlocked.length, firms: Object.values(g.producers).filter((n) => n > 0).length })
    }
  }

  // ---------- result ----------
  for (let i = 6; i < incHist.length; i++) {
    const ratio = incHist[i][1] / Math.max(1, incHist[i - 6][1])
    const atMin = incHist[i][0] / 60000
    if (atMin >= 8 && incHist[i][0] - incHist[i - 6][0] === 60000 && ratio > maxJump.ratio) maxJump = { ratio: r1(ratio, 2), atMin: r1(atMin, 1) }
  }
  const victoryProg = {}
  for (const id of ['economic', 'political', 'dynasty', 'shadow']) victoryProg[id] = r1(A.safe('vp', () => M.VictoryConditions.victoryProgress(g.victoryContext(), id)), 4)
  const final = snapshot('final')
  const ipoMinutes = A.ipoLog.map((x) => r1(x.min, 1))
  const res = {
    cfg: { model: modelName, schedule, seed, minutes: schedule === 'continuous' ? minutes : null, days: schedule === 'sessions' ? days : null, sessionsPerDay, sessionMinutes, modelOpts },
    activeMinutes: r1(activeMs / 60000, 1),
    timeline: rows.map((r) => ({ ...r, shares: undefined, unattributed: undefined })),
    shares: Object.fromEntries(rows.map((r) => [r.label, r.shares])),
    shareUnattributed: Object.fromEntries(rows.map((r) => [r.label, r.unattributed])),
    final: { ...final, shares: undefined },
    finalShares: final.shares,
    cityShareFinal: final.cityShare,
    ipoMinutes, firstIpoMin: ipoMinutes[0] ?? null, round10Min: ipoMinutes[9] ?? null,
    longestNothingAffordableSec: noThingMax, longestNothingAffordableAtMin: r1(noThingMaxAt),
    coachNotReadyMaxSec: noCoachMax, coachNotReadyAtMin: r1(noCoachMaxAt),
    plateauMaxSec: r1(plateaus.p3.max / 1000, 0), plateauAtMin: r1(plateaus.p3.at),
    plateauUpTo45MinSec: r1(plateaus.p3u45.max / 1000, 0), plateau1PctMaxSec: r1(plateaus.p1.max / 1000, 0),
    maxMinuteJump: maxJump, bigJumps: jumps.slice(0, 20),
    victory: { unlocked: victoryAt, progress: victoryProg },
    stats: A.stats, interactions: A.calls,
    moneyFlow: Object.fromEntries(['credit', 'debit'].map((d) => [d, Object.fromEntries(Object.entries(ledger[d]).map(([k, v]) => [k, Math.round(v)]))])),
    days: dayRows, returns: returns.length ? returns.slice(0, 5).concat(returns.slice(-2)) : undefined,
    errors: A.errors,
    wallSeconds: r1(Number(process.hrtime.bigint() - t0) / 1e9, 1),
  }
  res.interactionsPerHour = Object.fromEntries(Object.entries(A.calls).map(([k, v]) => [k, r1(v / Math.max(1 / 60, activeMs / 3600000), 2)]))
  await h.close()
  return res
}
