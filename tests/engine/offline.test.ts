/**
 * Çevrimdışı kazanç: kartta gösterilen (pendingOfflineEarnings + dayanak) = talepte kredilenen.
 * Beklenen değer bağımsız hesaplanır: Σ firma geliri/gün × min(yokluk, üst sınır) / 1 oyun günü.
 */
import { describe, it, expect } from 'vitest'
import { makeGame, giveFirms, measure, advanceWall, PRODUCERS, wallNow } from '../helpers/game'
import { MS_PER_GAME_DAY } from '../../src/game/GameClock'

const FIRMS = { stajyer: 10, berber: 10, firin: 8, otel: 6, robot: 5 }
const MIN = 60_000
const HOUR = 3_600_000
const DAY = 24 * HOUR

function game() {
  const gm = makeGame({ money: 1e6, totalEarned: 5e5 })
  giveFirms(gm.g, FIRMS)
  gm.g.money = 1e9
  gm.g.lastSaveTime = wallNow()
  return gm
}

describe('çevrimdışı kazanç', () => {
  for (const [label, away] of [['10 dk', 10 * MIN], ['3 sa', 3 * HOUR], ['26 sa', 26 * HOUR], ['5 gün', 5 * DAY]] as const) {
    it(`${label}: gösterilen = bağımsız hesap = kredilenen; kazanç sayılmaz`, () => {
      const { g } = game()
      const last = g.lastSaveTime
      const cap = g.offlineCapMs()
      advanceWall(away)
      // Gelir DÖNÜŞ anındaki değerle hesaplanır (takvim olayı çarpanı gün değişince değişebilir).
      const perDay = PRODUCERS.reduce((s, p) => s + g.producerIncome(p), 0)
      const shown = g.applyOfflineEarnings(last)
      const expected = Math.floor((perDay * Math.min(away, cap)) / MS_PER_GAME_DAY)
      expect(Math.abs(shown - expected), `${label}: gösterilen ${shown}, beklenen ${expected}`).toBeLessThanOrEqual(2)
      expect(g.hasPendingOfflineReward()).toBe(true)
      // Kartın dayanağı (süre × oran, üst sınır) ödemeyle tutarlı
      const basis = g.offlineRewardBasis()!
      expect(basis.awayMs).toBe(away)
      expect(Math.abs(basis.gameDays * basis.perGameDay - shown)).toBeLessThanOrEqual(2)
      expect(g.offlineCapMs()).toBe(cap)
      // Talep: kredilenen = gösterilen taban tutar (kasa + başarı nakdi ayrımıyla)
      const te = g.totalEarned
      const base = Math.floor(g.pendingOfflineEarnings)
      const m = measure(g, () => g.claimOfflineReward(g.offlineRewardSettlementAt!, 1))
      expect(m.result).toBe(base)
      expect(m.credited).toBe(base)
      expect(g.totalEarned).toBe(te) // offline nakit totalEarned'e yazılmaz
      expect(g.hasPendingOfflineReward()).toBe(false)
      // ikinci talep: 0
      expect(g.claimOfflineReward(g.offlineRewardSettlementAt ?? 0, 1)).toBe(0)
    })
  }

  it('üst sınır: 5 günlük yokluk 26 saatten fazla ödemez (sınıra takılıyorsa) ve sınır gösterileni aşmaz', () => {
    const a = game()
    const b = game()
    const lastA = a.g.lastSaveTime
    const lastB = b.g.lastSaveTime
    advanceWall(26 * HOUR)
    const x = a.g.applyOfflineEarnings(lastA)
    // b'yi 5 gün ileri: saat geri alınamaz (clockFloor), bu yüzden aynı duvar saatinden devam ederiz
    advanceWall(5 * DAY - 26 * HOUR)
    const y = b.g.applyOfflineEarnings(lastB)
    expect(y).toBeGreaterThanOrEqual(x)
    const cap = b.g.offlineCapMs()
    const perDay = PRODUCERS.reduce((s, p) => s + b.g.producerIncome(p), 0)
    expect(y).toBeLessThanOrEqual(Math.floor((perDay * cap) / MS_PER_GAME_DAY) + 2)
  })

  it('reklamla ×2: gösterilen toplam = kredilenen', () => {
    const { g } = game()
    const last = g.lastSaveTime
    advanceWall(3 * HOUR)
    g.applyOfflineEarnings(last)
    const base = Math.floor(g.pendingOfflineEarnings)
    const shownTotal = Math.floor(base * 2)
    const m = measure(g, () => g.claimOfflineReward(g.offlineRewardSettlementAt!, 2))
    expect(m.result).toBe(shownTotal)
    expect(m.credited).toBe(shownTotal)
  })

  it('2 dakikadan kısa yokluk ödül açmaz', () => {
    const { g } = game()
    const last = g.lastSaveTime
    advanceWall(60_000)
    g.applyOfflineEarnings(last)
    expect(g.hasPendingOfflineReward()).toBe(false)
  })

  it('aynı pencere ikinci kez sayılmaz (yeniden yükleme ödülü katlamaz)', () => {
    const { g } = game()
    const last = g.lastSaveTime
    advanceWall(3 * HOUR)
    const first = g.applyOfflineEarnings(last)
    const again = g.applyOfflineEarnings(last)
    expect(again).toBe(first)
  })

  it('beklemede talep edilmemiş ödül, yeni yokluk üstüne eklenir (kaybolmaz)', () => {
    const { g } = game()
    const last = g.lastSaveTime
    advanceWall(3 * HOUR)
    const first = g.applyOfflineEarnings(last)
    const mid = g.lastSaveTime
    advanceWall(3 * HOUR)
    const second = g.applyOfflineEarnings(mid)
    expect(second).toBeGreaterThan(first)
  })
})
