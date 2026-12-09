/**
 * Ödül talepleri: kartta gösterilen tutar (motorun salt-okunur önizlemesi + başarı payı önizlemesi)
 * = talepte kredilenen. Önizleme çağrıları arayüzün (opportunities.ts / RefRewardQueue.ts) kullandıklarıyla aynı.
 */
import { describe, it, expect } from 'vitest'
import { makeGame, giveFirms, measure } from '../helpers/game'
import type { GameState } from '../helpers/game'
import { rewardForTier } from '../../src/game/SeasonPass'
import { TASK_DEFS, dailyCompletionBonusAmount } from '../../src/game/DailyPlan'
import { readyDailyTaskIds } from '../../src/game/NextBestAction'
import { yesterdayLocalKey } from '../../src/game/dateUtils'
import { DEPARTMENTS } from '../../src/game/EmpireDepartments'

const FIRMS = { stajyer: 10, berber: 10, firin: 8, otel: 6, robot: 5 }

function game() {
  const gm = makeGame({ money: 1e6, totalEarned: 5e5 })
  giveFirms(gm.g, FIRMS)
  gm.g.money = 1e9
  return gm
}

/** Talebi çalıştır; (taban tutar, başarı payı) ölç ve gösterilenle karşılaştır. */
function claim(g: GameState, shownBase: number, achOpts: Parameters<GameState['achievementPayoutIfEarned']>[1], run: () => number): number {
  const achShown = g.achievementPayoutIfEarned(shownBase, achOpts)
  const a0 = g.achievementPaidTotal
  const m0 = g.money
  const got = run()
  const achReal = g.achievementPaidTotal - a0
  expect(got, 'talep dönüşü = gösterilen taban').toBe(shownBase)
  expect(g.money - m0, 'kasa farkı = taban + başarı payı').toBe(shownBase + achReal)
  expect(achReal, 'başarı payı = önizleme').toBe(achShown)
  return got
}

describe('ödül talepleri: gösterilen = kredilenen', () => {
  it('günlük giriş ödülü (seri 1)', () => {
    const { g } = game()
    expect(g.canClaimDaily()).toBe(true)
    const streak = g.nextDailyStreak()
    const shown = g.dailyLoginRewardPreview()
    expect(shown).toBeGreaterThan(0)
    claim(g, shown, { flags: { dailyStreak: streak } }, () => g.claimDailyReward())
    expect(g.canClaimDaily()).toBe(false)
    expect(g.claimDailyReward()).toBe(0) // ikinci talep yok
  })

  it('günlük giriş ödülü: seri 2 / 3 / 7 / 14 (kilometre taşı bonusları önizlemede dahil) — gösterilen = kredilenen', () => {
    const { g } = game()
    let ran = 0
    for (const target of [2, 3, 7, 14]) {
      g.dailyStreak = target - 1
      g.dailyLastClaim = yesterdayLocalKey()
      expect(g.nextDailyStreak()).toBe(target)
      const shown = g.dailyLoginRewardPreview()
      claim(g, shown, { flags: { dailyStreak: target } }, () => g.claimDailyReward())
      expect(g.dailyStreak).toBe(target)
      ran++
    }
    expect(ran).toBe(4)
  })

  it("günlük giriş: seri kırıldıysa 1'e döner ve önizleme bunu bilir", () => {
    const { g } = game()
    g.dailyStreak = 9
    g.dailyLastClaim = '2000-01-01'
    expect(g.nextDailyStreak()).toBe(1)
    expect(g.peekDailyStreakReset()).toBe(true)
    const shown = g.dailyLoginRewardPreview()
    claim(g, shown, { flags: { dailyStreak: 1 } }, () => g.claimDailyReward())
    expect(g.dailyStreak).toBe(1)
  })

  it('günlük hedef ödülü', () => {
    const { g } = game()
    g.ensureDailyGoal()
    g.dailyGoalEarned = g.dailyGoalTarget()
    const shown = g.dailyGoalRewardPreview()
    expect(shown).toBeGreaterThan(0)
    claim(g, shown, {}, () => g.claimDailyGoalReward())
    expect(g.claimDailyGoalReward()).toBe(0)
  })

  it('haftalık etkinlik ödülü', () => {
    const { g } = game()
    g.ensureWeekly()
    g.weekly.progress = g.weekly.target
    const shown = g.weeklyRewardPreview()
    expect(shown).toBeGreaterThan(0)
    claim(g, shown, { flags: { weeklyClaimed: true } }, () => g.claimWeeklyReward())
  })

  it('günlük görevler (misyonlar): para ödülü ve alındı işareti', () => {
    const { g } = game()
    g.ensureMissions()
    let n = 0
    for (const m of g.missions) {
      m.progress = m.target
      if (m.rewardMoney > 0) {
        const shown = m.rewardMoney
        claim(g, shown, {}, () => g.claimMission(m.id).money)
        expect(m.claimed).toBe(true)
        expect(g.claimMission(m.id).money).toBe(0)
        n++
      }
    }
    expect(n).toBeGreaterThan(0)
  })

  it('sandık: açılan ödülün parası kredilenir (şans sandığı ve biletli sandık)', () => {
    const { g } = game()
    g.chestTickets = 3
    for (let i = 0; i < 3; i++) {
      const m0 = g.money
      const a0 = g.achievementPaidTotal
      const loot = g.openPaidChest()!
      expect(loot).toBeTruthy()
      expect(g.money - m0 - (g.achievementPaidTotal - a0)).toBe(loot.money)
    }
    expect(g.openPaidChest()).toBeNull()
    g.luckyChestReady = true
    const m0 = g.money
    const a0 = g.achievementPaidTotal
    const loot = g.openLuckyChest()!
    expect(g.money - m0 - (g.achievementPaidTotal - a0)).toBe(loot.money)
    expect(g.openLuckyChest()).toBeNull()
  })

  it('sezon kademeleri (ücretsiz + premium): gösterilen ödül = kredilenen', () => {
    const { g } = game()
    g.ensureSeason()
    g.season.xp = 1e9
    g.unlockSeasonPremium()
    let paid = 0
    for (let t = 1; t <= 12; t++) {
      for (const track of ['free', 'premium'] as const) {
        const r = rewardForTier(t, track)
        const m0 = g.money
        const a0 = g.achievementPaidTotal
        const tickets0 = g.chestTickets
        const ok = g.claimSeasonTier(t, track)
        expect(ok, `kademe ${t} ${track}`).toBe(true)
        const credited = g.money - m0 - (g.achievementPaidTotal - a0)
        if (r.type === 'money') { expect(credited).toBe(r.value); paid++ } else expect(credited).toBe(0)
        if (r.type === 'chest_ticket') expect(g.chestTickets - tickets0).toBe(r.value)
        expect(g.claimSeasonTier(t, track)).toBe(false) // ikinci kez yok
      }
    }
    expect(paid).toBeGreaterThan(0)
  })

  it('günlük plan görevleri + tamamlama bonusu', () => {
    const { g } = game()
    g.ensureDailyPlan()
    // Görevleri gerçek olaylarla tamamla: firma al, seviye yükselt vb. (hazır olanı al)
    g.buyProducer('berber', 1)
    g.levelUpFirm('berber')
    let claimed = 0
    for (const id of readyDailyTaskIds(g)) {
      const def = TASK_DEFS.find((d) => d.id === id)!
      const shown = def.reward
      claim(g, shown, {}, () => (g.claimDailyTask(id) ? shown : 0))
      claimed++
    }
    expect(claimed).toBeGreaterThan(0)
    if (g.dailyPlan) {
      const bonus = dailyCompletionBonusAmount(g.dailyPlan.taskIds)
      expect(bonus).toBeGreaterThan(0)
    }
  })

  it('departman görevi: hazır değilken alınamaz', () => {
    const { g } = game()
    for (const d of DEPARTMENTS) {
      if (!g.departmentTaskReady(d.id)) {
        const m = g.money
        expect(g.claimDepartmentTask(d.id)).toBe(false)
        expect(g.money).toBe(m)
      }
    }
  })
})

describe('başarılar', () => {
  it('talebin açtığı başarının parası önizlemeyle aynı ve her başarı yalnız bir kez ödenir', () => {
    const { g } = game()
    // Önceden hesapla: günlük ödülü alınca açılacak başarı payı (flags ile salt-okunur önizleme)
    const shown = g.dailyLoginRewardPreview()
    const pre = g.achievementPayoutIfEarned(shown, { flags: { dailyStreak: g.nextDailyStreak() } })
    const ach0 = new Set(g.achievements)
    const a0 = g.achievementPaidTotal
    g.claimDailyReward()
    const opened = [...g.achievements].filter((x) => !ach0.has(x))
    expect(g.achievementPaidTotal - a0).toBe(pre)
    if (pre > 0) expect(opened.length).toBeGreaterThan(0)
    // yeniden değerlendirmek tekrar ödemez
    const t = g.achievementPaidTotal
    const m = g.money
    g.buyProducer('stajyer', 0)
    g.claimDailyReward()
    expect(g.achievementPaidTotal).toBe(t)
    expect(g.money).toBe(m)
  })

  it('firma alımı başarı nakdi eklenir; toplam ödeme sayacı kasa artışıyla tutarlı', () => {
    const { g } = makeGame({ money: 1e9, totalEarned: 5e5 })
    const a0 = g.achievementPaidTotal
    const m0 = g.money
    const cost = g.producerCostFor(g.producers ? PRODUCERS_BERBER() : PRODUCERS_BERBER(), 0, 1)
    g.buyProducer('berber', 1)
    const paid = g.achievementPaidTotal - a0
    expect(paid).toBeGreaterThanOrEqual(0)
    expect(g.money - m0).toBe(paid - cost)
  })
})

import { PRODUCER_BY_ID } from '../helpers/game'
function PRODUCERS_BERBER() { return PRODUCER_BY_ID.get('berber')! }
