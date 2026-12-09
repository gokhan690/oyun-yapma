/**
 * Sağlamlık: 30 oyun günü boyunca rastgele (geçerli) eylemlerle NaN/negatif para olmaz; attentionItems()
 * eylemi imkânsız bir öğe döndürmez.
 */
import { describe, it, expect } from 'vitest'
import { makeGame, seeded, PRODUCERS, saveAndReload } from '../helpers/game'
import type { GameState, Game } from '../helpers/game'
import { NAMED_MANAGERS } from '../../src/game/NamedManagers'
import { firmUpgradesForProducer } from '../../src/game/FirmUpgrades'
import { DEPARTMENTS } from '../../src/game/EmpireDepartments'
import { TASK_DEFS } from '../../src/game/DailyPlan'

type Rnd = () => number
const pick = <T,>(r: Rnd, a: readonly T[]): T | undefined => (a.length ? a[Math.floor(r() * a.length)] : undefined)

/** Her eylem GEÇERLİ girdiyle çağrılır (arayüz önizlemesinin izin verdiği). Dönüş: eylem adı. */
function randomAction(gm: Game, r: Rnd): string {
  const g = gm.g
  const owned = PRODUCERS.filter((p) => (g.producers[p.id] ?? 0) > 0)
  const buyable = PRODUCERS.filter((p) => !p.illegal && g.producerUnitsLeft(p.id) > 0 && g.unlockedProducers().some((u) => u.id === p.id))
  switch (Math.floor(r() * 16)) {
    case 0: case 1: {
      const p = pick(r, buyable)
      if (!p) return 'noop'
      const q = pick(r, [1, 10, 100, 'max'] as const)!
      if (q === 'max') g.buyMaxProducer(p.id)
      else if (g.producerCostFor(p, g.producers[p.id] ?? 0, Math.min(q, g.producerUnitsLeft(p.id))) <= g.money) g.buyProducer(p.id, q)
      return 'buy'
    }
    case 2: { const p = pick(r, owned); if (p && g.firmLevelUpStatus(p).canLevelUp) g.levelUpFirm(p.id); return 'level' }
    case 3: {
      const u = pick(r, g.availableUpgrades())
      if (u && g.upgradeCostFor(u) <= g.money) g.buyUpgrade(u.id)
      return 'upgrade'
    }
    case 4: {
      const p = pick(r, owned)
      if (!p) return 'noop'
      const up = pick(r, firmUpgradesForProducer(p))
      if (up && g.firmUpgradeStatus(p.id, up.id).canBuy) g.buyFirmUpgrade(p.id, up.id)
      return 'firmupgrade'
    }
    case 5: {
      const m = pick(r, NAMED_MANAGERS.filter((x) => x.role === 'economic'))
      const p = pick(r, owned)
      if (m && p && g.managerHireStatus(p.id, m.id).canAssign) g.assignFirmManager(p.id, m.id)
      return 'assign'
    }
    case 6: {
      const m = pick(r, g.namedManagers)
      if (!m) return 'noop'
      const k = Math.floor(r() * 3)
      if (k === 0) g.takeBackNamedManager(m.id)
      else if (k === 1) { const p = pick(r, owned); if (p && g.previewManagerChange(m.id, p.id).ok) g.moveNamedManager(m.id, p.id) } else g.fireNamedManager(m.id)
      return 'mgrchange'
    }
    case 7: {
      const city = pick(r, g.cities.unlocked)
      const p = pick(r, owned)
      if (!city || !p) return 'noop'
      const pv = g.branchPreview(p.id, city)
      if (pv.afford && pv.status === 'open') g.openBranch(p.id, city, pv.cost)
      else if (pv.afford && pv.status === 'upgrade') g.upgradeBranch(p.id, city, pv.cost)
      return 'branch'
    }
    case 8: { const n = g.nextCityToUnlock(); if (n) { const st = g.cityUnlockStatus(n.id); if (st.ok) g.unlockCity(n.id, st.cost) } return 'city' }
    case 9: {
      const k = Math.floor(r() * 4)
      if (k === 0) g.bankTakeLoan(Math.max(1, g.maxAvailableLoan() * r()))
      else if (k === 1) g.bankRepayLoan(Math.max(1, g.bank.loan * r()))
      else if (k === 2) g.bankDeposit(Math.max(1, g.money * r() * 0.5))
      else g.bankWithdraw(Math.max(1, g.bank.deposit * r()))
      return 'bank'
    }
    case 10: {
      const p = pick(r, owned)
      if (p) g.sellProducer(p.id, 1 + Math.floor(r() * Math.min(5, g.producers[p.id] ?? 1)))
      return 'sell'
    }
    case 11: g.executeUndo(); return 'undo'
    case 12: claimAll(g); return 'claim'
    case 13: if (g.ipoProgress().ready) g.doPrestige(); return 'ipo'
    case 14: { for (const d of DEPARTMENTS) if (r() < 0.2 && g.departmentUpgradeCostFor(d.id) <= g.money) g.upgradeDepartment(d.id); return 'dept' }
    default: gm.days(1 + Math.floor(r() * 2)); return 'wait'
  }
}

function claimAll(g: GameState): void {
  for (const it of g.attentionItems()) {
    if (!it.kind.startsWith('reward_')) continue
    switch (it.kind) {
      case 'reward_daily': g.claimDailyReward(); break
      case 'reward_daily_goal': g.claimDailyGoalReward(); break
      case 'reward_weekly': g.claimWeeklyReward(); break
      case 'reward_campaign': g.claimCampaignStep(); break
      case 'reward_mission': g.claimMission(it.id.replace('mission:', '')); break
      case 'reward_offline': g.claimOfflineReward(g.offlineRewardSettlementAt ?? 0, 1); break
      case 'reward_comeback': g.claimComebackBonus(1); break
      case 'reward_bankruptcy': g.claimBankruptcyRecovery(1); break
      case 'reward_chest': if (g.luckyChestReady) g.openLuckyChest(); else g.openPaidChest(); break
      case 'reward_boost': g.activatePendingBoost(it.sub!); break
      case 'reward_department': g.claimDepartmentTask(it.sub as never); break
      case 'reward_daily_task': g.claimDailyTask(it.sub as never); break
      case 'reward_daily_bonus': g.claimDailyCompletionBonus(); break
      case 'reward_season': { const t = g.season.xp; void t; for (let k = 1; k <= 60; k++) { g.claimSeasonTier(k, 'free'); if (g.season.premiumUnlocked) g.claimSeasonTier(k, 'premium') } break }
    }
  }
}

function assertSane(g: GameState, ctx: string): void {
  const fin = (v: number, n: string): void => { expect(Number.isFinite(v), `${ctx}: ${n}=${v}`).toBe(true) }
  fin(g.money, 'money'); fin(g.totalEarned, 'totalEarned'); fin(g.incomePerDay(), 'incomePerDay')
  expect(g.money, `${ctx}: money negatif`).toBeGreaterThanOrEqual(0)
  expect(g.incomePerDay(), `${ctx}: incomePerDay negatif`).toBeGreaterThanOrEqual(0)
  expect(g.bank.loan, `${ctx}: loan`).toBeGreaterThanOrEqual(0)
  expect(g.bank.deposit, `${ctx}: deposit`).toBeGreaterThanOrEqual(0)
  fin(g.bank.loan, 'loan'); fin(g.bank.deposit, 'deposit')
  for (const [id, n] of Object.entries(g.producers)) {
    expect(Number.isInteger(n) && n >= 0, `${ctx}: producers[${id}]=${n}`).toBe(true)
    expect(n, `${ctx}: ${id} azami adedi aştı`).toBeLessThanOrEqual(Math.max(g.producerMaxUnits(id), 0))
  }
  const vals = Object.values(g.firmManagerAssignments)
  expect(new Set(vals).size, `${ctx}: menajer iki firmada`).toBe(vals.length)
  for (const [f, m] of Object.entries(g.firmManagerAssignments)) {
    expect(g.producers[f] ?? 0, `${ctx}: ${m} sahipsiz ${f} firmasında`).toBeGreaterThan(0)
    expect(g.isNamedManagerHired(m), `${ctx}: atanmış menajer kadroda değil`).toBe(true)
  }
}

describe('rastgele eylemlerle 30 oyun günü (5 tohum)', () => {
  for (const seed of [11, 22, 33, 44, 55]) {
    it(`tohum ${seed}: NaN yok, para negatif olmaz, değişmezler korunur`, () => {
      const r = seeded(seed * 977)
      const gm = makeGame({ seed, money: 5e4, totalEarned: 5e7 })
      const { g } = gm
      g.career.isEntrepreneur = true
      assertSane(g, 'başlangıç')
      const counts = new Map<string, number>()
      const dayEnd = 30 * 12
      let guard = 0
      while (g.gameTimeMs < dayEnd * 1000 && guard++ < 5000) {
        const a = randomAction(gm, r)
        counts.set(a, (counts.get(a) ?? 0) + 1)
        assertSane(g, `tohum ${seed} adım ${guard} (${a})`)
        // her adımda küçük zaman ilerlemesi → 30 günün tamamı akar
        if (guard % 3 === 0) gm.seconds(2)
      }
      expect(g.gameTimeMs).toBeGreaterThanOrEqual(dayEnd * 1000)
      // Oyun gerçekten oynandı: çeşitli eylemler denendi.
      expect(counts.size).toBeGreaterThan(8)
      expect(counts.get('buy') ?? 0).toBeGreaterThan(0)
    })
  }
})

/** Öğenin eylemini bir KOPYA üzerinde dener; yapılamıyorsa hata metni döner. */
function impossible(g: GameState, it: ReturnType<GameState['attentionItems']>[number]): string | null {
  const c = saveAndReload(g)
  c.career.isEntrepreneur = g.career.isEntrepreneur
  const sub = it.sub ?? ''
  const fail = (m: string): string => `${it.kind} ${it.id}: ${m}`
  switch (it.kind) {
    case 'firm_buy': return c.buyProducer(sub, 1) ? null : fail('buyProducer false')
    case 'firm_levelup': return c.levelUpFirm(sub) ? null : fail('levelUpFirm false')
    case 'city_unlock': { const st = c.cityUnlockStatus(sub as never); return st.ok && c.unlockCity(sub as never, st.cost) ? null : fail('unlockCity false') }
    case 'city_branch': {
      const [city, firm] = sub.split(':') as [never, string]
      const pv = c.branchPreview(firm, city)
      if (!pv.afford) return fail('afford=false')
      return (pv.status === 'open' ? c.openBranch(firm, city, pv.cost) : pv.status === 'upgrade' ? c.upgradeBranch(firm, city, pv.cost) : false) ? null : fail('branch false')
    }
    case 'department_upgrade': return c.upgradeDepartment(sub as never) ? null : fail('upgradeDepartment false')
    case 'manager_idle': {
      for (const p of PRODUCERS) if ((c.producers[p.id] ?? 0) > 0 && !c.firmManagerAssignments[p.id] && c.assignFirmManager(p.id, sub).ok) return null
      return fail('atanabilir firma yok')
    }
    case 'reward_daily': return c.claimDailyReward() > 0 ? null : fail('0')
    case 'reward_daily_goal': return c.claimDailyGoalReward() > 0 ? null : fail('0')
    case 'reward_weekly': return c.claimWeeklyReward() > 0 ? null : fail('0')
    case 'reward_campaign': return c.claimCampaignStep() ? null : fail('null')
    case 'reward_mission': { const r = c.claimMission(it.id.replace('mission:', '')); return r.money > 0 || r.boostMinutes > 0 ? null : fail('0') }
    case 'reward_offline': return c.claimOfflineReward(c.offlineRewardSettlementAt ?? 0, 1) > 0 ? null : fail('0')
    case 'reward_bankruptcy': return c.claimBankruptcyRecovery(1) > 0 ? null : fail('0')
    case 'reward_comeback': return c.claimComebackBonus(1) > 0 ? null : fail('0')
    case 'reward_department': return c.claimDepartmentTask(sub as never) ? null : fail('false')
    case 'reward_daily_task': return c.claimDailyTask(sub as never) ? null : fail('false')
    case 'reward_daily_bonus': return c.claimDailyCompletionBonus() ? null : fail('false')
    case 'reward_boost': return c.activatePendingBoost(sub) ? null : fail('false')
    case 'reward_chest': return (c.luckyChestReady ? c.openLuckyChest() : c.openPaidChest()) ? null : fail('null')
    case 'reward_season': { let any = false; for (let k = 1; k <= 60; k++) { any = c.claimSeasonTier(k, 'free') || any; if (c.season.premiumUnlocked) any = c.claimSeasonTier(k, 'premium') || any } return any ? null : fail('hiçbir kademe alınamadı') }
    case 'ipo_ready': return c.doPrestige() > 0 ? null : fail('0')
    default: return null // karar/olay/kariyer öğeleri: salt bilgi satırları
  }
}

describe('attentionItems(): imkânsız eylemli öğe yok', () => {
  for (const seed of [3, 5, 8]) {
    it(`tohum ${seed}: oyun boyunca her öğenin eylemi gerçekten yapılabilir`, () => {
      const r = seeded(seed * 313)
      const gm = makeGame({ seed, money: 5e4, totalEarned: 5e7 })
      const { g } = gm
      g.career.isEntrepreneur = true
      const bad: string[] = []
      const kinds = new Set<string>()
      let checks = 0
      for (let step = 0; step < 400 && checks < 7; step++) {
        randomAction(gm, r)
        if (step % 25 === 24) {
          gm.days(2)
          const items = g.attentionItems()
          for (const it of items.slice(0, 8)) {
            kinds.add(it.kind)
            const e = impossible(g, it)
            if (e) bad.push(`adım ${step}: ${e}`)
          }
          checks++
        }
      }
      expect(bad).toEqual([])
      expect(kinds.size).toBeGreaterThan(1)
    })
  }

  it('TASK_DEFS ile günlük plan görev kimlikleri tutarlı (öğe kimlikleri çözülebilir)', () => {
    const { g } = makeGame({ money: 1e6 })
    g.ensureDailyPlan()
    for (const id of g.dailyPlan!.taskIds) expect(TASK_DEFS.some((d) => d.id === id)).toBe(true)
  })
})
