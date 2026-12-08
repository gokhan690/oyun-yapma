import type { GameState } from '../../game/GameState'
import type { AdManager, RewardedAdType } from '../../ads/AdManager'
import { fmtMoney, refToast } from './refShared'
import { PRODUCERS, producerName } from '../../game/Economy'
import { calcDailyLoginReward } from '../../game/DailyGoal'
import { i18n, fmt } from '../../i18n'
import type { Translations } from '../../i18n/keys'
import { measureClaim, claimToast, type ClaimOutcome } from './extras/opportunities'
import { cardMayOpenNow } from './refOpenGuard'
import { artImg } from './refArt'
import { MS_PER_GAME_DAY } from '../../game/GameClock'
import './pages/decision.css'

/**
 * RefApp reward kuyruğu — ödül kartları (offline, geri dönüş, günlük, iflas kurtarma).
 *
 * v4 kuralları (REW-01..05, 08, 10):
 * - Bir ödül yalnız TALEP EDİLDİĞİNDE sunulmuş sayılır. Kart çizilmesi hiçbir kalıcı işaret yazmaz; yeniden
 *   yükleme sonrası talep edilmemiş ödül yeniden gösterilir ve ödül merkezinde (hub) her zaman listelidir.
 * - ✕ ve "Sonra" ödülü KORUR (kart kapanır, ödül merkezinde kalır). Hiçbir kapatma sessizce para vermez.
 *   UI-FIX: "Sonra" kartı O OTURUM için kapatır; kart yalnız yeni bir oturumda (yeniden yükleme) bir kez
 *   yeniden sunulur. Zamanlayıcıyla geri gelmez. Ödül merkezi her zaman listeler.
 * - Kartlar sheet'in üstüne ve son dokunuştan 2 sn içinde açılmaz (refOpenGuard).
 * - Kart tutarı = talepte kredilenen tutar (günlük için motorun kesin önizlemesi). Başarı ödülleri talep
 *   sırasında oluşursa talepten hemen sonra ayrı satırda gösterilir (`claimToast`).
 * - Oyun sırasında uygun hâle gelen ödüller (ör. günlük ödül) periyodik denetimle sıraya girer.
 *
 * State mutation'ın TEK kaynağı mevcut GameState metotlarıdır. UI yalnız kullanıcının onayını/ad izlemesini
 * toplar ve doğru metodu BİR kez çağırır.
 */
export type RewardId = 'migration' | 'offline' | 'comeback' | 'daily' | 'bankruptcy'
// UI-FIX 8: güncelleme iadesi (tek seferlik bilgi kartı) en önce gelir.
const ORDER: RewardId[] = ['migration', 'offline', 'comeback', 'daily', 'bankruptcy']

/** Reklam bonusu çarpanı: reklam yalnız ÜSTÜNE ekler, taban tutar her zaman ücretsiz verilir. */
const AD_BONUS_MULTIPLIER = 2
const DECISION_OVERLAY_SELECTOR = '.ref-decision-overlay'
const RETRY_MS = 800
const RECHECK_MS = 4000
// UI-FIX: 'Sonra' ile kapatılan ödüller (oturum boyunca, bellekte) yeniden sunulmaz.

const T = (key: string): string => i18n.t(key as keyof Translations)
const F = (key: string, params: Record<string, string | number>): string => fmt(key as keyof Translations, params)
const escHtml = (v: string): string => v.replace(/[&<>"']/g, (c) => (
  c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;'
))

/** O oturumda yaşanan iflasın ayrıntıları (yeniden yükleme sonrası yalnız seizedSnapshot kalır). */
interface BankruptcyInfo { loss: number; reason: string }

interface RewardSpec {
  id: RewardId
  emoji: string
  title: string
  /** Kartta gösterilen tutar (talepte kredilenenle aynı kaynak). */
  amount: number
  desc: string
  warn?: string
  /** Ücretsiz (taban) claim düğmesi etiketi. */
  primaryLabel: string
  /** Ek HTML (ör. iflas ayrıntıları, günlük seri bonusu). Metinler çağıran tarafından escape edilmiş olmalı. */
  detailHtml?: string
  /** Tanımlıysa ikinci düğme: reklam izle → çarpanlı (bonuslu) claim. */
  bonus?: { type: RewardedAdType; label: string; multiplier: number }
  /** UI-FIX 8: talepte açılacak başarıların ödemesi (engine: achievementPayoutIfEarned); 0 = yok. */
  achPreview?: number
  /** Tek seferlik bilgi kartı (güncelleme iadesi): "Tamam" ya da ✕ ile kapanır, bir daha gösterilmez. */
  oneTime?: boolean
  /** Büyük tutar satırı metni (yoksa fmtMoney(amount)). */
  amountText?: string
  /** GameState claim'i: kredilenen taban tutar + talepte açılan başarılar; null = bir şey alınmadı. */
  claim: (multiplier: number) => ClaimOutcome | null
  /** Açık "vazgeç" aksiyonu (geri alınamaz → iki dokunuşla onaylanır). */
  discard?: { label: string; confirm: string; run: () => void }
  /** Kartın değiştiğini anlatan imza: tutar veya seri değişirse kart yeniden çizilir. */
  sig: string
}

export class RefRewardQueue {
  private queue: RewardId[] = []
  private overlay: HTMLElement | null = null
  private overlayId: RewardId | null = null
  private overlaySig = ''
  /** Reklam beklerken ikinci aksiyonu engeller (çift claim koruması). */
  private busy = false
  private destroyed = false
  private readonly state: GameState
  private readonly ads: AdManager
  private readonly onClaimed: () => void
  private readonly onAllDone?: () => void
  private readonly onOpenChange?: (open: boolean) => void
  private allDoneFired = false
  private unsubscribe: (() => void) | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private recheckTimer: ReturnType<typeof setInterval> | null = null
  private adTimer: ReturnType<typeof setInterval> | null = null
  /** 'Sonra' / ✕ ile kapatılanlar: bu oturumda yeniden sunulmaz (ödül yine ödül merkezinde durur). */
  private dismissed = new Set<RewardId>()
  private bankruptcyInfo: BankruptcyInfo | null = null

  constructor(
    state: GameState,
    ads: AdManager,
    onClaimed: () => void,
    onAllDone?: () => void,
    onOpenChange?: (open: boolean) => void,
  ) {
    this.state = state
    this.ads = ads
    this.onClaimed = onClaimed
    this.onAllDone = onAllDone
    this.onOpenChange = onOpenChange
    // İflas OYUN SIRASINDA da oyuncuya anında söylenmeli.
    this.unsubscribe = state.subscribe((ev) => {
      // Günlük ödül Ana Sayfa'dan alındıysa açık günlük kart HEMEN kapanır (4 sn'lik yoklamayı beklemez; ikinci
      // dokunuş 0 kredilerdi). Ertelenir: kart kendi talebini bitirirken yeniden çizilmesin.
      if (ev.type === 'daily_reward') {
        setTimeout(() => { if (!this.destroyed && this.overlayId === 'daily') this.recheck() }, 0)
        return
      }
      if (ev.type !== 'bankruptcy') return
      this.bankruptcyInfo = { loss: ev.loss, reason: ev.reason }
      // Yeni bir iflas yeni bir ödüldür: önceki 'Sonra' onu engellemez.
      this.dismissed.delete('bankruptcy')
      if (this.destroyed) return
      if (this.isPending('bankruptcy') && !this.queue.includes('bankruptcy')) this.queue.push('bankruptcy')
      this.pump()
    })
  }

  isOpen(): boolean {
    return !!this.overlay
  }

  /**
   * Yapılacaklar satırı (oyuncu dokunuşu): bekleyen ödül kartını koruma/erteleme kuralı olmadan HEMEN açar
   * ('Sonra' ile kapatılmış olsa da). Başka bir kart açıksa veya ödül artık bekleyen değilse false.
   */
  openNow(id: RewardId): boolean {
    if (this.destroyed || this.overlay || !this.isPending(id)) return false
    const spec = this.specFor(id)
    if (!spec) return false
    this.dismissed.delete(id)
    this.queue = this.queue.filter((q) => q !== id)
    this.render(spec)
    return true
  }

  /** Bootstrap sonrası (ve kazanç hesabından sonra) çağrılır. Bekleyen ödülleri sıraya alır. */
  start(): void {
    if (this.destroyed) return
    this.enqueuePending()
    if (this.recheckTimer === null) this.recheckTimer = setInterval(() => this.recheck(), RECHECK_MS)
    this.pump()
  }

  private enqueuePending(): void {
    for (const id of ORDER) {
      if (this.dismissed.has(id)) continue
      if (this.isPending(id) && !this.queue.includes(id) && this.overlayId !== id) this.queue.push(id)
    }
  }

  /** Oyun sırasında uygun hâle gelen (ör. günlük ödül) ya da tutarı değişen ödüller için periyodik denetim. */
  private recheck(): void {
    if (this.destroyed) return
    if (this.overlay && this.overlayId) {
      const live = this.specFor(this.overlayId)
      if (!live) {
        // Kart açıkken ödül başka yoldan alındı/kayboldu: kartı kapat (ödül zaten yok).
        this.close()
        return
      }
      if (live.sig !== this.overlaySig) {
        // Tutar değişti (ör. başka bir yokluk eklendi): kart güncel tutarla yeniden çizilir.
        this.reopen(live)
        return
      }
    }
    this.enqueuePending()
    this.pump()
  }

  private isPending(id: RewardId): boolean {
    switch (id) {
      case 'migration':  return this.state.pendingMigrationRefund() !== null
      case 'offline':    return this.state.shouldPresentOfflineReward()
      case 'comeback':   return this.state.shouldPresentComeback()
      case 'daily':      return this.state.canClaimDaily() && this.state.canShowDailyRewardPrompt()
      case 'bankruptcy': return this.state.hasPendingBankruptcyRecovery()
    }
  }

  /** Başka bir karar modalı açıkken veya giriş akışı bitmemişken ödül gösterilmez. */
  private mustWait(): boolean {
    if (document.querySelector(DECISION_OVERLAY_SELECTOR)) return true
    // UI-FIX: açık bir sheet'in üstüne binmez; son dokunuştan sonraki 2 sn içinde açılmaz.
    if (!cardMayOpenNow()) return true
    return this.allDoneFired && !this.state.isIntroFlowReady()
  }

  private scheduleRetry(): void {
    if (this.retryTimer !== null || this.destroyed) return
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.pump()
    }, RETRY_MS)
  }

  private pump(): void {
    if (this.destroyed || this.overlay) return
    if (this.queue.some((id) => this.isPending(id)) && this.mustWait()) {
      this.scheduleRetry()
      return
    }
    let next = this.queue.shift()
    while (next && (!this.isPending(next) || this.dismissed.has(next))) next = this.queue.shift()
    if (!next) {
      if (!this.allDoneFired) {
        this.allDoneFired = true
        this.onAllDone?.()
      }
      return
    }
    const spec = this.specFor(next)
    if (spec) this.render(spec)
  }

  private seizedList(): string {
    return this.state.bankruptcySeizedSnapshot
      .map((b) => {
        const def = PRODUCERS.find((p) => p.id === b.id)
        return `${b.emoji} ${def ? producerName(def) : b.name} ×${b.units}`
      })
      .join(', ')
  }

  /** Canlı ödül tanımı (yoksa null). Kart ve yenileme aynı kaynaktan beslenir. */
  private specFor(id: RewardId): RewardSpec | null {
    const s = this.state
    switch (id) {
      case 'migration': {
        const r = s.pendingMigrationRefund()
        if (!r) return null
        const money = r.items.filter((i) => i.currency === 'money').reduce((n, i) => n + i.amount, 0)
        const pp = r.items.filter((i) => i.currency === 'prestige').reduce((n, i) => n + i.amount, 0)
        // Aynı nedenli kalemler tek satırda toplanır ("modernizasyon iadesi ×4 · ₺2.2M"): 7 benzer satır yerine kısa liste.
        const grouped = new Map<string, { reasonKey: string; currency: 'money' | 'prestige'; amount: number; n: number }>()
        for (const i of r.items) {
          const k = `${i.reasonKey}|${i.currency}`
          const g = grouped.get(k)
          if (g) { g.amount += i.amount; g.n++ } else grouped.set(k, { reasonKey: i.reasonKey, currency: i.currency, amount: i.amount, n: 1 })
        }
        const lines = [...grouped.values()].map((g) => `<p class="ref-reward-detail">${T(g.reasonKey)}${g.n > 1 ? ` ×${g.n}` : ''} · <b>${g.currency === 'money' ? fmtMoney(g.amount) : F('v4_mig_pp_fmt', { n: String(g.amount) })}</b></p>`)
        if (money > 0 && pp > 0) lines.push(`<p class="ref-reward-detail"><b>${F('v4_mig_total_fmt', { amount: fmtMoney(money) })}</b> + ${F('v4_mig_pp_fmt', { n: String(pp) })}</p>`)
        else if (money > 0) lines.push(`<p class="ref-reward-detail"><b>${F('v4_mig_total_fmt', { amount: fmtMoney(money) })}</b></p>`)
        return {
          id, emoji: '🛠️', title: T('v4_mig_card_title'),
          amount: money,
          amountText: money > 0 ? undefined : F('v4_mig_pp_fmt', { n: String(pp) }),
          desc: T('v4_mig_card_desc'),
          detailHtml: lines.join(''),
          primaryLabel: T('v4_mig_ack'),
          oneTime: true,
          // Tutar zaten hesapta (yükleme sırasında kredilendi); "Tamam" yalnız kartı kapatır ve kaydı işaretler.
          claim: () => { s.ackMigrationRefund(); return { base: 0, achMoney: 0, achievements: [] } },
          sig: `migration:${money}:${pp}`,
        }
      }
      case 'offline': {
        if (!s.hasPendingOfflineReward()) return null
        const base = Math.floor(s.pendingOfflineEarnings)
        const total = Math.floor(base * AD_BONUS_MULTIPLIER)
        const settlementAt = s.offlineRewardSettlementAt ?? 0
        // REW-11: tutarın dayanağı — yokluk süresi × günlük üretim (motor değerleri); en fazla kaç gün sayıldığı.
        const basis = s.offlineRewardBasis()
        // Oyuncu "oyun günü"nü bilmez: yokluk gerçek süreyle söylenir (1 oyun günü = MS_PER_GAME_DAY), üst sınır da öyle.
        const realDur = (ms: number): string => {
          const mins = Math.max(1, Math.round(ms / 60_000))
          const [unit, n] = mins >= 120 ? ['hour', Math.round(mins / 6) / 10] : ['minute', mins]
          try { return new Intl.NumberFormat(i18n.getLang(), { style: 'unit', unit, unitDisplay: 'long', maximumFractionDigits: 1 }).format(n as number) } catch { return `${n} ${unit}` }
        }
        const basisTxt = basis
          ? F('hp_offline_basis_fmt', {
            // Gerçek yokluk (sınırsız); ödül yalnız `max` kadarını sayar. Eskiden sınırlanmış süre 'yokluğun' diye yazılıyordu (3 sa → '58 dakika').
            time: realDur(Math.max(basis.awayMs ?? 0, basis.gameDays * MS_PER_GAME_DAY)),
            rate: fmtMoney(Math.round(basis.perGameDay)),
            max: realDur(s.offlineCapMs()),
          })
          : ''
        return {
          id, emoji: '💰', title: i18n.t('ref_reward_offline_title'),
          amount: base,
          desc: basisTxt ? `${i18n.t('ref_reward_offline_desc')} ${basisTxt}` : i18n.t('ref_reward_offline_desc'),
          primaryLabel: F('ref_offline_claim', { amount: fmtMoney(base) }),
          bonus: {
            type: 'offline_bonus',
            multiplier: AD_BONUS_MULTIPLIER,
            label: F('ref_offline_claim_ad', { amount: fmtMoney(total), bonus: fmtMoney(total - base) }),
          },
          claim: (multiplier) => measureClaim(s, () => { const m = s.claimOfflineReward(settlementAt, multiplier); return { ok: m > 0, money: m } }),
          // Çevrimdışı talep de başarı kontrolünü çalıştırır (engine): kartta ön izleme = kredi.
          achPreview: s.achievementPayoutIfEarned(base, { countsAsEarned: false }),
          sig: `offline:${base}:${settlementAt}`,
        }
      }
      case 'comeback': {
        if (!s.hasPendingComeback()) return null
        const base = Math.floor(s.comebackPending)
        const total = Math.floor(base * AD_BONUS_MULTIPLIER)
        const settlementAt = s.comebackSettlementAt ?? 0
        return {
          id, emoji: '🎁', title: fmt('hfix_comeback_title_fmt', { name: s.playerName.trim() || 'Baron' }),
          amount: base,
          desc: i18n.t('ref_reward_comeback_desc'),
          primaryLabel: F('ref_offline_claim', { amount: fmtMoney(base) }),
          bonus: {
            type: 'comeback_bonus',
            multiplier: AD_BONUS_MULTIPLIER,
            label: F('ref_offline_claim_ad', { amount: fmtMoney(total), bonus: fmtMoney(total - base) }),
          },
          claim: (multiplier) => measureClaim(s, () => { const m = s.claimComebackBonus(multiplier); return { ok: m > 0, money: m } }),
          achPreview: s.achievementPayoutIfEarned(base, { countsAsEarned: false, flags: { comebackClaimed: true } }),
          sig: `comeback:${base}:${settlementAt}`,
        }
      }
      case 'daily': {
        if (!this.isPending('daily')) return null
        const warn = s.peekDailyStreakReset() ? i18n.t('ref_reward_daily_streak_reset') : undefined
        const amount = s.dailyLoginRewardPreview()
        // Seri bonusu (7/14/30. gün) ayrı satırda: kartın büyük tutarı yine kredilenin tamamıdır.
        const base = calcDailyLoginReward(s.nextDailyStreak(), s.incomePerDay())
        const milestone = Math.max(0, amount - base)
        return {
          id, emoji: '🗓️', title: i18n.t('ref_reward_daily_title'),
          amount,
          desc: i18n.t('ref_reward_daily_desc'),
          warn,
          // UI-FIX 5: seri numarası kartta da görünür (kırıldıysa yeni seri: 1. gün; uyarı ayrıca yazılır).
          detailHtml: `<p class="ref-reward-detail"><b>${F('v4_rw_daily_streak_fmt', { n: String(s.nextDailyStreak()) })}</b></p>`
            + (milestone > 0 ? `<p class="ref-reward-detail"><b>${F('v4_rw_daily_bonus_fmt', { amount: fmtMoney(milestone) })}</b></p>` : ''),
          primaryLabel: i18n.t('ref_reward_daily_btn'),
          claim: () => measureClaim(s, () => { const m = s.claimDailyReward(); return { ok: m > 0, money: m } }),
          achPreview: s.achievementPayoutIfEarned(amount, { flags: { dailyStreak: s.nextDailyStreak() } }),
          sig: `daily:${amount}:${s.nextDailyStreak()}`,
        }
      }
      case 'bankruptcy': {
        if (!s.hasPendingBankruptcyRecovery()) return null
        const info = this.bankruptcyInfo
        // Kayıtlı rapor (yeniden yükleme sonrası da var); eski kayıtta yoksa yalnız haczedilenler listelenir.
        const rep = s.bankruptcyReport
        const base = s.bankruptcyRecoveryPreview(1)
        const total = s.bankruptcyRecoveryPreview(AD_BONUS_MULTIPLIER)
        const unitsText = (mult: number): string => s.bankruptcyRecoveryUnitsPreview(mult)
          .map((u) => { const d = PRODUCERS.find((p) => p.id === u.id); return `${d?.emoji ?? ''} ${d ? producerName(d) : u.id} ×${u.units}` })
          .join(', ')
        const baseUnits = s.bankruptcyRecoveryUnitsPreview(1).reduce((n, u) => n + u.units, 0)
        const adUnits = s.bankruptcyRecoveryUnitsPreview(AD_BONUS_MULTIPLIER).reduce((n, u) => n + u.units, 0)
        const parts: string[] = []
        const reasonTxt = rep?.reason ?? info?.reason
        if (reasonTxt) parts.push(`<p class="ref-reward-detail">${F('ref_bank_reason', { reason: escHtml(reasonTxt) })}</p>`)
        else if (info || rep) parts.push(`<p class="ref-reward-detail">${T('ref_bank_reason_generic')}</p>`)
        const seized = this.seizedList()
        if (rep) {
          // KAYBEDİLENLER (gerçek sayılar: motor raporu)
          if (seized) parts.push(`<p class="ref-reward-detail">${F('fl1_bank_seized_fmt', { list: escHtml(seized), amount: fmtMoney(rep.businessLoss) })}</p>`)
          const sv: string[] = []
          if (rep.depositLoss > 0) sv.push(F('fl1_bank_deposit_part_fmt', { amount: fmtMoney(rep.depositLoss) }))
          if (rep.bondLoss > 0) sv.push(F('fl1_bank_bonds_part_fmt', { amount: fmtMoney(rep.bondLoss) }))
          if (sv.length) parts.push(`<p class="ref-reward-detail">${F('fl1_bank_savings_fmt', { parts: sv.join(', ') })}</p>`)
          if (rep.portfolioSold > 0 || rep.portfolioLoss > 0) {
            parts.push(`<p class="ref-reward-detail">${F('fl1_bank_portfolio_fmt', { sold: fmtMoney(rep.portfolioSold), loss: fmtMoney(rep.portfolioLoss) })}</p>`)
          }
          parts.push(`<p class="ref-reward-detail"><b>${F('ref_bank_loss', { amount: fmtMoney(rep.loss) })}</b></p>`)
          // KALANLAR / RAHATLAMA
          if (rep.loanBefore > 0) {
            const pct = Math.max(0, Math.round((1 - rep.loanAfter / rep.loanBefore) * 100))
            parts.push(`<p class="ref-reward-detail">${F('fl1_bank_loan_fmt', { before: fmtMoney(rep.loanBefore), after: fmtMoney(rep.loanAfter), pct })}</p>`)
          }
          if (rep.creditAfter !== rep.creditBefore) parts.push(`<p class="ref-reward-detail">${F('fl1_bank_credit_fmt', { before: rep.creditBefore, after: rep.creditAfter })}</p>`)
          parts.push(`<p class="ref-reward-detail">${T('fl1_bank_kept_fmt')}</p>`)
          if (s.bankruptcySeizedSnapshot.some((it) => it.assignedManager)) parts.push(`<p class="ref-reward-detail">${T('fl1_bank_mgr_idle')}</p>`)
        } else {
          if (info) parts.push(`<p class="ref-reward-detail"><b>${F('ref_bank_loss', { amount: fmtMoney(info.loss) })}</b></p>`)
          if (seized) parts.push(`<p class="ref-reward-detail">${F('ref_bank_seized', { list: escHtml(seized) })}</p>`)
        }
        if (!rep) parts.push(`<p class="ref-reward-detail">${T('ref_bank_offer')}</p>`)
        if (baseUnits > 0) parts.push(`<p class="ref-reward-detail">${F('fl1_bank_restore_fmt', { list: escHtml(unitsText(1)) })}</p>`)
        const live = !!(rep || info)
        return {
          id, emoji: '⚠️', title: live ? T('ref_bank_live_title') : i18n.t('ref_reward_bankruptcy_title'),
          amount: base,
          amountText: `<small class="ref-reward-amount__cap">${T('fl1_bank_back_cap')}</small>${fmtMoney(base)}`,
          desc: live ? '' : i18n.t('ref_reward_bankruptcy_desc'),
          detailHtml: parts.join(''),
          primaryLabel: F('ref_bank_claim', { amount: fmtMoney(base) }),
          bonus: {
            type: 'bankruptcy_recovery',
            multiplier: AD_BONUS_MULTIPLIER,
            // "ve daha çok işletme": yalnız reklamlı oran gerçekten daha çok birim getiriyorsa söylenir.
            label: adUnits > baseUnits
              ? F('ref_bank_claim_ad', { amount: fmtMoney(total) })
              : F('fl1_bank_claim_ad_cash', { amount: fmtMoney(total) }),
          },
          claim: (multiplier) => measureClaim(s, () => { const m = s.claimBankruptcyRecovery(multiplier); return { ok: m > 0, money: m } }),
          discard: { label: i18n.t('ref_reward_discard'), confirm: T('ref_bank_decline_confirm'), run: () => s.discardBankruptcyRecovery() },
          achPreview: s.achievementPayoutIfEarned(base),
          sig: `bankruptcy:${base}:${baseUnits}:${adUnits}`,
        }
      }
    }
  }

  private adHint(): string | null {
    const check = this.ads.canShowRewarded()
    if (check.ok) return null
    const sec = /(\d+)/.exec(check.reason ?? '')?.[1]
    return sec ? F('ref_reward_ad_wait', { sec }) : T('ref_reward_ad_limit')
  }

  private render(spec: RewardSpec): void {
    const overlay = document.createElement('div')
    overlay.className = 'ref-reward-overlay'
    overlay.innerHTML = `
      <div class="ref-reward-card ref-reward-card--${spec.id}" role="dialog" aria-modal="true">
        <button class="ref-reward-close" type="button" aria-label="${i18n.t('v4_rw_later')}">✕</button>
        <div class="ref-reward-emoji">${artImg({ group: 'oduller', id: spec.id, kind: 'icon', size: 64, cls: 'ref-reward-art', eager: true, fallbackHtml: spec.emoji })}</div>
        <h2 class="ref-reward-title">${spec.title}</h2>
        <div class="ref-reward-amount">${spec.amountText ?? fmtMoney(spec.amount)}</div>
        ${spec.achPreview && spec.achPreview > 0 ? `<p class="ref-reward-ach" role="note">${F('v4_rw_pre_ach_fmt', { base: fmtMoney(spec.amount), ach: fmtMoney(spec.achPreview), total: fmtMoney(spec.amount + spec.achPreview) })}</p>` : ''}
        ${spec.desc ? `<p class="ref-reward-desc">${spec.desc}</p>` : ''}
        ${spec.detailHtml ?? ''}
        ${spec.warn ? `<p class="ref-reward-warn">⚠️ ${spec.warn}</p>` : ''}
        <button class="ref-reward-primary" type="button" data-reward-id="${spec.id}">${spec.primaryLabel}</button>
        ${spec.bonus ? `<button class="ref-reward-bonus" type="button">${spec.bonus.label}</button><p class="ref-reward-hint" role="status"></p>` : ''}
        ${spec.discard ? `<button class="ref-reward-discard" type="button" data-discard="1">${spec.discard.label}</button>` : ''}
        ${spec.oneTime ? '' : `<button class="ref-reward-discard" type="button" data-later="1">${i18n.t('v4_rw_later')}</button>
        <p class="ref-reward-desc">${i18n.t('v4_rw_later_hint')}</p>`}
      </div>
    `
    const wasOpen = this.overlay !== null
    this.overlay = overlay
    this.overlayId = spec.id
    this.overlaySig = spec.sig
    document.body.appendChild(overlay)
    if (!wasOpen) this.onOpenChange?.(true)

    const primary = overlay.querySelector<HTMLButtonElement>('.ref-reward-primary')!
    const closeBtn = overlay.querySelector<HTMLButtonElement>('.ref-reward-close')!
    const laterBtns = overlay.querySelectorAll<HTMLButtonElement>('[data-later="1"]')
    const discardBtn = overlay.querySelector<HTMLButtonElement>('[data-discard="1"]')
    const bonusBtn = overlay.querySelector<HTMLButtonElement>('.ref-reward-bonus')
    const hintEl = overlay.querySelector<HTMLElement>('.ref-reward-hint')

    // Reklam kapalıysa sebebi/kalan süreyi göster, açılınca düğmeyi aç.
    const syncAd = (): void => {
      if (!bonusBtn || this.busy) return
      const hint = this.adHint()
      bonusBtn.disabled = hint !== null
      if (hintEl) hintEl.textContent = hint ?? ''
    }
    syncAd()
    if (bonusBtn) this.adTimer = setInterval(syncAd, 1000)

    // ✕ ve "Sonra": ödül KALIR (ödül merkezinde). Hiçbir kapatma para vermez.
    const later = (): void => {
      if (this.busy) return
      // Tek seferlik kart (güncelleme iadesi): kapatmak kaydı işaretler, bir daha gösterilmez.
      if (spec.oneTime) this.state.ackMigrationRefund()
      this.dismissed.add(spec.id)
      this.close()
    }
    closeBtn.addEventListener('click', later)
    laterBtns.forEach((b) => b.addEventListener('click', later))

    // Geri alınamaz vazgeçme: ilk dokunuş onay ister, ikincisi uygular.
    let discardArmed = false
    discardBtn?.addEventListener('click', () => {
      if (this.busy) return
      if (!discardArmed) {
        discardArmed = true
        discardBtn.textContent = spec.discard!.confirm
        discardBtn.classList.add('is-armed')
        return
      }
      spec.discard!.run()
      this.onClaimed()
      this.close()
    })

    primary.addEventListener('click', () => { this.collect(spec, 1) })
    bonusBtn?.addEventListener('click', () => { void this.handleBonus(spec, primary, bonusBtn, hintEl) })
  }

  /** Açık kartı güncel tutarla yeniden çizer (oynanışta tutar değiştiğinde). */
  private reopen(spec: RewardSpec): void {
    this.overlay?.remove()
    this.overlay = null
    if (this.adTimer !== null) { clearInterval(this.adTimer); this.adTimer = null }
    this.render(spec)
  }

  /** Taban (ücretsiz) veya çarpanlı claim: para verir, sonucu gösterir, kapatır. */
  private collect(spec: RewardSpec, multiplier: number): void {
    if (this.busy) return
    this.busy = true
    const outcome = spec.claim(multiplier)
    if (outcome) {
      // Tek seferlik bilgi kartı: tutar zaten hesapta; talep bildirimi yok.
      if (spec.oneTime) { this.close(); return }
      // UI-FIX 4: para vermeyen talep (ör. boost) "+₺0" yazmaz; ne alındığı yazılır.
      const paid = outcome.base + outcome.achMoney
      claimToast(outcome, paid >= 1 ? `+${fmtMoney(paid)}` : F('ref_rw_claimed_toast_fmt', { reward: spec.title }))
      this.onClaimed()
      this.close()
      return
    }
    // Kart açıkken tutar değişmiş olabilir (kayıt eşleşmedi): güncel tutarla yeniden göster, para verme.
    const live = this.specFor(spec.id)
    if (live) {
      this.busy = false
      this.reopen(live)
      return
    }
    refToast(i18n.t('ref_reward_already_claimed'), 'err')
    this.close()
  }

  private async handleBonus(
    spec: RewardSpec,
    primary: HTMLButtonElement,
    btn: HTMLButtonElement,
    hintEl: HTMLElement | null,
  ): Promise<void> {
    if (this.busy || !spec.bonus) return
    this.busy = true
    const restore = btn.textContent
    btn.disabled = true
    primary.disabled = true
    btn.textContent = i18n.t('ref_reward_ad_loading')

    const res = await this.ads.showRewarded(spec.bonus.type)
    if (this.destroyed) return
    if (!res.success) {
      // Sahte başarı yok: bonus verilmez, taban tutar yine alınabilir.
      this.busy = false
      primary.disabled = false
      btn.textContent = restore
      const hint = this.adHint()
      if (hintEl) hintEl.textContent = hint ?? i18n.t('ref_reward_ad_failed')
      btn.disabled = hint !== null
      return
    }
    this.state.incrementRewardedAdCount()
    this.busy = false
    this.collect(spec, spec.bonus.multiplier)
  }

  private close(): void {
    const wasOpen = this.overlay !== null
    this.overlay?.remove()
    this.overlay = null
    this.overlayId = null
    this.overlaySig = ''
    this.busy = false
    if (this.adTimer !== null) {
      clearInterval(this.adTimer)
      this.adTimer = null
    }
    if (wasOpen) this.onOpenChange?.(false)
    this.pump()
  }

  destroy(): void {
    this.destroyed = true
    const wasOpen = this.overlay !== null
    this.overlay?.remove()
    this.overlay = null
    this.overlayId = null
    this.unsubscribe?.()
    this.unsubscribe = null
    if (this.retryTimer !== null) clearTimeout(this.retryTimer)
    this.retryTimer = null
    if (this.recheckTimer !== null) clearInterval(this.recheckTimer)
    this.recheckTimer = null
    if (this.adTimer !== null) clearInterval(this.adTimer)
    this.adTimer = null
    if (wasOpen) this.onOpenChange?.(false)
    this.queue = []
  }
}
