// Income share per system ("system inventory").
//
// incomePerDay = SUM over firms of  base * owned * PRODUCT(producer factors) * passiveMultiplier()
// The engine exposes the producer factors itself (producerIncomeFactors) so those are exact. passiveMultiplier()
// (globalMultiplier x research x day/night x ...) has no breakdown in the engine, so `passiveComponents` lists its
// terms by calling the engine's own helper functions; the product is CHECKED against the engine's passiveMultiplier()
// and any difference is reported as `unattributed` (a non-zero value means the engine added a multiplier this file
// does not know about yet - add it to passiveComponents).
//
// Because the model is purely multiplicative, a factor's share is its LOG share: for one firm
//   extra_i = income - base*owned   (everything above the plain firm income)
//   share(f) = extra_i * ln(m_f) / ln(total multiplier of that firm)
// A penalty (m < 1) gets a NEGATIVE share. Shares of all systems + firms_base add up to 100% of income.

export const GROUPS = {
  firms_base: 'firms base',
  upgrades: 'upgrades (shop)', upgrades_global: 'upgrades (shop)',
  firm_upgrades: 'firm levels/upgrades', firm_level: 'firm levels/upgrades', firm_maxed: 'firm levels/upgrades', tier_efficiency: 'firm levels/upgrades',
  soft_cap: 'soft cap (engine)',
  manager: 'managers',
  branch: 'branches/cities', city: 'branches/cities',
  ipo_rounds: 'IPO rounds',
  prestige_points: 'prestige points',
  boosts: 'boosts',
  research: 'research', edu_research: 'research', hobby_research: 'research', travel_research: 'research', background_research: 'research', heir_research: 'research',
  departments: 'departments', departments_global: 'departments', departments_research: 'departments',
  synergy: 'synergies', synergy_global: 'synergies',
  wellbeing: 'lifestyle/wellbeing', lifestyle_vehicle: 'lifestyle/wellbeing', home_research: 'lifestyle/wellbeing', market_saturation: 'lifestyle/wellbeing', day_night: 'lifestyle/wellbeing',
}
export const groupOf = (id) => GROUPS[id] ?? 'other'

export function passiveComponents(g, M) {
  const c = []
  const add = (id, v) => { if (Number.isFinite(v) && v !== 1) c.push([id, v]); else if (!Number.isFinite(v)) c.push([id, 1]) }
  const day = M.gameDay(g.gameTimeMs)
  let mult = 1
  const push = (id, v) => { add(id, v); mult *= v }
  push('prestige_points', g.prestigeIncomeMultiplier() * (1 + M.PrestigeTree.prestigeMultBonus(g.prestigeTree)))
  push('ipo_rounds', g.ipoRoundsFactor(g.ipoCount))
  let ug = 1
  for (const id of g.purchasedUpgrades) { const u = M.UPGRADE_BY_ID.get(id); if (u?.effect === 'global_mult') ug *= u.value }
  push('upgrades_global', ug)
  let boosts = 1
  if (g.baselineProjection === 0) {
    if (Date.now() < g.adIncomeBoostUntil) boosts *= 2
    if (Date.now() < g.shopBoostUntil) boosts *= 1.5
    if (g.getEventBoostActive()) boosts *= 3
    if (Date.now() < g.crisisHoldBonusUntil) boosts *= 1.4
  }
  push('boosts', boosts)
  push('synergy_global', 1 + M.Synergies.globalSynergyBonus(g.producers) * M.Research.researchSynergyMultiplier(g.research) * g.weeklySynergyMult())
  push('prestige_points', 1 + M.PrestigeTree.passiveBonus(g.prestigeTree))
  if (g.hasCodexLegalComplete()) push('codex', 1.05)
  if (g.ownerFlag('income_x2')) push('owner_flag', 2)
  push('market_news', g.marketNewsGlobalMult())
  push('weekly_event', g.weeklyGlobalMult())
  const D = M.Dynasty
  const trait = D.activeDynastyTrait(g.dynasty)
  let dyn = 1 + (D.traitPassiveMult(trait) - 1) * D.spouseSatisfactionMult(g.dynasty)
  dyn *= 1 + D.heirCareerPassiveBonus(g.dynasty)
  if (M.PrestigeTree.hasNode(g.prestigeTree, 'dynasty_1') && (trait === 'merchant' || trait === 'diplomat')) dyn *= 1.05
  dyn *= 1 + g.legacyMonuments.length * 0.004
  dyn *= 1 + D.dynastyGenerationBonus(g.dynasty.generation)
  push('dynasty', dyn)
  push('crisis', g.crisisIncomeFactor())
  push('calendar', M.CalendarEvents.calendarPassiveMult())
  push('franchise', 1 + M.Franchise.franchiseIncomeBonus(g.franchises))
  let ugm = 1
  for (const act of g.undergroundMarketActive) { const d = M.UndergroundMarket.undergroundActionDef(act); if (d.incomeMult) ugm *= 1 + d.incomeMult }
  push('underground_market', ugm)
  push('vip_pass', g.vipPassIncomeBonus())
  push('wellbeing', g.wellbeingIncomeFactor())
  push('lifestyle_vehicle', M.Lifestyle.lifestyleVehicleIncomeMult(g.lifestyle))
  push('market_saturation', g.marketSaturationPenalty())
  if (g.annualFocusBonus === 'work' && day <= g.annualFocusBonusUntilDay) push('annual_focus', 1.1)
  push('personality', M.PlayerPersonality.personalityIncomeMult(g.personality))
  push('skills', M.PlayerSkills.skillPassiveMult(g.playerSkills))
  if (day <= g.dailyReadBonusUntilDay) push('daily_read', 1.05)
  push('friendship', M.Friendships.friendshipIncomeMult(g.friendships))
  push('mentor_enemy', M.MentorEnemy.mentorIncomeMult(g.mentorEnemy) * M.MentorEnemy.enemyIncomePenalty(g.mentorEnemy))
  push('education', M.Education.educationIncomeMult(g.education))
  push('travel', 1 + M.Travel.travelIncomeBonus(g.travel, day))
  const { temiz, acımasız, gölge } = g.characterAlignment
  const pathMax = Math.max(temiz, acımasız, gölge)
  push('character_path', (pathMax >= 6 ? 1.05 : 1) * (pathMax >= 12 ? 1.05 : 1))
  push('departments_global', 1 + M.EmpireDepartments.pazarlamaGlobalBonus(g.departments['pazarlama'] ?? 0))
  const softCap = 8 + g.ipoCount * M.Prestige.IPO_LADDER.softCapPerRound
  if (mult > softCap) { const f = (softCap + (mult - softCap) * 0.25) / mult; c.push(['soft_cap', f]); mult *= f }
  // passiveMultiplier() terms outside globalMultiplier()
  const r = M.Research.researchPassiveBonus(g.research)
  if (r !== 1) c.push(['research', r])
  const dn = 1 + g.dayNightPassiveBonus(); if (dn !== 1) c.push(['day_night', dn])
  if (g.prestigeShopPurchased.includes('passive_bonus_15')) c.push(['prestige_points', M.PrestigeShop.PASSIVE_BONUS_SHOP_MULT])
  const terms = {
    edu_research: M.Education.educationResearchBonus(g.education),
    hobby_research: M.Hobby.hobbyResearchBonus(g.hobby),
    travel_research: M.Travel.travelResearchBonus(g.travel, day),
    home_research: M.Lifestyle.homeRoomResearchBonus(g.lifestyle),
    background_research: (M.Career.backgroundDef(g.characterBackground)?.researchBonus ?? 0) + g.profileResearchBonus,
    heir_research: (g.activeHeirRole()?.researchBonus ?? 0) + g.heirCareerEffects().research,
    departments_research: M.EmpireDepartments.argeBonus(g.departments['arge'] ?? 0),
  }
  const sum = Object.values(terms).reduce((a, b) => a + b, 0)
  if (sum !== 0) {
    const tot = 1 + sum
    for (const [id, v] of Object.entries(terms)) if (v !== 0) c.push([id, Math.pow(tot, v / sum)])   // ln-share proportional to the additive term
  }
  return c
}

/** Returns { income, shares: { id: fraction of income }, unattributed } at the current state. Pure read. */
export function incomeShares(g, M) {
  const comps = passiveComponents(g, M)
  const compProd = comps.reduce((a, [, v]) => a * v, 1)
  const actualPassive = g.passiveMultiplier()
  const unattr = actualPassive > 0 && compProd > 0 ? actualPassive / compProd : 1
  if (Math.abs(Math.log(unattr)) > 1e-6) comps.push(['unattributed', unattr])
  const lnComps = comps.map(([id, v]) => [id, Math.log(v)])
  const lnPassive = Math.log(actualPassive > 0 ? actualPassive : 1)
  let income = 0
  const acc = { firms_base: 0 }
  for (const def of M.Econ.PRODUCERS) {
    const f = g.producerIncomeFactors(def)
    if (f.owned === 0) continue
    let mProd = 1
    for (const x of f.factors) mProd *= x.mult
    const base = f.base * f.owned
    const inc = base * mProd * f.passiveMult
    if (!(inc > 0)) continue
    income += inc
    acc.firms_base += base
    const extra = inc - base
    const lnTot = Math.log(mProd) + Math.log(f.passiveMult)
    if (Math.abs(lnTot) < 1e-12) continue
    for (const x of f.factors) { if (x.mult === 1) continue; acc[x.id] = (acc[x.id] ?? 0) + extra * Math.log(x.mult) / lnTot }
    // passiveMult share split by its components (their logs sum to ln(passive) because `unattributed` closes the gap)
    const lnP = Math.log(f.passiveMult)
    if (lnP !== 0 && Math.abs(lnPassive) > 1e-12) {
      for (const [id, l] of lnComps) acc[id] = (acc[id] ?? 0) + extra * (l / lnPassive * lnP) / lnTot
    }
  }
  const shares = {}
  if (income > 0) for (const [k, v] of Object.entries(acc)) shares[k] = v / income
  return { income, shares, unattributed: Math.abs(Math.log(unattr)) > 1e-6 ? unattr : 1 }
}

/** Collapse fine ids into the GROUPS columns. */
export function groupShares(shares) {
  const out = {}
  for (const [k, v] of Object.entries(shares)) { const gname = groupOf(k); out[gname] = (out[gname] ?? 0) + v }
  return out
}
