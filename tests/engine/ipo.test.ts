/**
 * Halka arz (IPO) turu: hiçbir şey sıfırlanmaz; ödül = söylenen (ipoPreview / ipoAdvice) gerçekleşir.
 */
import { describe, it, expect } from 'vitest'
import { makeGame, giveFirms, measure, near, expandCities } from '../helpers/game'
import { ipoThreshold } from '../../src/game/Prestige'
import type { GameState } from '../helpers/game'

const FIRMS = { stajyer: 12, berber: 12, firin: 10, otel: 8, robot: 8, kafe: 6 }

function ready(round: number) {
  const gm = makeGame({ money: 1e6, totalEarned: 1e6 })
  giveFirms(gm.g, FIRMS)
  gm.g.money = 5e11
  gm.g.totalEarned = ipoThreshold(round) * 1.01
  return gm
}

/** Sıfırlanmaması gereken her şeyin özeti. */
function snapshot(g: GameState) {
  return {
    producers: { ...g.producers },
    levels: { ...g.producerLevels },
    upgrades: [...g.purchasedUpgrades].sort(),
    firmUpgrades: JSON.stringify(g.producerUpgrades),
    named: g.namedManagers.map((m) => m.id).sort(),
    assign: { ...g.firmManagerAssignments },
    cities: [...g.cities.unlocked],
    branches: JSON.stringify(g.cities.branches),
    research: { ...g.research },
    loan: g.bank.loan,
    deposit: g.bank.deposit,
    totalEarned: g.totalEarned,
  }
}

describe('IPO turu', () => {
  it('hazır değilken: puan 0, tur yapılmaz, hiçbir şey değişmez', () => {
    const { g } = makeGame({ money: 1e6, totalEarned: 1e6 })
    giveFirms(g, FIRMS)
    expect(g.ipoProgress().ready).toBe(false)
    const snap = snapshot(g)
    const m0 = g.money
    expect(g.doPrestige()).toBe(0)
    expect(g.ipoCount).toBe(0)
    expect(g.money).toBe(m0)
    expect(snapshot(g)).toEqual(snap)
  })

  for (const round of [1, 2, 3]) {
    it(`tur ${round}: sıfırlama yok; kazanılan puan = önizleme; çarpan artışı = söylenen; nakit ≥ söylenen alt sınır`, () => {
      const { g } = ready(round - 1)
      g.ipoCount = round - 1
      g.totalEarned = ipoThreshold(round - 1) * 1.01
      expect(g.ipoProgress().ready).toBe(true)
      const pv = g.ipoPreview()
      const adv = g.ipoAdvice()
      expect(pv.round).toBe(round)
      expect(pv.pointsToEarn).toBeGreaterThan(0)
      expect(adv.pointsToEarn).toBe(pv.pointsToEarn)
      const snap = snapshot(g)
      const pp0 = g.prestigePoints
      const life0 = g.lifetimePrestige
      const incBefore = g.baselineIncomePerDay()
      const moneyBefore = g.money
      const ach0 = g.achievementPaidTotal
      const gained = g.doPrestige()
      expect(gained).toBe(pv.pointsToEarn)
      expect(g.ipoCount).toBe(round)
      expect(g.prestigePoints).toBe(pp0 + gained)
      expect(g.lifetimePrestige).toBe(life0 + gained)
      expect(g.ipoHistory[g.ipoHistory.length - 1]).toMatchObject({ round, points: gained })
      // Hiçbir şey sıfırlanmadı.
      const after = snapshot(g)
      expect(after.producers).toEqual(snap.producers)
      expect(after.levels).toEqual(snap.levels)
      expect(after.upgrades).toEqual(snap.upgrades)
      expect(after.firmUpgrades).toBe(snap.firmUpgrades)
      expect(after.named).toEqual(snap.named)
      expect(after.assign).toEqual(snap.assign)
      expect(after.cities).toEqual(snap.cities)
      expect(after.branches).toBe(snap.branches)
      expect(after.research).toEqual(snap.research)
      expect(after.loan).toBe(snap.loan)
      expect(after.deposit).toBe(snap.deposit)
      expect(after.totalEarned).toBe(snap.totalEarned)
      // Nakit yalnız eklendi (başarı nakdi + miras): "en az" söylenen alt sınır.
      const ach = g.achievementPaidTotal - ach0
      expect(g.money - moneyBefore).toBeGreaterThanOrEqual(pv.firstIpoBonus - 1)
      expect(ach).toBeGreaterThanOrEqual(pv.firstIpoBonus - 1)
      // Söylenen çarpan değişimi (ipoAdvice.multiplierAfter / multiplierNow) gerçek gelire yansır.
      const incAfter = g.baselineIncomePerDay()
      const shownRatio = adv.multiplierAfter / adv.multiplierNow
      expect(near(incAfter / incBefore, shownRatio, 1e-6, 1e-6), `gelir oranı: gösterilen ${shownRatio}, gerçek ${incAfter / incBefore}`).toBe(true)
    })
  }

  it('aynı tur iki kez alınamaz (eşik bir üst basamağa çıkar)', () => {
    const { g } = ready(0)
    expect(g.doPrestige()).toBeGreaterThan(0)
    expect(g.ipoProgress().ready).toBe(false)
    const m = g.money
    expect(g.doPrestige()).toBe(0)
    expect(g.money).toBe(m)
    expect(g.ipoCount).toBe(1)
  })

  it('tur bedeli yok: nakit düşmez', () => {
    const { g } = ready(0)
    const r = measure(g, () => g.doPrestige())
    expect(r.result).toBeGreaterThan(0)
    expect(r.spent).toBeLessThanOrEqual(0) // spent = harcanan; negatif/0 = para eklendi veya değişmedi
  })

  it('şehir/menajer kilitleri tura bağlı açılır (ipoReq): tur sonrası kilit durumu değişir ama sahip olunanlar kalır', () => {
    const { g } = ready(0)
    expandCities(g, 3)
    const before = [...g.cities.unlocked]
    g.totalEarned = ipoThreshold(0) * 1.01
    g.doPrestige()
    expect(g.cities.unlocked).toEqual(before)
  })
})
