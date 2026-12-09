/**
 * "Gösterilen = tahsil edilen = kazanılan" — firma satın alma ve seviye.
 * Arayüzün ön izleme için çağırdığı motor yardımcıları (producerCostFor, producerIncomeBuyDelta,
 * countMaxAffordable, firmLevelUpStatus) GERÇEK satın alma sonucuyla karşılaştırılır.
 */
import { describe, it, expect } from 'vitest'
import { makeGame, measure, setWall, wallNow, PRODUCER_BY_ID, near } from '../helpers/game'
import type { GameState, ProducerDef } from '../helpers/game'

const firm = (id: string): ProducerDef => PRODUCER_BY_ID.get(id)!

/** Önizleme (maliyet + firma gelir artışı) → gerçek satın alma → karşılaştır. */
function checkBuy(g: GameState, id: string, qty: number): { units: number } {
  const def = firm(id)
  const owned = g.producers[id] ?? 0
  const want = Math.min(qty, g.producerUnitsLeft(id))
  const shownCost = g.producerCostFor(def, owned, want)
  const shownGain = g.producerIncomeBuyDelta(def, want)
  const incBefore = g.baseline(() => g.producerIncome(def))
  const m = measure(g, () => g.buyProducer(id, qty))
  expect(m.result).toBe(true)
  expect(g.producers[id]).toBe(owned + want)
  expect(m.spent, `${id}×${qty} tahsilat`).toBe(shownCost)
  const incAfter = g.baseline(() => g.producerIncome(def))
  expect(near(incAfter - incBefore, shownGain, 1e-9, 1e-6), `${id}×${qty} gelir artışı: gösterilen ${shownGain}, gerçek ${incAfter - incBefore}`).toBe(true)
  return { units: want }
}

describe('firma alımı: 1× / 10× / 100× / Maks', () => {
  for (const id of ['stajyer', 'berber', 'otel', 'robot']) {
    it(`${id}: 1× ucuz`, () => {
      const { g } = makeGame({ money: 5e9 })
      checkBuy(g, id, 1)
    })
    it(`${id}: 10× orta (zaten 5 adet sahip)`, () => {
      const { g } = makeGame({ money: 5e9 })
      expect(g.buyProducer(id, 5)).toBe(true)
      checkBuy(g, id, 10)
    })
    it(`${id}: 100× azami adede kırpılır, yalnız alınan kadar ödenir`, () => {
      const { g } = makeGame({ money: 5e15 })
      const max = g.producerMaxUnits(id)
      expect(g.buyProducer(id, max - 3)).toBe(true)
      const { units } = checkBuy(g, id, 100)
      expect(units).toBe(3)
      expect(g.isProducerMaxed(id)).toBe(true)
    })
  }

  it('azami adedin üstü: alım reddedilir, para değişmez', () => {
    const { g } = makeGame({ money: 5e15 })
    const max = g.producerMaxUnits('berber')
    g.buyProducer('berber', max)
    const m0 = g.money
    expect(g.buyProducer('berber', 1)).toBe(false)
    expect(g.money).toBe(m0)
    expect(g.producerUnitsLeft('berber')).toBe(0)
  })

  it('para yetmiyor: alım reddedilir, hiçbir şey değişmez', () => {
    const { g } = makeGame({ money: 5 })
    const before = JSON.stringify(g.toJSON().producers)
    expect(g.buyProducer('stajyer', 1)).toBe(false)
    expect(g.money).toBe(5)
    expect(JSON.stringify(g.toJSON().producers)).toBe(before)
    expect(g.countMaxAffordable('stajyer')).toBe(0)
    expect(g.buyMaxProducer('stajyer')).toBe(0)
  })

  it('Maks: countMaxAffordable kadar alır ve tam o kadar öder; bir birim daha alınamaz', () => {
    const { g } = makeGame({ money: 50_000 })
    const def = firm('berber')
    const n = g.countMaxAffordable('berber')
    expect(n).toBeGreaterThan(1)
    const shown = g.producerCostFor(def, 0, n)
    expect(shown).toBeLessThanOrEqual(g.money)
    expect(g.producerCostFor(def, 0, n + 1)).toBeGreaterThan(g.money)
    const m = measure(g, () => g.buyMaxProducer('berber'))
    expect(m.result).toBe(n)
    expect(m.spent).toBe(shown)
  })

  it('Maks, kapasiteye yakın: kalan kapasiteyle sınırlı', () => {
    const { g } = makeGame({ money: 5e15 })
    const max = g.producerMaxUnits('firin')
    g.buyProducer('firin', max - 2)
    expect(g.countMaxAffordable('firin')).toBe(2)
    const shown = g.producerCostFor(firm('firin'), max - 2, 2)
    const m = measure(g, () => g.buyMaxProducer('firin'))
    expect(m.result).toBe(2)
    expect(m.spent).toBe(shown)
  })

  it('Maks, kapasite dolu: 0 alır', () => {
    const { g } = makeGame({ money: 5e15 })
    g.buyProducer('firin', g.producerMaxUnits('firin'))
    expect(g.countMaxAffordable('firin')).toBe(0)
    expect(g.buyMaxProducer('firin')).toBe(0)
  })

  it('art arda tek alımlar: her birinde gösterilen = tahsil edilen (itibar çarpanı araya girse de)', () => {
    const { g } = makeGame({ money: 5e12 })
    for (let i = 0; i < 12; i++) checkBuy(g, 'berber', 1)
  })

  it('Pazartesi ilk alım indirimi: paket fiyatı indirimliyse tahsilat da indirimli (gösterilen = tahsil edilen)', () => {
    const { g } = makeGame({ money: 5e12 })
    const def = firm('berber')
    const normal = g.producerCostFor(def, 0, 1) // Çarşamba: indirim yok
    setWall(wallNow() + 5 * 86_400_000) // Çarşamba + 5 gün = Pazartesi
    const shown = g.producerCostFor(def, 0, 1)
    expect(shown).toBeLessThan(normal)
    const m = measure(g, () => g.buyProducer('berber', 1))
    expect(m.spent).toBe(shown)
  })

  it('maksimuma ulaşan firma kalıcı gelir bonusu verir (firmMaxedBonus), önizleme bunu içerir', () => {
    const { g } = makeGame({ money: 5e15 })
    const max = g.producerMaxUnits('stajyer')
    g.buyProducer('stajyer', max - 1)
    const def = firm('stajyer')
    const shown = g.producerIncomeBuyDelta(def, 1)
    const before = g.baseline(() => g.producerIncome(def))
    g.buyProducer('stajyer', 1)
    const after = g.baseline(() => g.producerIncome(def))
    expect(near(after - before, shown, 1e-9, 1e-6)).toBe(true)
    expect(g.firmMaxedBonus('stajyer')).toBeGreaterThan(0)
  })
})

describe('firma seviyesi', () => {
  it('level-up: gösterilen bedel ve gelir = gerçek', () => {
    const { g } = makeGame({ money: 5e9 })
    g.buyProducer('berber', 5)
    const def = firm('berber')
    for (let i = 0; i < 4; i++) {
      const st = g.firmLevelUpStatus(def)
      expect(st.canLevelUp).toBe(true)
      expect(st.cost).toBe(g.firmLevelUpCostFor(def))
      const m = measure(g, () => g.levelUpFirm('berber'))
      expect(m.result).toBe(true)
      expect(m.spent).toBe(st.cost)
      expect(g.producerLevel('berber')).toBe(st.nextLevel)
      const inc = g.baseline(() => g.producerIncome(def))
      expect(near(inc, st.nextIncome, 1e-9, 1e-6), `seviye ${st.nextLevel} geliri`).toBe(true)
    }
  })

  it('level-up: para yetmiyorsa reddedilir (reason=insufficient), hiçbir şey değişmez', () => {
    const { g } = makeGame({ money: 1e9 })
    g.buyProducer('berber', 3)
    g.money = 1
    const st = g.firmLevelUpStatus(firm('berber'))
    expect(st.reason).toBe('insufficient')
    expect(g.levelUpFirm('berber')).toBe(false)
    expect(g.money).toBe(1)
    expect(g.producerLevel('berber')).toBe(1)
  })

  it('level-up: firmaya sahip değilken reddedilir', () => {
    const { g } = makeGame({ money: 1e12 })
    expect(g.firmLevelUpStatus(firm('otel')).reason).toBe('not_owned')
    expect(g.levelUpFirm('otel')).toBe(false)
  })
})
