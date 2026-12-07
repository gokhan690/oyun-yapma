import './../pages/opportunities.css'
import type { GameState, AttentionItem } from '../../../game/GameState'
import { i18n, fmt, tRaw } from '../../../i18n'
import { fmtMoney, fmtMoneyExact, refToast, announceAchievement } from '../refShared'
import { missionProgressLabel } from '../../../game/Missions'
import { DEPARTMENTS, departmentName } from '../../../game/EmpireDepartments'
import { ACHIEVEMENTS, achievementName, type AchievementDef } from '../../../game/Achievements'
import { currentTier, tierProgress, rewardForTier, xpForTier, type SeasonTrack } from '../../../game/SeasonPass'
import { chapterById, currentCampaignStep, campaignStepSnapshot, isChapterUnlocked } from '../../../game/Campaign'
import { gameDay } from '../../../game/GameClock'
import { themeForTier } from '../../../game/Themes'
import { TASK_DEFS, dailyCompletionBonusAmount, taskLabel } from '../../../game/DailyPlan'
import type { ChestLootResult } from '../../../game/ChestLoot'
import type { MissionType } from '../../../game/Missions'
import { attentionSummary } from '../refAttention'
import { artImg, artCover, seasonKey } from '../refArt'
/* ═════════════════════════════════════════════════════════════════════
   ERİŞİLEBİLİRLİK LİSTESİ — TEK YER. Oyunda ekranı olmayan bir eylem gerektiren hedefler
   "açık hedef" gibi sunulmaz; Başarılar sayfasında "Şu an alınamıyor" diye işaretlenir ve toplam/halkaya SAYILMAZ.
   Bir eylem için ekran eklendiğinde yalnız aşağıdaki ACTION_LIVE değerini true yapın.
   Entegre derlemede her eylem gerçek arayüz yoluyla sınandı (rapora bakın):
     hire_manager → Firma detayı "Yönetici Seç" (assignFirmManager) manager_1'i sağlar
     auto_buy     → Firma detayı otomatik alım düğmesi + isimli atama (managerAutoBuyCount)
     prestige_tree→ Piyasa › Sigorta & IPO › Prestij ağacı (buyPrestigeTreeNode)
     underground  → İmparatorluk › Şehir › Rüşvet & Avukat (useUndergroundAction)
     chests       → Ödül merkezi sandık açma
     comeback     → ≥24 sa yokluktan sonra ödül kuyruğundaki "Seni Özledik" kartı (claimComebackBonus → comebackClaimed)
     advisor_shop → incrementAdvisorBuy() yalnız ölü HUD.ts'te çağrılıyor
   ═════════════════════════════════════════════════════════════════════ */
export type HubAction = 'hire_manager' | 'auto_buy' | 'prestige_tree' | 'comeback' | 'advisor_shop' | 'underground' | 'chests'
export const ACTION_LIVE: Record<HubAction, boolean> = {
  hire_manager: true,
  auto_buy: true,
  prestige_tree: true,
  comeback: true,
  advisor_shop: false,
  underground: true,
  chests: true,
}
export const ACH_REQUIRES: Record<string, HubAction[]> = {
  manager_1: ['hire_manager'],
  autobuy_3: ['auto_buy'],
  tree_5: ['prestige_tree'],
  tree_6: ['prestige_tree'],
  comeback_1: ['comeback'],
  shop_advisor: ['advisor_shop'],
  underground_lawyer: ['underground'],
}
export const MISSION_REQUIRES: Partial<Record<MissionType, HubAction[]>> = {
  autobuy_enable: ['auto_buy'],
  use_underground: ['underground'],
}
export function achievementReachable(id: string): boolean {
  return (ACH_REQUIRES[id] ?? []).every((a) => ACTION_LIVE[a])
}
export function missionReachable(type: MissionType): boolean {
  return (MISSION_REQUIRES[type] ?? []).every((a) => ACTION_LIVE[a])
}
/** Ulaşılabilir başarılar (toplam ve halka YALNIZ bunları sayar). */
export function reachableAchievements(): typeof ACHIEVEMENTS {
  return ACHIEVEMENTS.filter((a) => achievementReachable(a.id))
}
/** Ulaşılabilir başarılardan kaçı açıldı (kayıtta eski ulaşılamaz bir başarı varsa o sayılmaz). */
export function reachableDoneCount(s: GameState): number {
  return reachableAchievements().filter((a) => s.achievements.has(a.id)).length
}

/* ═════════════════════════════════════════════════════════════════════
   TEK AD, TEK DEĞER — "Net servet" ve "Günlük net gelir" bütün sayfalarda aynı kaynaktan.
   ═════════════════════════════════════════════════════════════════════ */
export { netWorthOf, dailyNetIncomeOf } from '../refShared'
/** "Günlük net gelir" adı (ref_hdr_income_day'in parantez öncesi kısa hâli; her dilde aynı anahtardan). */
export function incomeName(): string {
  return i18n.t('ref_hdr_income_day').replace(/\s*[(（].*$/, '')
}

/* ═════════════════════════════════════════════════════════════════════
   Ödül kutusu (v4) — TEK KAYNAK: state.attentionItems() içindeki CLAIM öğeleri (kind 'reward_*').
   Ödül merkezinin sayısı, kırmızı/altın sayaçlar ve "Hepsini topla" kapsamı bu listeden gelir.
   Her satırın tutarı motorun kesin önizlemesidir; talepte kredilenen tutar bununla aynıdır.
   ═════════════════════════════════════════════════════════════════════ */

export type RewardKind =
  | 'offline' | 'comeback' | 'daily' | 'bankruptcy' | 'mission' | 'dept' | 'daily_goal' | 'weekly'
  | 'campaign' | 'season' | 'chest' | 'boost' | 'daily_task' | 'daily_bonus' | 'investment'

export interface RewardRow {
  id: string
  kind: RewardKind
  icon: string
  /** Görsel paketi karşılığı [grup, kimlik]; yoksa ya da yüklenemezse `icon` (emoji) kalır. */
  art?: readonly [group: string, id: string]
  title: string
  /** İkincil satır: neyin eksik olduğu / kaynak bilgisi */
  sub: string
  /** Gösterilen ödül metni */
  reward: string
  /** Kesin para tutarı (TL); para dışı ödüllerde 0. Hepsini topla toplamı buradan gelir. */
  amount: number
  ready: boolean
  claimed: boolean
  pct: number
  progress: string
  /** Bu satırın temsil ettiği CLAIM öğesi sayısı (sandık: bilet adedi; diğerleri 1). */
  units: number
  /** "Hepsini topla" kapsamında mı (sandık, bonus ve iflas kurtarma hariç: bunlar ayrı karar ister). */
  collectAll: boolean
  /** "Hepsini topla"da bu satırdan kaç talep yapılır (sezon: gösterilen her kademe). */
  repeat: number
  /** Öğenin alt kimliği (departman, günlük görev, boost) — data-att-sub için. */
  subId?: string
  /** Talep; başarıda sonuç (kredilenen tutar + tetiklenen başarılar), yoksa null. */
  claim: () => ClaimOutcome | null
  /** UI-FIX 8: talebin başarı ön izlemesi için engine seçenekleri (countsAsEarned, flags). */
  achOpts?: Parameters<GameState['achievementPayoutIfEarned']>[1]
  /** UI-FIX 8: talepte açılacak başarıların ödemesi (achOpts varsa; 0 = yok). */
  achPreview?: number
  /** UI-FIX 8: talep engine'de başarı denetimini çalıştırmıyorsa false (ön izleme başarı göstermez). */
  runsAchCheck?: boolean
}

/** Satır ikonu (HTML): paket görseli (32 px madalyon / 56 px boyalı ödül ikonu), yoksa ya da yüklenemezse emoji. */
export function rowIconHtml(r: Pick<RewardRow, 'icon' | 'art'>, size = 40): string {
  const fb = `<span class="ref-rw-emoji" aria-hidden="true">${esc(r.icon)}</span>`
  if (!r.art) return fb
  return artImg({ group: r.art[0], id: r.art[1], kind: 'icon', size, fallbackHtml: fb })
}

/** Bir talebin sonucu: kredilenen taban tutar ve talep sırasında açılan başarıların parası. */
export interface ClaimOutcome {
  base: number
  achMoney: number
  achievements: AchievementDef[]
}

/**
 * Bir talebi ölçer: talepten önce/sonra açılan başarılar ve tutar. Başarı ödülleri talebin içinde kredilenir
 * (motor); burada görünür hâle getirilir (REW-08). `run` → { ok, money }.
 */
export function measureClaim(s: GameState, run: () => { ok: boolean; money: number }): ClaimOutcome | null {
  const beforeAch = new Set(s.achievements)
  const beforePaid = s.achievementPaidTotal
  const r = run()
  const achievements = ACHIEVEMENTS.filter((a) => s.achievements.has(a.id) && !beforeAch.has(a.id))
  // Bu talebin başarıları talep satırında (claimToast / claimAllToast) gösterilecek: bekleyen listeden hemen düşer,
  // böylece talebin içindeki başka bir bildirim onları ikinci kez yazmaz.
  for (const a of achievements) announceAchievement(a.id)
  if (!r.ok && achievements.length === 0) return null
  return {
    base: r.ok ? Math.max(0, Math.floor(r.money)) : 0,
    // Ödenen tutar (sınırlanmış ödül dahil): engine'in ölçtüğü fark.
    achMoney: Math.max(0, s.achievementPaidTotal - beforePaid),
    achievements,
  }
}

/**
 * Talep sonucunu gösterir (tek satır) ve talep sırasında açılan başarıları "duyurulmuş" işaretler: oyun
 * olay köprüsü aynı başarı için ikinci bir bildirim göstermez.
 */
export function claimToast(o: ClaimOutcome, fallback: string): void {
  for (const a of o.achievements) announceAchievement(a.id)
  const credited = o.base + o.achMoney
  if (o.achMoney > 0) {
    refToast(fmt('v4_rw_claimed_ach_fmt', { amount: fmtMoneyExact(credited), base: fmtMoneyExact(o.base), ach: fmtMoneyExact(o.achMoney) }))
    return
  }
  if (o.achievements.length > 0) {
    refToast(`${fallback} · ${o.achievements.map((a) => `🏆 ${achievementName(a)}`).join(', ')}`)
    return
  }
  refToast(fallback)
}

/** Yalnız CLAIM öğeleri (ödül merkezi, sayaçlar ve "Hepsini topla" bunlara dayanır). */
export function claimItems(s: GameState): AttentionItem[] {
  return s.attentionItems().filter((i) => i.kind.startsWith('reward_'))
}

/** Alınabilir ödül sayısı = CLAIM öğelerinin sayısı (sandık her bilet için ayrı sayılır). */
export function countClaimables(s: GameState): number {
  // Tek kaynak: attentionSummary (üst 🏆 sayacı, ödül merkezi ve ana sayfa aynı sayıyı gösterir).
  return attentionSummary(s).claimTotal
}

function clampPct(cur: number, target: number): number {
  return Math.max(0, Math.min(100, Math.round((cur / Math.max(1, target)) * 100)))
}

function seasonRewardText(tier: number, track: SeasonTrack): string {
  const r = rewardForTier(tier, track)
  if (r.type === 'money') return fmtMoney(r.value)
  if (r.type === 'boost') return fmt('ref_ach_boost_reward_fmt', { min: String(r.value) })
  if (r.type === 'theme') return i18n.t('ref_rw_reward_theme')
  const chest = fmt('ref_rw_reward_chest_fmt', { n: String(r.value) })
  // Sandık biletiyle birlikte tema da veren kademe (ör. 15 → Gece Efendisi)
  return themeForTier(tier) && track === 'free' ? `${chest} + ${i18n.t('ref_rw_reward_theme')}` : chest
}

/** Kademe ödülü alındıktan sonra o kademenin temasını (varsa) garanti eder; motor zaten verdiyse etkisizdir. */
function ensureTierTheme(s: GameState, tier: number): void {
  const id = themeForTier(tier)
  if (id && !s.unlockedThemes.has(id)) s.unlockTheme(id)
}

function readySeasonTiers(s: GameState): { tier: number; track: SeasonTrack }[] {
  s.ensureSeason()
  const top = currentTier(s.season.xp)
  const out: { tier: number; track: SeasonTrack }[] = []
  for (let t = 1; t <= top; t++) {
    if (!s.season.claimedTiers.includes(t)) out.push({ tier: t, track: 'free' })
    if (s.season.premiumUnlocked && !s.season.claimedPremiumTiers.includes(t)) out.push({ tier: t, track: 'premium' })
  }
  return out
}

const moneyOf = (r: { type: string; value: number }): number => (r.type === 'money' ? r.value : 0)

/** Bir CLAIM öğesi için hazır satır (aynı öğe için bir satır; sandıklar tek satırda birleşir). */
function readyRowsFor(s: GameState, items: AttentionItem[]): RewardRow[] {
  const rows: RewardRow[] = []
  const ready = (
    r: Omit<RewardRow, 'ready' | 'claimed' | 'pct' | 'progress' | 'units' | 'collectAll' | 'repeat'> & { units?: number; collectAll?: boolean; repeat?: number },
  ): RewardRow => {
    // UI-FIX 8: talebin başarı payı talepten ÖNCE gösterilir ("ödül ₺A + başarı ₺B"); engine salt okunur ön izleme.
    const achPreview = r.achOpts && r.runsAchCheck !== false ? s.achievementPayoutIfEarned(r.amount, r.achOpts) : 0
    const sub = achPreview > 0
      ? [r.sub, fmt('v4_rw_pre_ach_fmt', { base: fmtMoney(r.amount), ach: fmtMoney(achPreview), total: fmtMoney(r.amount + achPreview) })].filter(Boolean).join(' · ')
      : r.sub
    // Rozetteki tutar da talepte kredilenen toplamdır (ödül + başarı payı); yalnız taban tutar yazmaz.
    const reward = achPreview > 0 ? fmtMoney(r.amount + achPreview) : r.reward
    return { ready: true, claimed: false, pct: 100, progress: '', units: r.units ?? 1, collectAll: r.collectAll ?? true, repeat: r.repeat ?? 1, ...r, reward, sub, achPreview }
  }
  let chestUnits = 0
  for (const it of items) {
    switch (it.kind) {
      case 'reward_offline': {
        const settlementAt = s.offlineRewardSettlementAt ?? 0
        rows.push(ready({
          id: 'offline', kind: 'offline', icon: '💰', art: ['oduller', 'offline'], title: i18n.t('ref_reward_offline_title'),
          sub: i18n.t('ref_reward_offline_desc'), reward: fmtMoney(s.pendingOfflineEarnings), amount: Math.floor(s.pendingOfflineEarnings),
          achOpts: { countsAsEarned: false },
          claim: () => measureClaim(s, () => { const m = s.claimOfflineReward(settlementAt, 1); return { ok: m > 0, money: m } }),
        }))
        break
      }
      case 'reward_comeback': {
        rows.push(ready({
          id: 'comeback', kind: 'comeback', icon: '🎁', art: ['oduller', 'comeback'], title: fmt('hfix_comeback_title_fmt', { name: s.playerName.trim() || 'Baron' }),
          sub: i18n.t('ref_reward_comeback_desc'), reward: fmtMoney(s.comebackPending), amount: Math.floor(s.comebackPending),
          achOpts: { countsAsEarned: false, flags: { comebackClaimed: true } },
          claim: () => measureClaim(s, () => { const m = s.claimComebackBonus(1); return { ok: m > 0, money: m } }),
        }))
        break
      }
      case 'reward_daily': {
        const amount = s.dailyLoginRewardPreview()
        const streak = s.nextDailyStreak()
        rows.push(ready({
          id: 'daily', kind: 'daily', icon: '🗓️', art: ['oduller', 'daily'], title: i18n.t('ref_reward_daily_title'),
          sub: s.peekDailyStreakReset() ? i18n.t('ref_reward_daily_streak_reset') : fmt('v4_rw_daily_streak_fmt', { n: String(streak) }),
          reward: fmtMoney(amount), amount,
          achOpts: { flags: { dailyStreak: streak } },
          claim: () => measureClaim(s, () => { const m = s.claimDailyReward(); return { ok: m > 0, money: m } }),
        }))
        break
      }
      case 'reward_bankruptcy': {
        const amount = s.bankruptcyRecoveryPreview(1)
        rows.push(ready({
          id: 'bankruptcy', kind: 'bankruptcy', icon: '⚠️', art: ['oduller', 'bankruptcy'], title: i18n.t('ref_reward_bankruptcy_title'),
          sub: i18n.t('ref_reward_bankruptcy_desc'), reward: fmtMoney(amount), amount, collectAll: false,
          achOpts: {},
          claim: () => measureClaim(s, () => { const m = s.claimBankruptcyRecovery(1); return { ok: m > 0, money: m } }),
        }))
        break
      }
      case 'reward_boost': {
        const b = s.pendingBoosts.find((x) => x.id === it.sub)
        if (!b) break
        rows.push(ready({
          id: `boost:${b.id}`, kind: 'boost', icon: b.emoji, art: ['guclendirmeler', b.kind], title: b.label,
          sub: fmt('ref_rw_income_mult_fmt', { mult: BOOST_MULT[b.kind] ?? '2' }),
          reward: fmt('ref_ach_boost_reward_fmt', { min: String(Math.round(b.durationMs / 60_000)) }), amount: 0, collectAll: false, subId: b.id,
          claim: () => (s.activatePendingBoost(b.id) ? { base: 0, achMoney: 0, achievements: [] } : null),
        }))
        break
      }
      case 'reward_mission': {
        const m = (s.missions ?? []).find((x) => `mission:${x.id}` === it.id)
        if (!m || m.claimed || m.progress < m.target) break
        const reward = m.rewardMoney > 0
          ? fmtMoney(m.rewardMoney)
          : m.rewardBoostMinutes > 0 ? fmt('ref_ach_boost_reward_fmt', { min: String(m.rewardBoostMinutes) }) : '+XP'
        rows.push(ready({
          id: `mission:${m.id}`, kind: 'mission', icon: m.tier === 'risky' ? '🔥' : m.tier === 'strategic' ? '🎯' : '✅',
          title: missionProgressLabel(m), sub: i18n.t('ref_ach_tab_missions'), reward, amount: Math.max(0, m.rewardMoney),
          claim: () => measureClaim(s, () => {
            const r = s.claimMission(m.id)
            return { ok: r.money > 0 || r.boostMinutes > 0 || m.claimed, money: r.money }
          }),
        }))
        break
      }
      case 'reward_department': {
        const d = DEPARTMENTS.find((x) => x.id === it.sub)
        if (!d || !s.departmentTaskReady(d.id)) break
        rows.push(ready({
          id: `dept:${d.id}`, kind: 'dept', icon: d.emoji,
          title: fmt('v4_fp_dept_task_fmt', { name: departmentName(d) }), sub: '',
          reward: i18n.t('ref_empire_task_reward'), amount: 0, subId: d.id,
          claim: () => measureClaim(s, () => ({ ok: s.claimDepartmentTask(d.id), money: 0 })),
        }))
        break
      }
      case 'reward_daily_goal': {
        const amount = s.dailyGoalRewardPreview()
        rows.push(ready({
          id: 'daily_goal', kind: 'daily_goal', icon: '📅', title: i18n.t('ref_rw_daily'),
          sub: '', reward: fmtMoney(amount), amount,
          claim: () => measureClaim(s, () => { const m = s.claimDailyGoalReward(); return { ok: m > 0, money: m } }),
        }))
        break
      }
      case 'reward_weekly': {
        s.ensureWeekly()
        const amount = s.weeklyRewardPreview()
        rows.push(ready({
          id: 'weekly', kind: 'weekly', icon: '🗓️', art: ['haftalik-etkinlik', s.weekly.eventId], title: i18n.t('ref_rw_weekly'),
          sub: '', reward: fmtMoney(amount), amount,
          achOpts: { flags: { weeklyClaimed: true } },
          claim: () => measureClaim(s, () => { const m = s.claimWeeklyReward(); return { ok: m > 0, money: m } }),
        }))
        break
      }
      case 'reward_campaign': {
        s.syncCampaignProgress()
        const step = currentCampaignStep(s.campaign)
        const chapter = chapterById(s.campaign.chapterId)
        if (!step || !chapter) break
        const parts: string[] = []
        if (step.rewardMoney > 0) parts.push(fmtMoney(step.rewardMoney))
        if (step.rewardBoostMinutes > 0) parts.push(fmt('ref_ach_boost_reward_fmt', { min: String(step.rewardBoostMinutes) }))
        rows.push(ready({
          id: 'campaign', kind: 'campaign', icon: '📜', title: `${i18n.t('ref_rw_campaign')} · ${step.title}`,
          sub: step.description, reward: parts.join(' + ') || '+XP', amount: Math.max(0, step.rewardMoney),
          claim: () => measureClaim(s, () => {
            const r = s.claimCampaignStep()
            return { ok: r !== null, money: r?.money ?? 0 }
          }),
        }))
        break
      }
      case 'reward_season': {
        const tiers = readySeasonTiers(s)
        if (tiers.length === 0) break
        const first = tiers[0]!
        const trackLbl = first.track === 'premium' ? ` · ${i18n.t('ref_rw_premium')}` : ''
        const total = tiers.reduce((n, t) => n + moneyOf(rewardForTier(t.tier, t.track)), 0)
        rows.push(ready({
          id: `season:${first.tier}:${first.track}`, kind: 'season', icon: '🎖️', art: ['sezon', seasonKey(first.track, first.tier)],
          title: fmt('ref_rw_season_tier_fmt', { tier: String(first.tier) }) + trackLbl,
          sub: tiers.length > 1 ? fmt('v4_rw_season_more_fmt', { n: String(tiers.length - 1) }) : '',
          reward: seasonRewardText(first.tier, first.track), amount: total, repeat: tiers.length,
          // Her çağrı o an en düşük hazır kademeyi alır (Hepsini topla bu satırı kademe sayısı kadar çağırır).
          claim: () => {
            const next = readySeasonTiers(s)[0]
            if (!next) return null
            return measureClaim(s, () => {
              const money = moneyOf(rewardForTier(next.tier, next.track))
              const ok = s.claimSeasonTier(next.tier, next.track)
              if (ok && next.track === 'free') ensureTierTheme(s, next.tier)
              return { ok, money: ok ? money : 0 }
            })
          },
        }))
        break
      }
      case 'reward_chest':
        chestUnits++
        break
      case 'reward_daily_task': {
        const def = TASK_DEFS.find((d) => d.id === it.sub)
        if (!def) break
        rows.push(ready({
          id: `daily_task:${def.id}`, kind: 'daily_task', icon: def.icon, art: ['gunluk-plan', def.id], title: taskLabel(def), sub: '',
          reward: fmtMoney(def.reward), amount: def.reward, subId: def.id,
          claim: () => measureClaim(s, () => ({ ok: s.claimDailyTask(def.id), money: def.reward })),
        }))
        break
      }
      case 'reward_daily_bonus': {
        s.ensureDailyPlan()
        const plan = s.dailyPlan
        const amount = plan ? dailyCompletionBonusAmount(plan.taskIds) : 0
        rows.push(ready({
          id: 'daily_bonus', kind: 'daily_bonus', icon: '🏁', title: i18n.t('v4_att_reward_daily_bonus'), sub: '',
          reward: fmtMoney(amount), amount,
          claim: () => measureClaim(s, () => ({ ok: s.claimDailyCompletionBonus(), money: amount })),
        }))
        break
      }
      default:
        break
    }
  }
  if (chestUnits > 0) {
    const n = chestUnits
    // UI-FIX 5: yalnız şans sandığı varsa "sandık bileti" demez; düz başlık kullanır.
    const luckyOnly = s.chestTickets === 0 && s.luckyChestReady
    rows.push(ready({
      id: 'chest', kind: 'chest', icon: luckyOnly ? '📦' : '🎁', art: luckyOnly ? undefined : ['sandiklar', 'common'],
      title: luckyOnly ? i18n.t('v4_chest_lucky_title') : plural('v4_fp_chest_one_fmt', 'v4_fp_chest_other_fmt', n),
      sub: i18n.t('ref_chest_reveal_title'), reward: i18n.t('ref_chest_open'), amount: 0,
      units: n, collectAll: false,
      claim: () => (openOneChest(s) ? { base: 0, achMoney: 0, achievements: [] } : null),
    }))
  }
  return rows
}

/**
 * Ödül kutusunun tüm satırları: hazır olanlar (CLAIM öğelerinden) + ilerleme (henüz hazır değil).
 * Hazır satırların sayısı `claimItems(s).length` ile aynı birimdir (sandık her bilet için).
 */
export function buildRewardRows(s: GameState): RewardRow[] {
  const rows = readyRowsFor(s, claimItems(s))

  // İlerleme satırları (hazır değil): günlük hedef, haftalık, kampanya, sonraki sezon kademesi, yatırım.
  if (!s.dailyGoalClaimed && s.dailyGoalEarned < s.dailyGoalTarget()) {
    const target = s.dailyGoalTarget()
    const earned = s.dailyGoalEarned
    rows.push({
      id: 'daily_goal', kind: 'daily_goal', icon: '📅', title: i18n.t('ref_rw_daily'),
      sub: fmt('ref_rw_left_fmt', { left: fmtMoney(Math.max(0, target - earned)) }),
      reward: fmtMoney(s.dailyGoalRewardPreview()), amount: 0, ready: false, claimed: s.dailyGoalClaimed,
      pct: clampPct(earned, target), progress: `${fmtMoney(Math.min(earned, target))} / ${fmtMoney(target)}`,
      units: 0, repeat: 0, collectAll: false, claim: () => null,
    })
  }
  s.ensureWeekly()
  if (!s.weekly.claimed && s.weekly.progress < s.weekly.target) {
    const w = s.weekly
    rows.push({
      id: 'weekly', kind: 'weekly', icon: '🗓️', art: ['haftalik-etkinlik', w.eventId], title: i18n.t('ref_rw_weekly'),
      sub: fmt('ref_rw_left_fmt', { left: fmtMoney(Math.max(0, w.target - w.progress)) }),
      reward: fmtMoney(s.weeklyRewardPreview()), amount: 0, ready: false, claimed: w.claimed,
      pct: clampPct(w.progress, w.target), progress: `${fmtMoney(Math.min(w.progress, w.target))} / ${fmtMoney(w.target)}`,
      units: 0, repeat: 0, collectAll: false, claim: () => null,
    })
  }
  {
    s.syncCampaignProgress()
    const step = currentCampaignStep(s.campaign)
    const chapter = chapterById(s.campaign.chapterId)
    if (step && chapter) {
      const unlocked = isChapterUnlocked(chapter, s.lifetimeTotalEarned, s.campaign.completedChapters)
      const cur = Math.max(s.campaign.stepProgress, campaignStepSnapshot(s, step))
      if (!s.hasClaimableCampaignReward()) {
        rows.push({
          id: 'campaign', kind: 'campaign', icon: '📜', title: `${i18n.t('ref_rw_campaign')} · ${step.title}`,
          sub: !unlocked
            ? fmt('ref_rw_locked_unlock_fmt', { amount: fmtMoney(chapter.unlockAtTotalEarned) })
            : step.description,
          reward: [step.rewardMoney > 0 ? fmtMoney(step.rewardMoney) : '', step.rewardBoostMinutes > 0 ? fmt('ref_ach_boost_reward_fmt', { min: String(step.rewardBoostMinutes) }) : ''].filter(Boolean).join(' + ') || '+XP',
          amount: 0, ready: false, claimed: false,
          pct: unlocked ? clampPct(cur, step.target) : 0,
          progress: unlocked ? `${Math.min(cur, step.target)} / ${step.target}` : '', units: 0, repeat: 0, collectAll: false,
          claim: () => null,
        })
      }
    }
  }
  if (readySeasonTiers(s).length === 0) {
    const tier = currentTier(s.season.xp)
    const nextTier = Math.min(30, tier + 1)
    const tp = tierProgress(s.season.xp)
    const nextNeed = Math.max(0, Math.ceil(tp.needed - tp.current))
    rows.push({
      id: 'season', kind: 'season', icon: '🎖️', art: ['sezon', seasonKey('free', nextTier)],
      title: fmt('ref_rw_season_tier_fmt', { tier: String(nextTier) }),
      sub: fmt('ref_rw_season_xp_left_fmt', { xp: String(nextNeed) }),
      reward: seasonRewardText(nextTier, 'free'), amount: 0, ready: false, claimed: false,
      pct: Math.round(tp.pct), progress: `${Math.floor(tp.current)} / ${Math.ceil(tp.needed || xpForTier(nextTier))} XP`,
      units: 0, repeat: 0, collectAll: false, claim: () => null,
    })
  }
  // Kabul edilmiş yatırım: sonuç otomatik ödenir; burada yalnız gösterilir (talep değil, sayılmaz).
  for (const inv of s.pendingInvestments ?? []) {
    rows.push({
      id: `invest:${inv.offerId}:${inv.resolveGameDay}`, kind: 'investment', icon: '📈',
      title: i18n.t('ref_rw_inv_title'),
      sub: fmt('v4_rw_investment_fmt', { day: String(inv.resolveGameDay) }),
      reward: fmtMoney(Math.floor(inv.cost * inv.minReturn)) + '–' + fmtMoney(Math.floor(inv.cost * inv.maxReturn)),
      amount: 0, ready: false, claimed: false, pct: 0, progress: '', units: 0, repeat: 0, collectAll: false, claim: () => null,
    })
  }
  return rows
}

/** "Hepsini topla" kapsamındaki hazır satırların toplam tutarı (talepten önce gösterilir). */
export function collectAllTotal(rows: RewardRow[], s?: GameState): { count: number; amount: number; ach: number; total: number } {
  let count = 0
  let amount = 0
  // UI-FIX 8: kapsamdaki talepler birlikte yapılınca açılacak başarılar (engine ön izlemesi, bayrakların birleşimiyle).
  let earned = 0
  const flags: NonNullable<NonNullable<RewardRow['achOpts']>['flags']> = {}
  for (const r of rows) {
    if (!r.ready || !r.collectAll) continue
    count += r.units
    amount += r.amount
    if (r.achOpts?.countsAsEarned !== false) earned += r.amount
    if (r.achOpts?.flags) Object.assign(flags, r.achOpts.flags)
  }
  // Başarı denetimini çalıştıran talep yoksa (yalnız çevrimdışı ödül) bu tıklamada başarı payı yoktur.
  const checks = rows.some((r) => r.ready && r.collectAll && r.runsAchCheck !== false)
  const ach = s && checks ? s.achievementPayoutIfEarned(earned, { flags }) : 0
  return { count, amount, ach, total: amount + ach }
}

/** "Hepsini topla" sonucu. */
export interface ClaimAllResult { count: number; base: number; achMoney: number; achievements: AchievementDef[] }

/**
 * Hazır olan kapsamdaki her ödülü sırayla alır (sandık, bonus, iflas kurtarma ve boost hariç).
 * Dönen sonuç: alınan adet, kredilenen taban tutar ve talep sırasında açılan başarılar.
 */
export function claimAllDetailed(s: GameState): ClaimAllResult {
  const out: ClaimAllResult = { count: 0, base: 0, achMoney: 0, achievements: [] }
  // Yalnız dokunuş anında GÖSTERİLEN satırlar alınır. Bir talebin açtığı yeni ödüller (ör. görev) bu dokunuşta
  // sessizce alınmaz; ödül kutusunda görünür kalır ve ayrıca gösterilir.
  const snapshot = buildRewardRows(s).filter((r) => r.ready && r.collectAll)
  for (const row of snapshot) {
    for (let i = 0; i < row.repeat; i++) {
      const res = row.claim()
      if (!res) break
      out.count++
      out.base += res.base
      out.achMoney += res.achMoney
      out.achievements.push(...res.achievements)
    }
  }
  return out
}

/** Hepsini topla sonucunu tek satırda gösterir (toplam + varsa başarı payı). */
export function claimAllToast(r: ClaimAllResult): void {
  if (r.count === 0) return
  for (const a of r.achievements) announceAchievement(a.id)
  if (r.achMoney > 0) {
    refToast(fmt('v4_rw_claimed_ach_fmt', {
      amount: fmtMoneyExact(r.base + r.achMoney), base: fmtMoneyExact(r.base), ach: fmtMoneyExact(r.achMoney),
    }))
    return
  }
  if (r.base > 0) {
    refToast(fmt('v4_rw_collect_all_done_fmt', { amount: fmtMoneyExact(r.base) }))
    return
  }
  refToast(fmt('ref_rw_claimed_toast_fmt', { reward: `×${r.count}` }))
}

/** Hazır her şeyi sırayla alır; alınan ödül sayısını döndürür (eski imza: dashboard uyumu). */
export function claimAllReady(s: GameState): number {
  const r = claimAllDetailed(s)
  claimAllToast(r)
  return r.count
}

/** Bir sandık açar (önce bilet, yoksa şanslı sandık). Açılan ödülü ve nakit öncesi/sonrasını döndürür. */
export function openOneChest(s: GameState): { loot: ChestLootResult; before: number; after: number } | null {
  const before = s.money
  const loot = s.chestTickets > 0 ? s.openPaidChest() : s.luckyChestReady ? s.openLuckyChest() : null
  if (!loot) return null
  // Yalnız bu sandığın etkisi: aynı anda gelen başka ödüller (ör. başarı) bu satıra karışmaz.
  return { loot, before, after: before + loot.money }
}

/* ═════════════════════════════════════════════════════════════════════
   Extras: install(ctx) — süreli / karar gerektiren fırsatlar katmanı
   ═════════════════════════════════════════════════════════════════════ */

type NavTab = 'home' | 'career' | 'firms' | 'market' | 'empire' | 'life'
interface ExtrasCtx {
  state: GameState
  root: HTMLElement
  sound: unknown | null
  persist: () => void
  navigate: (tab: NavTab) => void
}

type Panel = 'event' | 'invest' | 'boost' | null

function fmtClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const sec = total % 60
  return `${m}:${String(sec).padStart(2, '0')}`
}

const BOOST_MULT: Record<string, string> = { income_2x: '2', income_3x: '3', shop_1_5x: '1.5' }

/** REW-15: sayıya göre tekil/çoğul anahtar seçer (Intl.PluralRules, dil koduna göre). */
export function plural(one: string, other: string, n: number): string {
  const key = new Intl.PluralRules(i18n.getLang()).select(n) === 'one' ? one : other
  return fmt(key as Parameters<typeof fmt>[0], { n: String(n) })
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string))
}

export function install(ctx: ExtrasCtx): void {
  const { state: s, root } = ctx
  if (root.querySelector(':scope > .ref-opps')) return

  const layer = document.createElement('div')
  layer.className = 'ref-opps'
  const stack = document.createElement('div')
  stack.className = 'ref-opps__stack'
  const scrim = document.createElement('div')
  scrim.className = 'ref-opps__scrim'
  scrim.hidden = true
  layer.append(stack, scrim)
  root.appendChild(layer)

  let panel: Panel = null
  let lastSig = ''
  let hintShown = false
  let timer: number | null = null
  let dirtyTimer: number | null = null
  let wasConnected = false
  let destroyed = false

  /** Hap/panel ikonu: paket madalyonu (sz px), yoksa emoji. */
  const medal = (group: string, id: string, emoji: string, sz: number, cls = 'ref-opps__emoji'): string =>
    artImg({ group, id, kind: 'icon', size: sz, cls: 'ref-opps__ico', fallbackHtml: `<span class="${cls}">${esc(emoji)}</span>` })
  const BOOST_ART: Record<string, string> = { '2': 'income_2x', '3': 'income_3x', '1.5': 'shop_1_5x' }

  const eventInfo = (): { id: string; emoji: string; mult: string; durMs: number; left: number } | null => {
    const ev = s.getActiveGoldenEvent()
    if (!ev) return null
    const fn = (s as unknown as { goldenEventExpiresAt?: () => number | null }).goldenEventExpiresAt
    const fromEngine = typeof fn === 'function' ? fn.call(s) : null
    const exp = fromEngine ?? (s as unknown as { activeEventExpires?: number }).activeEventExpires ?? 0
    const left = exp - Date.now()
    if (left <= 0) return null
    return { id: ev.id, emoji: ev.emoji, mult: BOOST_MULT[ev.boostKind] ?? '2', durMs: ev.boostDurationMs, left }
  }
  const offerInfo = () => {
    const o = s.investmentOffer
    if (!o) return null
    const left = o.expiresAt - Date.now()
    if (left <= 0) return null
    return { o, left }
  }
  const activeBoosts = (): { mult: string; label: string; emoji: string; left: number }[] => {
    const now = Date.now()
    const out: { mult: string; label: string; emoji: string; left: number }[] = []
    if (s.adIncomeBoostUntil > now) out.push({ mult: '2', label: s.adBoostLabel, emoji: s.adBoostEmoji, left: s.adIncomeBoostUntil - now })
    if (s.eventBoostUntil > now) out.push({ mult: '3', label: s.eventBoostLabel, emoji: s.eventBoostEmoji, left: s.eventBoostUntil - now })
    if (s.shopBoostUntil > now) out.push({ mult: '1.5', label: s.shopBoostLabel, emoji: s.shopBoostEmoji, left: s.shopBoostUntil - now })
    return out
  }
  const chip = (cls: string, key: string, html: string, label: string): string =>
    `<button type="button" class="ref-opps__chip ${cls}" data-chip="${key}" aria-label="${esc(label)}" title="${esc(label)}">${html}</button>`

  const doPersist = (): void => { try { ctx.persist() } catch { /* kayıt hatası oyunu durdurmaz */ } }

  function closePanel(): void {
    panel = null
    render(true)
  }

  function render(force = false): void {
    if (destroyed) return
    const ev = eventInfo()
    const off = offerInfo()
    const pending = s.pendingBoosts.length
    const active = activeBoosts()

    // Açık panelin içeriği artık geçersizse kapat.
    if (panel === 'event' && !ev) panel = null
    if (panel === 'invest' && !off) panel = null
    if (panel === 'boost' && pending === 0 && active.length === 0) panel = null

    const afford = off ? s.money >= off.o.cost : false
    const sig = [
      ev ? `e:${s.getActiveGoldenEvent()?.id}` : '', off ? `i:${off.o.id}:${afford ? 1 : 0}` : '',
      `p:${s.pendingBoosts.map((b) => b.id).join(',')}`, `c:${s.chestTickets}:${s.luckyChestReady ? 1 : 0}`, `a:${active.map((a) => a.mult).join(',')}`,
      `panel:${panel}`,
    ].join('|')

    if (!force && sig === lastSig) { tickTexts(); return }
    lastSig = sig

    // Hap'lar (v4 / LS-26): en fazla iki görünür; kalanlar "+N" hap'ında, ödül merkezinde toplanır.
    // Her hap kısa etiket + süre/sayı taşır (yalnız emoji + sayaç değil).
    const all: string[] = []
    if (ev) {
      all.push(chip('ref-opps__chip--gold', 'event',
        `<span class="ref-opps__emoji">${ev.emoji}</span><span class="ref-opps__lbl">${esc(i18n.t('v4_fp_chip_event'))}</span><b data-t="event">${fmtClock(ev.left)}</b>`,
        i18n.t('ref_rw_evt_label')))
    }
    if (off) {
      all.push(chip('ref-opps__chip--blue', 'invest',
        `<span class="ref-opps__emoji">${esc(off.o.emoji ?? '📈')}</span><span class="ref-opps__lbl">${esc(i18n.t('v4_fp_chip_invest'))}</span><b data-t="invest">${fmtClock(off.left)}</b>`, i18n.t('ref_rw_inv_title')))
    }
    if (pending > 0) {
      all.push(chip('ref-opps__chip--teal', 'boost', `${medal('guclendirmeler', s.pendingBoosts[0]?.kind ?? 'income_2x', '🎁', 28, '')}<span class="ref-opps__lbl">${esc(i18n.t('v4_rw_boost_chip'))}</span><b>${pending}</b>`,
        plural('v4_fp_boost_one_fmt', 'v4_fp_boost_other_fmt', pending)))
    }
    const chestN = s.chestTickets + (s.luckyChestReady ? 1 : 0)
    if (ACTION_LIVE.chests && chestN > 0) {
      all.push(chip('ref-opps__chip--teal', 'chest', `${medal('sandiklar', 'common', '📦', 28, '')}<span class="ref-opps__lbl">${esc(i18n.t('v4_fp_chip_chest'))}</span><b>${chestN}</b>`,
        `${i18n.t('ref_chest_open')} · ${plural('v4_fp_chest_one_fmt', 'v4_fp_chest_other_fmt', chestN)}`))
    }
    if (active.length > 0) {
      const top = active.reduce((a, b) => (b.left > a.left ? b : a))
      all.push(chip('ref-opps__chip--active', 'boost',
        `${medal('guclendirmeler', BOOST_ART[top.mult] ?? 'income_2x', '⚡', 28, '')}<span>×${top.mult}</span><b data-t="boost">${fmtClock(top.left)}</b>`, i18n.t('ref_rw_boost_active_title')))
    }
    const chips = all.slice(0, 2)
    if (all.length > 2) {
      const more = all.length - 2
      chips.push(chip('ref-opps__chip--more', 'more', `<b>+${more}</b>`, fmt('v4_fp_more_fmt', { n: String(more) })))
    }
    stack.innerHTML = chips.join('')
    root.classList.toggle('ref-opps-docked', chips.length > 0)
    // Bir kez: ilk hap göründüğünde kısa ipucu (yerel tercih; kayıt değil).
    if (chips.length > 0 && !hintShown) {
      hintShown = true
      try {
        if (!localStorage.getItem('v4fp.dockHint')) {
          localStorage.setItem('v4fp.dockHint', '1')
          // Ertelenir: bu çizim bir olay aboneliğinden gelebilir (talep ortasında); eylem sonucunun başarılarını almasın.
          setTimeout(() => refToast(i18n.t('v4_fp_dock_hint'), 'ok'), 0)
        }
      } catch { /* depolama yoksa ipucu atlanır */ }
    }

    renderPanel(ev, off, afford)
    tickTexts()
  }

  function renderPanel(
    ev: ReturnType<typeof eventInfo>,
    off: ReturnType<typeof offerInfo>,
    afford: boolean,
  ): void {
    if (!panel) { scrim.hidden = true; scrim.innerHTML = ''; return }
    let body = ''
    if (panel === 'event' && ev) {
      body = `
        ${artCover({ group: 'firsatlar', id: ev.id, cls: 'ref-opps__cover', fallbackHtml: '' })}
        <div class="ref-opps__head"><span class="ref-opps__big">${ev.emoji}</span>
          <div class="ref-opps__ttl">${esc(i18n.t('ref_rw_evt_label'))}<small>${esc(fmt('ref_rw_evt_expires_fmt', { time: '\u0001' })).replace('\u0001', `<b data-t="event">${fmtClock(ev.left)}</b>`)}</small></div>
          <button type="button" class="ref-opps__x" data-act="close" aria-label="${esc(i18n.t('ref_rw_close'))}">✕</button></div>
        <p class="ref-opps__p">${esc(fmt('ref_rw_evt_desc_fmt', { mult: ev.mult, dur: fmtClock(ev.durMs) }))}</p>
        <button type="button" class="ref-opps__btn ref-opps__btn--primary" data-act="event-claim">${esc(i18n.t(activeBoosts().length === 0 ? 'v4_rw_golden_claim_start' : 'ref_rw_evt_claim'))}</button>`
    } else if (panel === 'invest' && off) {
      const o = off.o
      const daysLeft = Math.max(0, o.resolveGameDay - gameDay(s.gameTimeMs))
      body = `
        <div class="ref-opps__head"><span class="ref-opps__big">${esc(o.emoji ?? '📈')}</span>
          <div class="ref-opps__ttl">${esc(o.title)}<small>${esc(i18n.t('ref_rw_inv_title'))} · <b data-t="invest">${fmtClock(off.left)}</b></small></div>
          <button type="button" class="ref-opps__x" data-act="close" aria-label="${esc(i18n.t('ref_rw_close'))}">✕</button></div>
        <dl class="ref-opps__rows">
          <div><dt>${esc(i18n.t('ref_rw_inv_cost'))}</dt><dd>${fmtMoney(o.cost)}</dd></div>
        </dl>
        <p class="ref-opps__p ref-opps__p--strong">${esc(fmt('ref_rw_inv_return_fmt', { min: fmtMoney(Math.floor(o.cost * o.minReturn)), max: fmtMoney(Math.floor(o.cost * o.maxReturn)) }))}</p>
        <p class="ref-opps__p">${esc(fmt('ref_rw_inv_resolve_fmt', { day: String(o.resolveGameDay), days: String(daysLeft) }))}</p>
        <div class="ref-opps__btns">
          <button type="button" class="ref-opps__btn" data-act="invest-no">${esc(i18n.t('ref_rw_inv_decline'))}</button>
          <button type="button" class="ref-opps__btn ref-opps__btn--primary" data-act="invest-yes" ${afford ? '' : 'disabled aria-disabled="true"'}>${esc(i18n.t('ref_rw_inv_accept'))}</button>
        </div>
        ${afford ? '' : `<p class="ref-opps__why">${esc(fmt('ref_rw_inv_need_fmt', { amount: fmtMoney(Math.max(0, o.cost - s.money)) }))}</p>`}`
    } else if (panel === 'boost') {
      const act = activeBoosts()
      const pend = s.pendingBoosts
      body = `
        <div class="ref-opps__head"><span class="ref-opps__big">${medal('guclendirmeler', 'income_2x', '⚡', 40, 'ref-opps__big')}</span>
          <div class="ref-opps__ttl">${esc(i18n.t('ref_rw_boost_title'))}</div>
          <button type="button" class="ref-opps__x" data-act="close" aria-label="${esc(i18n.t('ref_rw_close'))}">✕</button></div>
        ${act.length ? `<div class="ref-opps__sec">${esc(i18n.t('ref_rw_boost_active_title'))}</div>
          ${act.map((a, i) => `<div class="ref-opps__row">${medal('guclendirmeler', BOOST_ART[a.mult] ?? 'income_2x', a.emoji, 32)}
            <span class="ref-opps__grow">${esc(a.label)}<small>${esc(fmt('ref_rw_income_mult_fmt', { mult: a.mult }))}</small></span>
            <b data-t="active${i}">${fmtClock(a.left)}</b></div>`).join('')}` : ''}
        ${pend.map((b) => `<div class="ref-opps__row">${medal('guclendirmeler', b.kind, b.emoji, 32)}
            <span class="ref-opps__grow">${esc(b.label)}<small>${esc(fmt('ref_rw_income_mult_fmt', { mult: BOOST_MULT[b.kind] ?? '2' }))} · ${fmtClock(b.durationMs)}</small></span>
            <button type="button" class="ref-opps__btn ref-opps__btn--primary ref-opps__btn--sm" data-act="boost-go" data-id="${esc(b.id)}">${esc(i18n.t('ref_rw_boost_activate'))}</button></div>`).join('')}`
    }
    scrim.innerHTML = `<div class="ref-opps__card" role="dialog">${body}</div>`
    scrim.hidden = false
  }

  /** Geri sayım metinlerini yerinde günceller (DOM'u yeniden kurmaz → dokunuş kaybolmaz). */
  function tickTexts(): void {
    const ev = eventInfo()
    const off = offerInfo()
    const act = activeBoosts()
    layer.querySelectorAll<HTMLElement>('[data-t]').forEach((el) => {
      const k = el.dataset.t!
      if (k === 'event' && ev) el.textContent = fmtClock(ev.left)
      else if (k === 'invest' && off) el.textContent = fmtClock(off.left)
      else if (k === 'boost' && act.length) el.textContent = fmtClock(act.reduce((a, b) => (b.left > a.left ? b : a)).left)
      else if (k.startsWith('active')) {
        const a = act[Number(k.slice(6))]
        if (a) el.textContent = fmtClock(a.left)
      }
    })
  }

  /* ── Etkileşim ── */
  layer.addEventListener('click', (e) => {
    const target = e.target as HTMLElement
    if (target === scrim) { closePanel(); return }
    const chipEl = target.closest<HTMLElement>('[data-chip]')
    if (chipEl) {
      const k = chipEl.dataset.chip
      // Sandık ve "+N" hap'ları ödül merkezine götürür (orada tüm bekleyen ödüller listelenir).
      if (k === 'chest' || k === 'more') { root.dispatchEvent(new CustomEvent('ref-open', { bubbles: true, detail: { page: 'achievements' } })); return }
      panel = k === 'event' ? 'event' : k === 'invest' ? 'invest' : 'boost'
      render(true)
      return
    }
    const actEl = target.closest<HTMLElement>('[data-act]')
    if (!actEl || (actEl as HTMLButtonElement).disabled) return
    switch (actEl.dataset.act) {
      case 'close': closePanel(); break
      case 'event-claim': {
        // REW-14: boş bonus slotu varsa altın fırsatın bonusu HEMEN başlar (2 dokunuş: hap → Bonusu al ve başlat).
        const beforeIds = new Set(s.pendingBoosts.map((b) => b.id))
        const anyActive = activeBoosts().length > 0
        if (s.claimGoldenEvent()) {
          const fresh = s.pendingBoosts.find((b) => !beforeIds.has(b.id))
          if (fresh && !anyActive && s.activatePendingBoost(fresh.id)) {
            refToast(i18n.t('ref_rw_boost_on_toast'), 'ok')
          } else {
            refToast(i18n.t('ref_rw_evt_added_toast'), 'ok')
          }
          doPersist()
        }
        panel = null; render(true)
        break
      }
      case 'invest-yes': {
        const o = s.investmentOffer
        const day = o?.resolveGameDay ?? 0
        if (s.acceptInvestmentOffer()) { refToast(fmt('ref_rw_inv_done_toast', { day: String(day) }), 'ok'); doPersist() }
        panel = null; render(true)
        break
      }
      case 'invest-no': s.dismissInvestmentOffer(); doPersist(); panel = null; render(true); break
      case 'boost-go':
        if (actEl.dataset.id && s.activatePendingBoost(actEl.dataset.id)) { refToast(i18n.t('ref_rw_boost_on_toast'), 'ok'); doPersist() }
        render(true)
        break
    }
  })

  // Başarılar sayfası bir ödül aldığında (RefAchievementsPage olayı) kaydet + sayacı güncelle.
  const onClaimed = (): void => { doPersist(); render() }
  root.addEventListener('ref-reward-claimed', onClaimed)

  // Sayfa gezintisi (HTML değişimi) hint çipini etkiler: kısa aralıkla tazelenir.
  const unsub = s.subscribe((ev) => {
    // LS-13: kaçan fırsatın adı (yerelleştirilmiş) ile bildir; ad yoksa genel etiket.
    if (ev.type === 'event_missed') {
      const missed = ev.event
      const nm = tRaw(`event_${missed.id}_title`) ?? i18n.t('ref_rw_evt_label')
      refToast(fmt('v4_fp_missed_named_fmt', { name: `${missed.emoji} ${nm}` }), 'err')
    }
    // REW-12: kabul edilen yatırımın sonucu nakde eklendiğinde görünür bildirim (tutarıyla).
    if (ev.type === 'investment_payout') refToast(fmt('v4_rw_investment_payout_fmt', { amount: fmtMoney(ev.amount) }), 'ok')
    if (ev.type === 'golden_event' || ev.type === 'investment_offer' || ev.type === 'event_claimed' || ev.type === 'event_missed' || ev.type === 'pending_boost_added' || ev.type === 'boost_activated') {
      render()
      return
    }
    if (dirtyTimer === null) {
      dirtyTimer = window.setTimeout(() => { dirtyTimer = null; render() }, 250)
    }
  })

  function teardown(): void {
    if (destroyed) return
    destroyed = true
    if (timer !== null) window.clearInterval(timer)
    if (dirtyTimer !== null) window.clearTimeout(dirtyTimer)
    unsub()
    root.removeEventListener('ref-reward-claimed', onClaimed)
    layer.remove()
    root.classList.remove('ref-opps-docked')
  }

  timer = window.setInterval(() => {
    if (root.isConnected) wasConnected = true
    else if (wasConnected) { teardown(); return }
    render()
  }, 500)
  if (root.isConnected) wasConnected = true
  render(true)
}
