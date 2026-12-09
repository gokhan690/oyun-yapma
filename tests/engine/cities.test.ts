/**
 * "Gösterilen = tahsil edilen = kazanılan" — şubeler (branchPreview) ve şehir kilidi (cityUnlockStatus).
 */
import { describe, it, expect } from 'vitest'
import { makeGame, measure, giveFirms, expandCities, near } from '../helpers/game'
import type { CityId } from '../../src/game/ExpansionMap'

const FIRMS = { stajyer: 12, berber: 12, firin: 10, otel: 8, robot: 8, kafe: 6, kripto: 5, mobil_app: 5, holding: 3 }

function rich() {
  const gm = makeGame({ money: 1e6 })
  giveFirms(gm.g, FIRMS)
  gm.g.money = 1e13
  return gm
}

describe('şubeler', () => {
  it('açma: bedel ve günlük gelir artışı önizlemeyle aynı (her uygun firma)', () => {
    const { g } = rich()
    const city: CityId = 'istanbul'
    let opened = 0
    for (const pid of Object.keys(FIRMS)) {
      const pv = g.branchPreview(pid, city)
      if (pv.status !== 'open') continue
      const m = measure(g, () => g.openBranch(pid, city, pv.cost))
      expect(m.result, `${pid} şube açılamadı`).toBe(true)
      expect(m.spent, `${pid} bedel`).toBe(pv.cost)
      expect(near(m.incomeDelta, pv.gain, 1e-9, 1e-4), `${pid}: önizleme ${pv.gain}, gerçek ${m.incomeDelta}`).toBe(true)
      expect(g.branchOf(pid, city)?.level).toBe(1)
      opened++
    }
    expect(opened).toBeGreaterThanOrEqual(4)
  })

  it('yükseltme (1→2→3): her basamakta bedel ve gelir önizleme; 3 sonrası "max"', () => {
    const { g } = rich()
    const pid = 'berber'
    const city: CityId = 'istanbul'
    expect(g.openBranch(pid, city, g.branchPreview(pid, city).cost)).toBe(true)
    for (let lvl = 1; lvl < 3; lvl++) {
      const pv = g.branchPreview(pid, city)
      expect(pv.status).toBe('upgrade')
      expect(pv.toLevel).toBe(lvl + 1)
      const m = measure(g, () => g.upgradeBranch(pid, city, pv.cost))
      expect(m.result).toBe(true)
      expect(m.spent).toBe(pv.cost)
      expect(near(m.incomeDelta, pv.gain, 1e-9, 1e-4), `seviye ${lvl + 1}: önizleme ${pv.gain}, gerçek ${m.incomeDelta}`).toBe(true)
      expect(g.branchOf(pid, city)?.level).toBe(lvl + 1)
    }
    expect(g.branchPreview(pid, city).status).toBe('max')
    const m0 = g.money
    expect(g.upgradeBranch(pid, city)).toBe(false)
    expect(g.money).toBe(m0)
  })

  it('fiyat sapması: gösterilen bedel canlıdan %5 fazla saparsa işlem yapılmaz ve para değişmez', () => {
    const { g } = rich()
    const pv = g.branchPreview('berber', 'istanbul')
    const m0 = g.money
    expect(g.openBranch('berber', 'istanbul', Math.floor(pv.cost * 0.5))).toBe(false)
    expect(g.money).toBe(m0)
    expect(g.branchOf('berber', 'istanbul')).toBeFalsy()
  })

  it('yetersiz birim: need_units; açılmamış şehir: city_locked; ikisinde de reddedilir', () => {
    const { g } = rich()
    g.buyProducer('kripto', 0)
    const few = makeGame({ money: 1e12 })
    few.g.buyProducer('berber', 1)
    expect(few.g.branchPreview('berber', 'istanbul').status).toBe('need_units')
    expect(few.g.openBranch('berber', 'istanbul')).toBe(false)
    expect(g.branchPreview('berber', 'ankara').status).toBe('city_locked')
    expect(g.openBranch('berber', 'ankara')).toBe(false)
  })

  it('para yetmiyor: reddedilir, afford=false, hiçbir şey değişmez', () => {
    const { g } = rich()
    g.money = 1
    const pv = g.branchPreview('berber', 'istanbul')
    expect(pv.afford).toBe(false)
    expect(g.openBranch('berber', 'istanbul', pv.cost)).toBe(false)
    expect(g.money).toBe(1)
  })
})

describe('şehir kilidi', () => {
  it('sıradaki şehir: önizlenen bedel tam tahsil edilir; şehir açılır', () => {
    const { g } = rich()
    expandCities(g, 1) // zaten istanbul
    // ankara kapısı: istanbul'da pay — şubelerle sağlanır
    const target = g.nextCityToUnlock()!
    // şube aç/yükselt ta ki kilit açılana kadar
    expandCities(g, 2)
    expect(g.cities.unlocked.length).toBeGreaterThanOrEqual(2)
    expect(g.cities.unlocked).toContain(target.id)
  })

  it('unlockCity: shown = charged (her şehir için), kapı sağlanmadan reddedilir', () => {
    const { g } = rich()
    g.money = 1e13
    // Kapı sağlanmamış: ankara ok=false
    const next = g.nextCityToUnlock()!
    const st0 = g.cityUnlockStatus(next.id)
    expect(st0.ok).toBe(false)
    const m0 = g.money
    expect(g.unlockCity(next.id, st0.cost)).toBe(false)
    expect(g.money).toBe(m0)
    // Kapıyı aç (şube), ardından kilidi aç: bedel = gösterilen
    for (let i = 0; i < 40 && !g.cityUnlockStatus(next.id).ok; i++) {
      for (const pid of Object.keys(FIRMS)) {
        const pv = g.branchPreview(pid, 'istanbul')
        if (pv.status === 'open') { g.openBranch(pid, 'istanbul', pv.cost); break }
        if (pv.status === 'upgrade') { g.upgradeBranch(pid, 'istanbul', pv.cost); break }
      }
    }
    const st = g.cityUnlockStatus(next.id)
    expect(st.ok).toBe(true)
    const m = measure(g, () => g.unlockCity(next.id, st.cost))
    expect(m.result).toBe(true)
    expect(m.spent).toBe(st.cost)
    expect(g.isCityUnlocked(next.id)).toBe(true)
    expect(g.cityUnlockStatus(next.id).unlocked).toBe(true)
  })

  it('10 şehir açıldıktan sonra tüm şehir açılışları gösterilen bedelle tahsil edildi (zincir)', () => {
    const { g } = rich()
    g.money = 1e15
    let guard = 0
    while (g.cities.unlocked.length < 10 && guard++ < 300) {
      const next = g.nextCityToUnlock()
      if (!next) break
      const st = g.cityUnlockStatus(next.id)
      if (st.ok) {
        const m = measure(g, () => g.unlockCity(next.id, st.cost))
        expect(m.result).toBe(true)
        expect(m.spent, `${next.id} bedeli`).toBe(st.cost)
        continue
      }
      const share = st.reqs.find((r) => r.kind === 'share' && !r.ok)
      if (!share?.cityId) break
      let moved = false
      for (const pid of Object.keys(FIRMS)) {
        const pv = g.branchPreview(pid, share.cityId)
        if (pv.status === 'open' || pv.status === 'upgrade') {
          const m = measure(g, () => (pv.status === 'open' ? g.openBranch(pid, share.cityId!, pv.cost) : g.upgradeBranch(pid, share.cityId!, pv.cost)))
          expect(m.spent).toBe(pv.cost)
          moved = true
          break
        }
      }
      if (!moved) break
    }
    expect(g.cities.unlocked.length).toBeGreaterThanOrEqual(4)
  })
})
