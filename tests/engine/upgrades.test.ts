/**
 * "Gösterilen = tahsil edilen = kazanılan" — firma geliştirmeleri (firmUpgradeStatus) ve genel yükseltmeler
 * (upgradeEffectPreview). Arayüz bu iki yardımcıyı ön izleme için çağırır.
 */
import { describe, it, expect } from 'vitest'
import { makeGame, measure, giveFirms, PRODUCER_BY_ID, near } from '../helpers/game'
import { firmUpgradesForProducer } from '../../src/game/FirmUpgrades'
import { UPGRADES } from '../../src/game/Economy'

const MID = { stajyer: 8, berber: 8, firin: 6, otel: 5, robot: 5, kafe: 4, kripto: 3, futbol_amateur: 2 }

describe('firma geliştirmeleri (firmUpgradeStatus → buyFirmUpgrade)', () => {
  for (const id of ['berber', 'otel', 'kripto', 'futbol_amateur', 'bahis']) {
    it(`${id}: her geliştirme için bedel + gelir değişimi gösterilenle aynı`, () => {
      const { g } = makeGame({ money: 1e15 })
      g.buyProducer(id, 3)
      const def = PRODUCER_BY_ID.get(id)!
      const ups = firmUpgradesForProducer(def)
      expect(ups.length).toBeGreaterThan(0)
      for (const u of ups) {
        const st = g.firmUpgradeStatus(id, u.id)
        expect(st.canBuy, `${id}/${u.id} ${st.code}`).toBe(true)
        expect(st.cost).toBe(g.firmUpgradeCostFor(def, u.id))
        const before = Math.round(g.producerIncome(def))
        expect(st.incomeBefore).toBe(before)
        const m = measure(g, () => g.buyFirmUpgrade(id, u.id))
        expect(m.result).toBe(true)
        expect(m.spent, `${id}/${u.id} tahsilat`).toBe(st.cost)
        const after = Math.round(g.producerIncome(def))
        expect(after, `${id}/${u.id} gelir`).toBe(st.incomeAfter)
        expect(g.firmUpgradeStatus(id, u.id).code).toBe('already_purchased')
      }
    })
  }

  it('ikinci kez alınamaz, para yetmeyince alınamaz, sahip olmadan alınamaz; hiçbirinde para değişmez', () => {
    const { g } = makeGame({ money: 1e12 })
    const uid = firmUpgradesForProducer(PRODUCER_BY_ID.get('berber')!)[0].id
    expect(g.buyFirmUpgrade('berber', uid)).toBe(false) // sahip değil
    expect(g.firmUpgradeStatus('berber', uid).code).toBe('not_owned')
    g.buyProducer('berber', 2)
    expect(g.buyFirmUpgrade('berber', uid)).toBe(true)
    const m = g.money
    expect(g.buyFirmUpgrade('berber', uid)).toBe(false)
    expect(g.money).toBe(m)
    const uid2 = firmUpgradesForProducer(PRODUCER_BY_ID.get('berber')!)[1].id
    g.money = 1
    expect(g.firmUpgradeStatus('berber', uid2).code).toBe('insufficient_money')
    expect(g.buyFirmUpgrade('berber', uid2)).toBe(false)
    expect(g.money).toBe(1)
  })
})

describe('genel yükseltmeler (upgradeEffectPreview → buyUpgrade)', () => {
  it('uygun her yükseltme: bedel = upgradeCostFor, gelir farkı = önizleme', () => {
    const { g } = makeGame({ money: 1e6 })
    giveFirms(g, MID)
    g.money = 1e13
    let checked = 0
    for (let round = 0; round < 4; round++) {
      for (const u of g.availableUpgrades()) {
        const pv = g.upgradeEffectPreview(u.id)
        if (pv.blocked) continue
        const cost = g.upgradeCostFor(u)
        const m = measure(g, () => g.buyUpgrade(u.id))
        if (!m.result) continue
        checked++
        expect(m.spent, `${u.id} tahsilat`).toBe(cost)
        expect(near(m.incomeDelta, pv.deltaPerDay, 1e-9, 1e-6), `${u.id}: önizleme ${pv.deltaPerDay}, gerçek ${m.incomeDelta}`).toBe(true)
        expect(g.purchasedUpgrades.has(u.id)).toBe(true)
      }
    }
    expect(checked).toBeGreaterThan(10)
  })

  it('hedef firması olmayan yükseltme: önizleme "target_missing", satın alma reddedilir, para değişmez', () => {
    const { g } = makeGame({ money: 1e12 })
    const orphan = UPGRADES.find((u) => u.effect === 'producer_mult' && u.producerId && !g.producers[u.producerId])
    expect(orphan).toBeTruthy()
    expect(g.upgradeEffectPreview(orphan!.id).blocked).toBe('target_missing')
    const m = g.money
    expect(g.buyUpgrade(orphan!.id)).toBe(false)
    expect(g.money).toBe(m)
  })

  it('para yetmiyorsa reddedilir; zaten alınmışsa önizleme "bought"', () => {
    const { g } = makeGame({ money: 1e6 })
    giveFirms(g, MID)
    g.money = 1e13
    const u = g.availableUpgrades()[0]
    expect(g.buyUpgrade(u.id)).toBe(true)
    expect(g.upgradeEffectPreview(u.id).blocked).toBe('bought')
    const u2 = g.availableUpgrades()[0]
    g.money = 0
    expect(g.buyUpgrade(u2.id)).toBe(false)
    expect(g.money).toBe(0)
  })
})
