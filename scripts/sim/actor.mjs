// Everything a player can DO, expressed as the same engine calls the UI makes. Models (models.mjs) decide WHEN and WHAT.
// Every state-changing call goes through `this.P` (a counting facade): the counts feed the "interactions per hour"
// column of the module inventory. Reads use the raw state `this.g`.

export class Actor {
  constructor(h, g) {
    this.h = h
    this.NBA = h.NBA
    this.Econ = h.Econ
    this.mods = h.mods
    this.errors = []
    this.seq = 0               // bumps on every player action (used by the sim's cityBonusOf memo)
    this.calls = {}            // engine method name -> number of player-initiated calls
    this.stats = { firm: 0, upg: 0, branch: 0, cityUnlock: 0, ipo: 0, boosts: 0, mgr: 0, chores: 0, claims: 0, decisions: 0, golden: 0, offline: 0, comeback: 0, ctaKinds: {}, decisionKinds: {} }
    this.ipoLog = []
    this.tapLog = []
    this.setGame(g)
  }

  setGame(g) {
    this.g = g
    const calls = this.calls
    const self = this
    this.P = new Proxy(g, {
      get(t, k) {
        const v = t[k]
        if (typeof v !== 'function') return v
        return (...a) => { self.seq++; const r = v.apply(t, a); if (r !== false && r !== 0 && r !== null) calls[k] = (calls[k] ?? 0) + 1; return r }   // failed attempts (false/0/null) are not interactions
      },
    })
  }

  minute() { return this.h.clock.vt / 60000 }
  safe(label, fn) { try { return fn() } catch (e) { if (this.errors.length < 20) this.errors.push(`${label}: ${e.message}`); return null } }

  // ---------- reads ----------
  claimableCount() {
    return (this.safe('attn', () => this.g.attentionItems()) ?? []).filter((i) => i.kind.startsWith('reward_') && i.kind !== 'reward_boost' && i.kind !== 'reward_bankruptcy').length
  }
  coachList() { return this.safe('nba', () => this.NBA.computeNextActions(this.g)) ?? [] }
  hasPendingDecision() {
    const g = this.g
    return !!(g.hasPendingDeath?.() || (g.activeCrisis && !g.activeCrisis.resolved) || g.hasUnresolvedLifeEvent?.() || (g.pendingDecisions?.length ?? 0) > 0 || (g.activeRivalEvents?.length ?? 0) > 0 || g.pendingRivalOffer)
  }

  // ---------- claims ("Hepsini al" and the reward queue) ----------
  doClaims() {
    const { g, P, safe } = this
    const s = this.stats
    let n = 0
    for (let k = 0; k < 20 && (g.chestTickets > 0 || g.luckyChestReady); k++) { if (g.luckyChestReady) safe('lucky', () => P.openLuckyChest()); else safe('paid', () => P.openPaidChest()); n++ }
    for (const dd of ['operasyon', 'finans', 'pazarlama', 'hukuk', 'arge', 'lojistik', 'guvenlik', 'aile_ofisi']) if (safe('deptT', () => g.departmentTaskReady(dd)) && safe('deptC', () => P.claimDepartmentTask(dd))) n++
    if (safe('daily', () => g.canClaimDaily())) { const v = safe('cd', () => P.claimDailyReward()); if (v > 0) n++ }
    const dg = safe('dgp', () => g.dailyGoalRewardPreview()); if (dg > 0) { const v = safe('cdg', () => P.claimDailyGoalReward()); if (v > 0) n++ }
    if (safe('camp', () => P.claimCampaignStep())) n++
    for (const id of this.NBA.readyDailyTaskIds(g)) if (safe('dt', () => P.claimDailyTask(id))) n++
    if (safe('dcb', () => P.claimDailyCompletionBonus())) n++
    for (const m of [...(g.missions ?? [])]) if (!m.claimed && m.progress >= m.target && safe('mis', () => P.claimMission(m.id))) n++
    if (g.weekly && !g.weekly.claimed && g.weekly.progress >= g.weekly.target && safe('wk', () => P.claimWeeklyReward()) > 0) n++
    if (g.season) {
      for (let t = 1; t <= 60; t++) {
        if (safe('s', () => P.claimSeasonTier(t, 'free'))) n++
        if (g.season?.premiumUnlocked && safe('sp', () => P.claimSeasonTier(t, 'premium'))) n++
      }
    }
    s.claims += n
    return n
  }
  doBoost() { const b = (this.g.pendingBoosts ?? [])[0]; if (b && this.safe('boost', () => this.P.activatePendingBoost(b.id))) { this.stats.boosts++; return true } return false }
  /** Reward queue on returning: take the offline-earnings card and the comeback card at x1 (no rewarded ad). */
  claimReturnRewards() {
    const { g, P, safe } = this
    let taken = 0
    if (g.hasPendingOfflineReward?.()) { const m = safe('offl', () => P.claimOfflineReward(g.offlineRewardSettlementAt, 1)); if (m > 0) { this.stats.offline += m; taken++ } }
    if (g.hasPendingComeback?.()) { const m = safe('comeback', () => P.claimComebackBonus(1)); if (m > 0) { this.stats.comeback += m; taken++ } }
    return taken
  }
  /** Golden event pop-up: tap it when it shows. */
  doGolden() { if (this.safe('ge', () => this.g.getNextGoldenEventInMs?.() === 0) && this.safe('cg', () => this.P.claimGoldenEvent())) { this.stats.golden++; return true } return false }

  // ---------- spending ----------
  doChores() { let n = 0; for (const id of this.NBA.remainingCareerActions(this.g)) if (this.safe('career', () => this.P.doCareerAction(id))) n++; this.stats.chores += n; return n }
  buyBestMove(maxN = 3) {
    let did = 0
    for (let k = 0; k < maxN; k++) {
      const best = this.safe('best', () => this.NBA.bestPurchaseMove(this.g))
      if (!best || !best.affordable) break
      const ok = best.kind === 'buy' ? this.safe('buy', () => this.P.buyProducer(best.producerId, 1)) : this.safe('lvl', () => this.P.levelUpFirm(best.producerId))
      if (!ok) break
      did++
    }
    this.stats.firm += did
    return did
  }
  /** Empire > upgrades page: buy affordable ones with a visible effect, cheapest first. */
  buyUpgradesAffordable() {
    const { g, safe } = this
    let did = 0
    for (const u of [...this.Econ.UPGRADES].sort((a, b) => a.cost - b.cost)) {
      if (g.purchasedUpgrades.has(u.id)) continue
      if (safe('uc', () => g.upgradeCostFor(u)) > g.money) continue
      const pv = safe('up', () => g.upgradeEffectPreview(u.id))
      if (!pv || !pv.hasEffect || pv.blocked || pv.deltaPerDay <= 0) continue
      if (safe('bu', () => this.P.buyUpgrade(u.id))) did++
    }
    this.stats.upg += did
    return did
  }
  doCityUnlock() {
    const nx = this.g.nextCityToUnlock?.(); if (!nx) return false
    const st = this.g.cityUnlockStatus(nx.id); if (!st.ok) return false
    const ok = !!this.safe('unlock', () => this.P.unlockCity(nx.id, st.cost)); if (ok) this.stats.cityUnlock++
    return ok
  }
  doBranchMove(maxPayback = 45) {
    const bm = this.safe('bm', () => this.g.bestBranchMove(maxPayback, true, 0)); if (!bm) return false
    const ok = !!this.safe('br', () => (bm.status === 'open' ? this.P.openBranch(bm.producerId, bm.cityId, bm.cost) : this.P.upgradeBranch(bm.producerId, bm.cityId, bm.cost)))
    if (ok) this.stats.branch++
    return ok
  }
  doStepBranches() {   // map "next step" row: open the cheapest-payback affordable branch in the target city
    const st = this.safe('step', () => this.g.cityNextStep()); if (!st || st.kind !== 'branches') return false
    let best = null
    for (const pid of Object.keys(this.g.producers)) {
      const pv = this.safe('pv', () => this.g.branchPreview(pid, st.cityId))
      if (pv && pv.status === 'open' && pv.afford && pv.gain > 0 && (!best || pv.payback < best.pv.payback)) best = { pid, pv }
    }
    const ok = !!(best && this.safe('so', () => this.P.openBranch(best.pid, st.cityId, best.pv.cost)))
    if (ok) this.stats.branch++
    return ok
  }
  doRestOrTreat(t) {
    if (t.kind === 'rest') return !!this.safe('rest', () => this.P.buyWellbeing?.(t.activityId))
    if (t.kind === 'treat') return !!this.safe('treat', () => this.P.treatDisease?.(t.diseaseId))
    return false
  }
  doHireManager(sub) {
    const pid = String(sub ?? '').split(':')[2]; if (!pid) return false
    let best = null
    for (const m of this.mods.NamedManagers.NAMED_MANAGERS) {
      if (m.role !== 'economic') continue
      const st = this.safe('mh', () => this.g.managerHireStatus(pid, m.id)); if (!st || !st.canAssign || !(st.netDailyDelta > 0)) continue
      const outlay = st.hireCost + st.reassignFee, pb = outlay > 0 ? outlay / st.netDailyDelta : 0
      if (!best || pb < best.pb) best = { id: m.id, pb }
    }
    const ok = !!(best && this.safe('am', () => this.P.assignFirmManager(pid, best.id))?.ok)
    if (ok) this.stats.mgr++
    return ok
  }
  doIpo() {
    const { g, safe } = this
    if (!safe('ipoR', () => g.ipoProgress().ready)) return false
    const before = { min: this.minute(), income: g.incomePerDay(), nw: g.financeNetWorth() }
    if (safe('prestige', () => this.P.doPrestige()) != null) { this.ipoLog.push({ ...before, round: g.ipoCount }); this.stats.ipo++; return true }
    return false
  }

  /** Perform the Home-coach card the way its button does. */
  performCoach(top) {
    const t = top.target
    const s = this.stats
    s.ctaKinds[top.id] = (s.ctaKinds[top.id] ?? 0) + 1
    const g = this.g
    const i0 = g.baseline(() => g.incomePerDay()), m0 = g.money
    switch (t.kind) {
      case 'buy': if (this.safe('b', () => this.P.buyProducer(t.producerId, t.count ?? 1))) s.firm++; break
      case 'branchBatch': for (const mv of t.moves) { if (this.safe('bb', () => (mv.upgrade ? this.P.upgradeBranch(mv.producerId, t.cityId, mv.quote) : this.P.openBranch(mv.producerId, t.cityId, mv.quote)))) s.branch++ } break
      case 'level': if (this.safe('l', () => this.P.levelUpFirm(t.producerId))) s.firm++; break
      case 'upgrade': if (this.safe('u', () => this.P.buyUpgrade(t.upgradeId))) s.upg++; break
      case 'branch': if (this.safe('br', () => (t.upgrade ? this.P.upgradeBranch(t.producerId, t.cityId, t.quote) : this.P.openBranch(t.producerId, t.cityId, t.quote)))) s.branch++; break
      case 'careerAll': this.doChores(); break
      case 'claimAll': this.doClaims(); while (this.doBoost()); break      // "Hepsini al" also activates boosts + opens chests
      case 'openCity': this.doCityUnlock(); break
      case 'unlockCity': if (this.safe('uc', () => this.P.unlockCity(t.cityId, t.quote))) s.cityUnlock++; break
      case 'rest': case 'treat': this.doRestOrTreat(t); break
      case 'tab':
        if (top.id === 'hire_manager') this.doHireManager(t.sub)
        else if (top.id === 'rival_event' || top.id === 'rival_offer') this.answerDecisions({ only: 'rival' })
        else if (t.tab === 'firms') this.buyBestMove(3)
        else if (t.tab === 'career') this.doChores()
        else if (t.tab === 'home') this.doClaims()
        else if (t.tab === 'market') this.doIpo()
        else if (t.tab === 'empire') {
          if (top.id === 'city_step') this.doStepBranches()
          else if (top.id === 'branch') this.doBranchMove()
          else if (top.id === 'department' || top.id === 'save_city' || top.id === 'city') this.doCityUnlock()
        }
        break
    }
    const i1 = g.baseline(() => g.incomePerDay())
    this.tapLog.push({ min: Math.floor(this.minute()), id: top.id, promised: top.money?.income ?? null, actual: i1 - i0, promisedCost: top.money?.cost ?? null, cost: m0 - g.money, inc0: i0 })
  }

  // ---------- decisions: decision modals, life events, rival events, crises ----------
  /** Simple policy: always pick the FIRST choice the player can afford. Returns how many decisions were answered. */
  answerDecisions({ only = null } = {}) {
    const { g, P, safe } = this
    const s = this.stats
    let n = 0
    const note = (k) => { n++; s.decisions++; s.decisionKinds[k] = (s.decisionKinds[k] ?? 0) + 1 }
    if (!only || only === 'death') {
      if (safe('death', () => g.hasPendingDeath())) {
        const sum = g.deathSummary()
        const ok = sum.canSucceed && sum.candidates.length ? safe('succ', () => P.successionToChild(sum.candidates[0].id)) : safe('heirless', () => P.resolveDeathWithoutHeir())
        if (ok) note('death')
      }
    }
    if (!only || only === 'crisis') {
      const c = g.activeCrisis
      if (c && !c.resolved) {
        const def = this.mods.CrisisEvents.crisisDef(c.crisisId)
        const pick = def.choices.find((ch) => { const cost = safe('cc', () => g.crisisChoiceCost(c.crisisId, ch.id)) ?? 0; return cost <= 0 || g.canAfford(cost) })
        if (pick && safe('crisis', () => P.resolveCrisis(pick.id))) note('crisis')
      }
    }
    if (!only || only === 'life') {
      for (const u of safe('ule', () => g.unresolvedLifeEvents()) ?? []) {
        const def = this.mods.LifeEvents.LIFE_EVENTS.find((e) => e.id === u.eventId); if (!def) continue
        const pick = def.choices.find((ch) => { const ef = safe('lce', () => g.lifeEventChoiceEffect(def.id, ch.id)); return ef && (ef.moneyDelta >= 0 || g.canAfford(-ef.moneyDelta)) })
        if (pick) { safe('life', () => P.resolveLifeEventChoice(def.id, pick.id)); note('life_event') }
      }
      for (const d of [...(g.pendingDecisions ?? [])]) {
        if (d.type === 'annual_summary' || d.type === 'age_milestone') { if (safe('focus', () => P.applyAnnualFocus('work', d.type === 'annual_summary' ? { type: d.type, year: d.year } : { type: d.type, age: d.age }))) note(d.type) }
        else if (d.type === 'marriage_crisis') { const cost = g.marriageCrisisCost(); safe('marr', () => P.resolveMarriageCrisis(g.canAfford(cost))); note('marriage_crisis') }
      }
    }
    if (!only || only === 'rival') {
      for (const ev of [...(g.activeRivalEvents ?? [])]) {
        const r = ev.responses.find((x) => !(x.cost > 0) || g.canAfford(x.cost))
        if (r && safe('rival', () => P.resolveRivalEvent(ev.id, r.id))) note('rival_event')
      }
      if (g.pendingRivalOffer && Date.now() <= g.pendingRivalOffer.expiresAt && safe('roffer', () => P.acceptRivalAllianceOffer())) note('rival_offer')
    }
    if (!only) {
      const m = g.mentorEnemy
      if (m?.enemyId && !m.enemyResolved) {
        const opt = safe('eo', () => g.enemyResolveOptions().options.find((o) => g.money >= o.cost))
        if (opt && safe('enemy', () => P.resolveEnemy(opt.method))) note('enemy')
      }
      for (const c of g.dynasty?.children ?? []) if (g.childCrisisInfo(c.id).active && safe('child', () => P.resolveChildCrisis(c.id))) note('child_crisis')
    }
    return n
  }
}
