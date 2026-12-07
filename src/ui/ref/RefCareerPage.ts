import { sectionTitle, fmtMoney, fmtMoneyTrim, refToast, refToastGain, escapeHtml } from './refShared'
import { artImg } from './refArt'
import { i18n, fmt, requiredDomainText } from '../../i18n'
import { RefSubTabs } from './RefSubTabs'
import type { RefCareerVM } from './refAppDataAdapter'
import type { RefPage } from './RefApp'
import type { GameState } from '../../game/GameState'
import type { DiseaseId } from '../../game/Diseases'
import { FAME_CAREERS, fameLevelLabel, fameCareerName, fameActionLabel } from '../../game/Fame'
import type { FameCareerType } from '../../game/Fame'
import { diseaseDef, diseaseName } from '../../game/Diseases'
import { PLAYER_RANKS, rankProgress, rankName } from '../../game/PlayerRank'
import { JOB_DEFS, EDUCATION_DEFS, LIFESTYLE_DEFS, profileJobLabel, educationLabel, lifestyleLabel } from '../../game/CharacterProfile'
import {
  CAREER_JOBS, BINDABLE_CAREER_ACTION_IDS, careerJobDef, careerActionPreview, careerJobName, careerJobDesc,
  dailyCareerWage, FIRST_GOAL_TARGET, backgroundDef, careerBgName, careerBgBonus, careerWageMultiplier, careerStressPenalty, JOB_DAILY_STRESS_SCALE,
  type CareerJobId, type CareerActionId, type CareerJobChangeResult, type MissingCareerRequirement,
} from '../../game/Career'
import { WELLBEING_ACTIVITIES, dailyStressDelta, wellbeingName, type WellbeingActivityId } from '../../game/Lifestyle'
import { PRODUCERS, producerName } from '../../game/Economy'
import { MS_PER_GAME_DAY, REAL_SECONDS_PER_GAME_DAY, gameDay } from '../../game/GameClock'
import { careerChorePreview, remainingCareerActions } from '../../game/NextBestAction'

/** Kariyer aksiyon butonlarının etiket/emoji/açıklaması. */
function buildCareerActionMeta(): Record<string, { emoji: string; label: string; desc: string }> {
  return {
    mesai:      { emoji: '🕘', label: i18n.t('ref_career_action_mesai_label'),      desc: i18n.t('ref_career_action_mesai_desc') },
    ek_mesai:   { emoji: '🌙', label: i18n.t('ref_career_action_ek_mesai_label'),   desc: i18n.t('ref_career_action_ek_mesai_desc') },
    egitim_al:  { emoji: '📚', label: i18n.t('ref_career_action_egitim_al_label'),  desc: i18n.t('ref_career_action_egitim_al_desc') },
    networking: { emoji: '🤝', label: i18n.t('ref_career_action_networking_label'), desc: i18n.t('ref_career_action_networking_desc') },
  }
}

/**
 * Şöhret (Fame) sekmesi/paneli production UI'da şimdilik GİZLİ. Fame sistemi,
 * FameState, save migration, gelir hesapları ve mevcut veri KORUNUR — yalnız
 * görünürlük kapalı. İleride tek noktadan açmak için bu sabiti true yap.
 */
const FAME_UI_ENABLED = false

/** Kariyer Sağlık sekmesinde bağlanan günlük rutin aksiyonları. */
type RoutineId = 'exercise' | 'meditate' | 'read' | 'network' | 'family'
/** Motorun sunduğu 5 günlük rutin (günde en fazla `max` tanesi). Etkiler sayısız, dürüst tarif. */
const ROUTINE_META: { id: RoutineId; emoji: string; labelKey: string; effectKey: string }[] = [
  { id: 'exercise', emoji: '🏃', labelKey: 'career_routine_exercise_label', effectKey: 'career_routine_exercise_effect' },
  { id: 'meditate', emoji: '🧘', labelKey: 'career_routine_meditate_label', effectKey: 'career_routine_meditate_effect' },
  { id: 'read', emoji: '📖', labelKey: 'career_routine_read_label', effectKey: 'career_routine_read_effect' },
  { id: 'network', emoji: '🤝', labelKey: 'career_routine_network_label', effectKey: 'career_routine_network_effect' },
  { id: 'family', emoji: '👨‍👩‍👧', labelKey: 'career_routine_family_label', effectKey: 'career_routine_family_effect' },
]

/** Aynı düğmeye bu süre içinde ikinci dokunuş yok sayılır. */
const TAP_GUARD_MS = 300

/** Kariyer Sağlık sekmesinde gösterilen stres tedavileri (yalnız bu ikisi). */
const CAREER_WELLBEING_IDS: WellbeingActivityId[] = ['terapi', 'meditasyon']

/**
 * TUR15-C2 — careerPath id → i18n key ("yol" chip'i, iş kartında). Career.ts'teki
 * 6 sabit careerPath id'siyle eşleşir; unlock mantığını etkilemez, salt görünüm.
 */
const CAREER_PATH_LABEL_KEY: Record<string, string> = {
  lojistik: 'career_path_lojistik',
  gida: 'career_path_gida',
  satis: 'career_path_satis',
  teknoloji: 'career_path_teknoloji',
  finans: 'career_path_finans',
  siyaset: 'career_path_siyaset',
}

/* ── Ortak yardımcılar: Kariyer sayfası VE ana sayfa koçu AYNI motor çağrılarını kullanır ─────────── */

/**
 * Aksiyonun ÖNGÖRÜLEN para kısmı, motorun uyguladığı gibi: taban ücret × (1 + Satışçı kariyer geliri bonusu).
 * Motor (GameState.runCareerAction) bonusu hem taban hem prim üzerine uygular; önizleme aynısını gösterir.
 */
export function careerPayWithBg(s: GameState, id: CareerActionId): number {
  const pay = careerActionPreview(s.career, id, s.incomePerDay()).pay
  const b = backgroundDef(s.characterBackground)?.activeIncomeBonus ?? 0
  return pay > 0 && b > 0 ? Math.floor(pay * (1 + b)) : pay
}

/** Tek kariyer aksiyonu: motor çağrısı + gerçek sonuç (önizleme farkından prim). */
export function runCareerAction(s: GameState, id: CareerActionId): { ok: boolean; money: number; bonus: number; xp: number; stress: number; levelUp: boolean } {
  const prePay = careerPayWithBg(s, id)
  const r = s.doCareerAction(id)
  const ok = r.money > 0 || r.xp > 0
  return { ok, money: r.money, bonus: Math.max(0, r.money - prePay), xp: r.xp, stress: r.stressDelta, levelUp: r.levelUp }
}

/** Para/XP/stres parçaları ("+₺54 (prim +₺4) · +10 XP · 😤 +2"). */
export function careerResultBits(money: number, bonus: number, xp: number, stress: number): string[] {
  const parts: string[] = []
  if (money > 0) parts.push(`+${fmtMoney(money)}${bonus > 0 ? ` (${i18n.t('ref_career_bonus_suffix')} +${fmtMoney(bonus)})` : ''}`)
  if (xp > 0) parts.push(`+${xp} XP`)
  if (stress > 0) parts.push(`😤 +${stress}`)
  else if (stress < 0) parts.push(`😌 −${Math.abs(stress)}`)
  return parts
}

/** Bugün kalan TÜM bağlı aksiyonları yapar (motorun BINDABLE sırası). Toast metnini döndürür; hiç yapılamadıysa null. */
export function runRemainingCareerChores(s: GameState, onEach?: (id: CareerActionId, r: ReturnType<typeof runCareerAction>) => void): { n: number; toast: string | null; levelUp: boolean } {
  const tot = { n: 0, money: 0, bonus: 0, xp: 0, stress: 0, levelUp: false }
  for (const id of remainingCareerActions(s)) {
    const r = runCareerAction(s, id)
    if (!r.ok) continue
    onEach?.(id, r)
    tot.n++; tot.money += r.money; tot.bonus += r.bonus; tot.xp += r.xp; tot.stress += r.stress; tot.levelUp = tot.levelUp || r.levelUp
  }
  if (tot.n === 0) return { n: 0, toast: null, levelUp: false }
  const bits = careerResultBits(tot.money, tot.bonus, tot.xp, tot.stress)
  if (tot.levelUp) bits.push('🎉 ' + i18n.t('ref_career_toast_level_up'))
  return { n: tot.n, toast: `✅ ${fmt('ref_career_toast_do_all_fmt', { n: String(tot.n) })}: ${bits.join(' · ')}`, levelUp: tot.levelUp }
}

/** Stres tedavisi satın al + DOĞRU delta ile toast (tek stres sayısı: öncesi − sonrası). Başarılıysa true. */
export function buyWellbeingWithToast(s: GameState, id: WellbeingActivityId): boolean {
  const st0 = s.career.stress
  const ok = s.buyWellbeing(id)
  const dStress = Math.round(st0 - s.career.stress)
  if (ok) refToast('🧘 ' + (dStress > 0 ? fmt('ref_career_delta_stress_fmt', { n: String(dStress) }) : i18n.t('ref_career_toast_activity_done')), 'ok')
  else refToast('💸 ' + i18n.t('ref_career_toast_insufficient_funds'), 'err')
  return ok
}

/** Rutin önizlemesi: sayılar motorun dailyRoutinePreview'inden (doDailyRoutine tam bunu uygular). */
function routinePreviewText(s: GameState, id: RoutineId): string | null {
  const r = s.dailyRoutinePreview(id)
  const bits: string[] = []
  const stress = Math.round(r.stressActual)
  if (stress < 0) bits.push(fmt('ref_career_delta_stress_fmt', { n: String(Math.abs(stress)) }))
  if (Math.round(r.health) > 0) bits.push(fmt('ref_career_delta_health_fmt', { n: String(Math.round(r.health)) }))
  if (Math.round(r.money) > 0) bits.push(`+${fmtMoney(Math.round(r.money))}`)
  if (r.incomeBoostPct > 0) bits.push(fmt('ref_career_routine_boost_fmt', { pct: String(r.incomeBoostPct) }))
  if (r.spouseSatisfaction > 0) bits.push(fmt('ref_career_routine_spouse_fmt', { n: String(r.spouseSatisfaction) }))
  if (r.childHappiness > 0) bits.push(fmt('ref_career_routine_child_fmt', { n: String(r.childHappiness) }))
  return bits.length > 0 ? bits.join(' · ') : null
}

function buildMockCareer(): RefCareerVM {
  return {
    jobTitle: i18n.t('ref_career_mock_job_title'), level: 24, salaryDaily: 48_000, stress: 48,
    xpPct: 64, xpText: '₺248M / ₺1Mr', nextRank: i18n.t('ref_career_mock_next_rank'), seniorityYears: 6,
    health: 72, healthLabel: i18n.t('ref_health_good'), diseases: [], fame: 0, fameLabel: fameLevelLabel(0),
    fameCareerName: null, fameCareerType: null, fameIsActive: false, karma: 0, siblingCount: 0,
  }
}

export class RefCareerPage implements RefPage {
  readonly el: HTMLElement
  get title() { return i18n.t('ref_career_title') }

  private tabs: RefSubTabs
  private jobCard!: HTMLElement
  private profileCard!: HTMLElement
  private vm: RefCareerVM
  private state?: GameState
  private onPersist?: () => void
  private lastDynSig = ''
  private lastJobSig = ''
  /** Bugün yapılan aksiyonların gerçek sonucu (para, prim, XP, stres) — satırda gösterilir. */
  private results: Partial<Record<CareerActionId, { money: number; bonus: number; xp: number; stress: number }>> = {}
  private justDone: CareerActionId | null = null
  private flash: { id: number; html: string; until: number } | null = null
  private flashSeq = 0
  private jobsOpen = false
  private lastRankIdx = -1
  private lastDayIdx = -1
  /** Satır içi onay: işten ayrılma / patron moduna geçiş / daha düşük maaşlı işe geçiş. */
  private confirm: 'leave' | 'entre' | 'downgrade' | null = null
  /** 'downgrade' onayı bekleyen hedef iş. */
  private pendingJob: CareerJobId | null = null
  private lastTapKey = ''
  private lastTapAt = 0
  /** Geri sayım/canlı kontrol zamanlayıcısı (HC-17: destroy'da temizlenir). */
  private tickId: number | null = null

  constructor(vm?: RefCareerVM, state?: GameState, onPersist?: () => void) {
    this.state = state
    this.onPersist = onPersist
    this.vm = vm ?? buildMockCareer()
    if (state) this.vm = this.buildVMFromState(state)

    this.el = document.createElement('div')
    this.el.className = 'ref-page ref-career-page'

    const tabDefs = [
      { id: 'job',    label: i18n.t('ref_career_tab_job'),    icon: '💼' },
      { id: 'health', label: i18n.t('ref_career_tab_health'), icon: '❤️' },
    ]
    if (FAME_UI_ENABLED) tabDefs.push({ id: 'fame', label: i18n.t('ref_career_tab_fame'), icon: '⭐' })
    this.tabs = new RefSubTabs(tabDefs)
    this.el.appendChild(this.tabs.tabsEl)
    const secJob = this.tabs.section('job')
    this.el.appendChild(secJob)
    this.el.appendChild(this.tabs.section('health'))
    if (FAME_UI_ENABLED) this.el.appendChild(this.tabs.section('fame'))

    this.jobCard = document.createElement('div')
    this.jobCard.className = 'ref-job-card'
    this.jobCard.innerHTML = this.jobCardHtml(this.vm)
    secJob.appendChild(this.jobCard)

    // Karakter profili (onboarding seçimleri) — İş sekmesinde
    this.profileCard = document.createElement('div')
    this.profileCard.className = 'ref-career-profile'
    this.profileCard.innerHTML = this.profileHtml()
    secJob.appendChild(this.profileCard)

    this.renderDyn(this.vm)
    this.el.addEventListener('click', (e) => this.handleClick(e))
    // <details> 'toggle' kabarcıklanmaz → capture ile dinle; yeniden çizimde açık/kapalı durum korunur.
    this.el.addEventListener('toggle', (e) => {
      const t = e.target as HTMLElement
      if (t instanceof HTMLDetailsElement && t.classList.contains('ref-cj-change')) this.jobsOpen = t.open
    }, true)
    if (state) {
      this.lastRankIdx = PLAYER_RANKS.indexOf(rankProgress(state.totalEarned).current)
      this.lastDayIdx = gameDay(state.gameTimeMs)
      this.tickId = window.setInterval(() => this.onTick(), 250)
    }
  }

  /** Sayfa kapanırken zamanlayıcıyı bırak (HC-17). */
  destroy(): void {
    if (this.tickId !== null) window.clearInterval(this.tickId)
    this.tickId = null
  }

  /** Shell sözleşmesi: alt-sekmeyi aç ve içeriği başa kaydır ('job' | 'health'; bilinmeyen yok sayılır). */
  openSub(sub: string): void {
    if (sub !== 'job' && sub !== 'health') return
    this.tabs.setActive(sub)
    if (this.state) this.refresh(this.state)
    const toTop = () => { (this.el.closest<HTMLElement>('.ref-body') ?? this.el.parentElement)?.scrollTo({ top: 0 }) }
    toTop()
    requestAnimationFrame(toTop)
  }

  /** Geri sayım metinlerini canlı tut; gün değişince / flash bitince sayfayı tazele. */
  private onTick(): void {
    const s = this.state
    if (!s || !this.el.isConnected) return
    if (this.el.offsetParent === null) return // başka sekme açık
    const day = gameDay(s.gameTimeMs)
    if (day !== this.lastDayIdx) {
      this.lastDayIdx = day
      this.refresh(s)
    }
    if (this.flash && this.flash.until <= Date.now()) {
      this.flash = null
      this.lastJobSig = ''
      this.refresh(s)
    }
    const txt = this.nextDayText()
    this.el.querySelectorAll<HTMLElement>('[data-next-day]').forEach((n) => { n.textContent = '⏱ ' + txt })
    const sec = String(this.secondsToNextDay())
    this.el.querySelectorAll<HTMLElement>('[data-next-hint]').forEach((n) => { n.textContent = fmt('ref_career_all_done_hint_fmt', { sec }) })
    this.el.querySelectorAll<HTMLElement>('[data-next-routine]').forEach((n) => { n.textContent = txt })
    this.syncLiveControls(s)
  }

  /**
   * Para değiştikçe tedavi/terapi düğmelerini YERİNDE günceller (DOM'u yeniden kurmadan): düğme durumu ve
   * "₺X eksik" ipucu her zaman motorun anlık değeriyle eşleşir (HC-03). Yeniden çizim olmadığı için dokunuş kaybolmaz.
   */
  private syncLiveControls(s: GameState): void {
    if (this.tabs.active !== 'health') return
    this.el.querySelectorAll<HTMLButtonElement>('[data-disease]').forEach((btn) => {
      const id = btn.dataset.disease as DiseaseId
      let cost: number
      try { cost = diseaseDef(id).treatCost } catch { return }
      const ok = s.money >= cost
      btn.disabled = !ok
      const wrap = btn.parentElement
      let hint = wrap?.querySelector<HTMLElement>('.ref-treat-hint') ?? null
      if (ok) { hint?.remove(); return }
      if (!hint && wrap) { hint = document.createElement('span'); hint.className = 'ref-treat-hint'; wrap.appendChild(hint) }
      if (hint) hint.textContent = fmt('ref_career_need_more_fmt', { amount: fmtMoney(Math.ceil(cost - s.money)) })
    })
    this.el.querySelectorAll<HTMLButtonElement>('[data-wellbeing]').forEach((btn) => {
      const id = btn.dataset.wellbeing as WellbeingActivityId
      const ws = s.wellbeingStatus(id)
      btn.disabled = !ws.canBuy
      const label = ws.reason === 'active' ? i18n.t('ref_career_well_active_btn') : fmtMoney(ws.cost)
      if (btn.textContent?.trim() !== label) btn.textContent = label
      const main = btn.closest('.ref-wellbeing-row')?.querySelector<HTMLElement>('.ref-wellbeing-row__main')
      if (!main) return
      let hint = main.querySelector<HTMLElement>('[data-well-hint]')
      const text = ws.reason === 'cost'
        ? fmt('ref_career_need_more_fmt', { amount: fmtMoney(Math.ceil(ws.cost - s.money)) })
        : ws.reason === 'no_stress' ? i18n.t('ref_career_well_stress_zero') : ''
      if (!text) { hint?.remove(); return }
      if (!hint) { hint = document.createElement('div'); hint.className = 'ref-treat-hint'; hint.dataset.wellHint = '1'; main.appendChild(hint) }
      hint.textContent = text
    })
  }

  /** Onboarding'de seçilen meslek/eğitim/yaşam tarzı/background çipleri. */
  private profileHtml(): string {
    const p = this.state?.characterProfile
    if (!p) return ''
    const job = JOB_DEFS[p.jobId]
    const edu = EDUCATION_DEFS[p.educationLevel]
    const life = LIFESTYLE_DEFS[p.lifestyleType]
    const bg = backgroundDef(p.backgroundId)
    const bgChip = bg
      ? `<span class="ref-member-chip">${bg.emoji} ${careerBgName(bg)} · ${careerBgBonus(bg)}</span>`
      : ''
    return `
      <div class="ref-career-profile__title">${i18n.t('ref_career_profile_section_title')}</div>
      <div class="ref-career-profile__chips">
        <span class="ref-member-chip">${job.emoji} ${profileJobLabel(p.jobId)}${job.incomeDailyBonus > 0 ? ` · +${this.perDay(job.incomeDailyBonus)}` : ''}</span>
        <span class="ref-member-chip">${edu.emoji} ${educationLabel(p.educationLevel)}</span>
        <span class="ref-member-chip">${life.emoji} ${lifestyleLabel(p.lifestyleType)} ${i18n.t('ref_career_lifestyle_suffix')}</span>
        ${bgChip}
      </div>`
  }

  private jobCardHtml(c: RefCareerVM): string {
    const career = this.state?.career
    const isEntrepreneur = !!career?.isEntrepreneur
    const hasJob = !!career?.jobId && !isEntrepreneur && !!careerJobDef(career.jobId)
    const isUnemployed = !!this.state && !hasJob && !isEntrepreneur

    // Girişimci modu: maaş/rütbe/XP yerine firma odaklı panel.
    if (isEntrepreneur) {
      const banner = `
      <div class="ref-job-card__banner ref-job-card__banner--entre">
        <div class="ref-job-card__banner-left">
          <div class="ref-job-card__title">🚀 ${i18n.t('ref_career_entrepreneur_title')}</div>
          <div class="ref-job-card__company">${i18n.t('ref_career_entrepreneur_income')}</div>
        </div>
        <div class="ref-job-card__lvl-pill ref-job-card__lvl-pill--entre">${i18n.t('ref_career_entrepreneur_title')}</div>
      </div>`
      return banner + this.buildEntrepreneurPanel()
    }

    if (!this.state) {
      return `
      <div class="ref-job-card__banner ref-job-card__banner--job">
        <div class="ref-job-card__banner-left">
          <div class="ref-job-card__title">${c.jobTitle}</div>
          <div class="ref-job-card__company">${i18n.t('ref_career_level_label')} ${c.level} · ${fmt('ref_career_seniority_fmt', { years: String(c.seniorityYears) })}</div>
        </div>
        <div class="ref-job-card__lvl-pill ref-job-card__lvl-pill--job">LVL ${c.level}</div>
      </div>`
    }

    if (isUnemployed) return this.buildPickerHtml()
    return this.buildWorkingHtml(c)
  }

  /** Engine'in careerStressPenalty'sinden türetilen: şimdiki ceza + bir sonraki eşik. */
  private penaltyInfo(stress: number): { now: number; next: { at: number; pct: number } | null } {
    const now = careerStressPenalty(stress)
    for (let v = Math.floor(stress) + 1; v <= 100; v++) {
      const p = careerStressPenalty(v)
      if (p > now) return { now, next: { at: v, pct: Math.round(p * 100) } }
    }
    return { now, next: null }
  }

  private penaltyText(stress: number): string {
    const info = this.penaltyInfo(stress)
    const now = info.now > 0
      ? fmt('ref_career_penalty_now_fmt', { pct: String(Math.round(info.now * 100)) })
      : i18n.t('ref_career_penalty_none')
    const next = info.next
      ? ` · ${fmt('ref_career_penalty_next_fmt', { at: String(info.next.at), pct: String(info.next.pct) })}`
      : info.now > 0 ? ` · ${i18n.t('ref_career_penalty_max')}` : ''
    return now + next
  }

  private stressStripHtml(stress: number): string {
    const st = Math.round(stress)
    const cls = st >= 70 ? 'low' : st >= 45 ? 'medium' : 'high'
    const warn = careerStressPenalty(stress) > 0
    return `
      <div class="ref-cj-stress${warn ? ' is-warn' : ''}">
        <div class="ref-cj-stress__row">
          <span class="ref-cj-stress__lbl">😤 ${i18n.t('ref_career_stress_label')} <b>${st}%</b></span>
          <span class="ref-cj-stress__pen">${this.penaltyText(stress)}</span>
        </div>
        <div class="ref-perf-track sm"><div class="ref-perf-fill ${cls}" style="width:${st}%"></div></div>
      </div>`
  }

  private secondsToNextDay(): number {
    const s = this.state
    if (!s) return REAL_SECONDS_PER_GAME_DAY
    const rem = MS_PER_GAME_DAY - (s.gameTimeMs % MS_PER_GAME_DAY)
    return Math.max(1, Math.min(REAL_SECONDS_PER_GAME_DAY, Math.ceil(rem / 1000)))
  }

  private nextDayText(): string {
    return fmt('ref_career_next_day_fmt', { sec: String(this.secondsToNextDay()) })
  }

  private remainingActionIds(): CareerActionId[] {
    return this.state ? remainingCareerActions(this.state) : []
  }

  /** "/ gün" birimi, para ile bitişik ("₺180/gün"). */
  private dayUnit(): string {
    return i18n.t('ref_career_wage_per_day_unit').replace(/^\/\s+/, '/')
  }

  private perDay(n: number): string {
    return `${fmtMoney(n)}${this.dayUnit()}`
  }

  /**
   * Günlük gelirin dökümü: maaş + meslek bonusu + firmalar − giderler = başlıktaki toplam.
   * Başlık ve bu satır AYNI kaynaktan okur (dailySettlementBreakdown), böylece oyuncu toplayabilir (HC-04).
   */
  private incomeSumHtml(s: GameState): string {
    const b = s.dailySettlementBreakdown()
    const parts: string[] = []
    if (b.careerWage > 0) parts.push(fmt('ref_career_income_wage_part_fmt', { n: fmtMoney(Math.round(b.careerWage)) }))
    const profile = s.characterIncomeDailyBonus
    if (profile > 0) {
      const p = s.characterProfile
      parts.push(fmt('ref_career_income_profile_part_fmt', { job: p ? profileJobLabel(p.jobId) : '', n: fmtMoney(profile) }))
    }
    const firms = Math.round(b.businessIncome - profile)
    if (firms > 0) parts.push(fmt('ref_career_income_firms_part_fmt', { n: fmtMoney(firms) }))
    const costs = Math.round(b.businessIncome + b.careerWage - b.total)
    if (costs > 0) parts.push(fmt('ref_career_income_cost_part_fmt', { n: fmtMoney(costs) }))
    if (parts.length === 0) return ''
    return `<div class="ref-cj-income">${fmt('ref_career_income_sum_fmt', { total: fmtMoney(Math.round(b.total)), parts: parts.join(' + ') })}</div>`
  }

  /** Bugün bu oturumda yapılan aksiyonların toplam sonucu (satır sonuçlarının toplamı). */
  private todayTotalHtml(): string {
    const rows = Object.values(this.results).filter((r): r is { money: number; bonus: number; xp: number; stress: number } => !!r)
    if (rows.length === 0) return ''
    const money = rows.reduce((a, r) => a + r.money, 0)
    const xp = rows.reduce((a, r) => a + r.xp, 0)
    const stress = rows.reduce((a, r) => a + r.stress, 0)
    const sc = stress > 0 ? `😤 +${stress}` : stress < 0 ? `😌 −${Math.abs(stress)}` : '😤 0'
    return `<div class="ref-cj-today" role="status">${fmt('ref_career_today_total_fmt', { money: `+${fmtMoney(money)}`, xp: String(xp), stress: sc })}</div>`
  }

  private buildWorkingHtml(c: RefCareerVM): string {
    const s = this.state!
    const career = s.career
    const job = careerJobDef(career.jobId)!
    const wage = dailyCareerWage(career)
    const maxLevel = career.level >= 10
    const xpPct = maxLevel ? 100 : Math.min(100, Math.round((career.xp / Math.max(1, career.xpToNext)) * 100))
    let xpHint: string
    if (maxLevel) {
      xpHint = i18n.t('ref_career_xp_max')
    } else {
      const nextMult = careerWageMultiplier(career.level + 1)
      const nextWage = Math.floor(job.baseDailyWage * nextMult)
      xpHint = fmt('ref_career_xp_next_fmt', {
        level: String(career.level + 1),
        mult: nextMult.toFixed(2),
        gain: this.perDay(Math.max(0, nextWage - wage)),
      })
    }

    const flash = this.flash && this.flash.until > Date.now()
      ? `<div class="ref-cj-flash" role="status">${this.flash.html}</div>` : ''

    const summary = `
      ${flash}
      <div class="ref-cj-sum">
        <div class="ref-cj-sum__row">
          <span class="ref-cj-sum__name">${artImg({ group: 'kariyer', id: job.id, kind: 'icon', size: 32, fallbackHtml: `${job.emoji} `, cls: 'ref-art-ico ref-art-ico--inline' })}${careerJobName(job)}</span>
          <span class="ref-cj-sum__lvl">${fmt('ref_career_job_level_fmt', { level: String(career.level) })}</span>
          <span class="ref-cj-sum__wage">${this.perDay(wage)}</span>
        </div>
        <div class="ref-perf-track sm"><div class="ref-perf-fill high" style="width:${xpPct}%"></div></div>
        <div class="ref-cj-sum__xp">
          <span>${maxLevel ? 'MAX' : `${career.xp}/${career.xpToNext} XP`}</span>
          <span>${xpHint}</span>
        </div>
        ${this.incomeSumHtml(s)}
      </div>
      ${this.stressStripHtml(career.stress)}`

    const done = BINDABLE_CAREER_ACTION_IDS.filter((id) => career.actionsUsedToday.includes(id)).length
    const total = BINDABLE_CAREER_ACTION_IDS.length
    const remaining = this.remainingActionIds()
    const lock = s.firmsPurchaseLockStatus()
    const firmsChip = lock.locked
      ? `<span class="ref-cj-chip">🏢 ${fmt('v4_career_goal_rule_fmt', { actions: String(Math.min(lock.actions, lock.actionsNeeded)), needed: String(lock.actionsNeeded) })}</span>`
      : `<span class="ref-cj-chip is-ok">🏢 ✓</span>`

    const rows = BINDABLE_CAREER_ACTION_IDS.map((id) => this.actionRowHtml(id)).join('')

    let footer: string
    if (remaining.length > 0) {
      footer = this.doAllHtml(remaining)
    } else {
      footer = `
        <div class="ref-cj-alldone">
          <div class="ref-cj-alldone__title">✅ ${i18n.t('ref_career_all_done_title')}</div>
          <div class="ref-cj-alldone__hint">⏳ <span data-next-hint>${fmt('ref_career_all_done_hint_fmt', { sec: String(this.secondsToNextDay()) })}</span></div>
        </div>`
    }

    const daily = `
      <div class="ref-cj-daily" data-att="career_action">
        <div class="ref-cj-daily__head">
          <span class="ref-cj-daily__title">${i18n.t('ref_career_daily_actions_section')} <b>${done}/${total}</b></span>
          ${firmsChip}
          <span class="ref-cj-timer" data-next-day>⏱ ${this.nextDayText()}</span>
        </div>
        <div class="ref-perf-track sm ref-career-daily-track"><div class="ref-perf-fill ${done >= total ? 'medium' : 'high'}" style="width:${Math.round((done / total) * 100)}%"></div></div>
        <div class="ref-career-action-grid">${rows}</div>
        ${this.todayTotalHtml()}
        ${footer}
      </div>`

    return summary + daily + this.buildFirstFirmGoalHtml(s, c) + this.buildChangeJobHtml()
  }

  private actionRowHtml(actId: CareerActionId): string {
    const s = this.state!
    const career = s.career
    const meta = buildCareerActionMeta()[actId]!
    const used = career.actionsUsedToday.includes(actId)
    const preview = { ...careerActionPreview(career, actId, s.incomePerDay()), pay: careerPayWithBg(s, actId) }
    const stressChip = (n: number) => n > 0 ? `😤 +${n}` : n < 0 ? `😌 −${Math.abs(n)}` : ''
    let sub: string
    if (used) {
      const r = this.results[actId]
      const bits: string[] = []
      if (r) {
        if (r.money > 0) bits.push(`+${fmtMoney(r.money)}`)
        if (r.bonus > 0) bits.push(`🎁 ${i18n.t('ref_career_bonus_suffix')} +${fmtMoney(r.bonus)}`)
        bits.push(`+${r.xp} XP`)
        const sc = stressChip(r.stress)
        if (sc) bits.push(sc)
      }
      // UI-FIX 6: devre dışı düğmenin nedeni her zaman yazılır (yeniden yüklemede sonuç kalmamış olabilir).
      sub = `<div class="ref-career-action-btn__done">✓ ${[i18n.t('v4_career_done_reason'), ...bits].join(' · ')}</div>`
    } else {
      const bits: string[] = []
      if (preview.pay > 0) bits.push(`≈ ${fmtMoney(preview.pay)} + ${i18n.t('ref_career_bonus_suffix')}`)
      bits.push(`+${preview.xp} XP`)
      const sc = stressChip(preview.stress)
      if (sc) bits.push(sc)
      const after = Math.max(0, Math.min(100, career.stress + preview.stress))
      const crossing = careerStressPenalty(after) > careerStressPenalty(career.stress)
      const warn = crossing
        ? ` <span class="ref-cj-warn">⚠ ${fmt('ref_career_penalty_now_fmt', { pct: String(Math.round(careerStressPenalty(after) * 100)) })}</span>`
        : ''
      sub = `<div class="${preview.pay > 0 ? 'ref-career-action-btn__earn' : 'ref-career-action-btn__xp'}">${bits.join(' · ')}${warn}</div>`
    }
    return `
        <button class="ref-career-action-btn${used ? ' used' : ''}${this.justDone === actId ? ' just-done' : ''}" type="button"
                data-career-action="${actId}" title="${meta.desc}" ${used ? 'disabled' : ''}>
          <span class="ref-career-action-btn__ico">${artImg({ group: 'kariyer-eylemleri', id: actId, kind: 'icon', size: 32, fallback: meta.emoji, cls: 'ref-art-ico' })}</span>
          <span class="ref-career-action-btn__main">
            <span class="ref-career-action-btn__label">${meta.label}</span>
            ${sub}
          </span>
          <span class="ref-career-action-btn__go" aria-hidden="true">${used ? '✓' : '›'}</span>
        </button>`
  }

  /** Kalan aksiyonlar için toplu önizleme: koçla AYNI hesap (NextBestAction.careerChorePreview). */
  private doAllPreview(): { pay: number; xp: number; stressFrom: number; stressTo: number; stressAdd: number } {
    const s = this.state!
    const pv = careerChorePreview(s)
    // Para: her kalan aksiyonun Satışçı bonuslu önizlemesi toplanır (koçun ortak önizlemesi bonusu içermez).
    const pay = remainingCareerActions(s).reduce((sum, id) => sum + careerPayWithBg(s, id), 0)
    return { pay, xp: pv.xp, stressFrom: pv.stressFrom, stressTo: pv.stressTo, stressAdd: Math.round(pv.stressTo - pv.stressFrom) }
  }

  private doAllHtml(ids: CareerActionId[]): string {
    const pv = this.doAllPreview()
    const bits: string[] = []
    if (pv.pay > 0) bits.push(`≈ ${fmtMoney(pv.pay)} + ${i18n.t('ref_career_bonus_suffix')}`)
    bits.push(`+${pv.xp} XP`)
    if (pv.stressAdd !== 0) bits.push(pv.stressAdd > 0 ? `😤 +${pv.stressAdd}` : `😌 −${Math.abs(pv.stressAdd)}`)
    const penTo = careerStressPenalty(pv.stressTo)
    const crossing = penTo > careerStressPenalty(pv.stressFrom)
    const line2 = fmt('ref_career_stress_to_fmt', { from: String(Math.round(pv.stressFrom)), to: String(Math.round(pv.stressTo)) })
      + (penTo > 0 ? ` · ${fmt('ref_career_penalty_now_fmt', { pct: String(Math.round(penTo * 100)) })}` : '')
    return `
        <button class="ref-cj-doall" type="button" data-career-doall>
          <span class="ref-cj-doall__main">⚡ ${fmt('ref_career_do_all_fmt', { n: String(ids.length) })}</span>
          <span class="ref-cj-doall__sub">${bits.join(' · ')}</span>
          <span class="ref-cj-doall__sub${crossing ? ' is-warn' : ''}">${crossing ? '⚠ ' : ''}${line2}</span>
        </button>`
  }

  /** Firma kilidi + rütbe ilerlemesi (tek kart). */
  private buildFirstFirmGoalHtml(s: GameState, c: RefCareerVM): string {
    const status = s.firmsPurchaseLockStatus()
    const rp = rankProgress(s.totalEarned)
    const rankLine = rp.next
      ? `<div class="ref-cj-goal__rank">🏆 ${i18n.t('ref_career_next_rank_label')}: <b>${c.nextRank}</b> · <span data-rank-money>${fmtMoney(Math.round(s.totalEarned))}</span> / ${fmtMoney(rp.next.minEarned)}</div>`
      : `<div class="ref-cj-goal__rank">🏆 ${i18n.t('ref_career_at_peak')}</div>`
    if (!status.locked) {
      return `
        <div class="ref-cj-goal is-open">
          <div class="ref-firm-goal__unlocked-text">✅ ${i18n.t(s.anyProducerOwned() ? 'v4_career_firms_open' : 'ref_career_first_firm_unlocked')}</div>
          <button class="ref-entre-cta" type="button" data-career-goto-firms>${i18n.t('ref_career_entrepreneur_cta')}</button>
          ${this.entrepreneurBlockHtml(s)}
          ${rankLine}
        </div>`
    }
    const actionsPct = Math.min(100, Math.round((status.actions / status.actionsNeeded) * 100))
    const incomePct = Math.min(100, Math.round((status.income / status.incomeNeeded) * 100))
    return `
      <div class="ref-cj-goal">
        <div class="ref-career-section-title ref-cj-goal__title">🏢 ${i18n.t('ref_career_first_firm_title')}</div>
        <div class="ref-firm-goal__row">
          <span class="ref-firm-goal__lbl">${i18n.t('ref_career_first_firm_actions_label')}</span>
          <span class="ref-firm-goal__val">${Math.min(status.actions, status.actionsNeeded)} / ${status.actionsNeeded}</span>
        </div>
        <div class="ref-perf-track sm"><div class="ref-perf-fill high" style="width:${actionsPct}%"></div></div>
        <div class="ref-firm-goal__row">
          <span class="ref-firm-goal__lbl">${i18n.t('ref_career_first_firm_income_label')}</span>
          <span class="ref-firm-goal__val">${fmtMoneyTrim(status.income)} / ${fmtMoneyTrim(status.incomeNeeded)}</span>
        </div>
        <div class="ref-perf-track sm"><div class="ref-perf-fill medium" style="width:${incomePct}%"></div></div>
        ${rankLine}
      </div>`
  }

  /** Maaş biterse günlük gelir: şimdi → sonra (yalnız kariyer maaşı gider; firmalar ve profil bonusu kalır). */
  private wageLossLine(s: GameState): { html: string; worse: boolean } | null {
    const b = s.dailySettlementBreakdown()
    const wage = Math.round(b.careerWage)
    if (wage <= 0) return null
    const now = Math.round(b.total)
    return {
      html: fmt('hfix_wage_loss_fmt', { now: fmtMoney(now), after: fmtMoney(now - wage), wage: fmtMoney(wage) }),
      worse: wage > 0,
    }
  }

  /** Satır içi onay kartı: sonuç açıkça yazılır, iki ayrı düğme (onay bir kenarda, vazgeç diğerinde). */
  private confirmHtml(kind: 'leave' | 'entre'): string {
    const loss = this.state ? this.wageLossLine(this.state) : null
    const text = i18n.t(kind === 'leave' ? 'ref_career_leave_confirm_text' : 'ref_career_entre_confirm_text') + (loss ? ` <b>${loss.html}</b>` : '')
    const yes = i18n.t(kind === 'leave' ? 'ref_career_confirm_yes_leave' : 'ref_career_entre_confirm_yes')
    return `
      <div class="ref-cj-confirm" role="alertdialog">
        <div class="ref-cj-confirm__text">${text}</div>
        <div class="ref-cj-confirm__btns">
          <button class="ref-cj-confirm__cancel" type="button" data-career-confirm-cancel>${i18n.t('ref_career_confirm_cancel')}</button>
          <button class="ref-cj-confirm__yes" type="button" data-career-confirm-yes="${kind}">${yes}</button>
        </div>
      </div>`
  }

  /** Daha düşük maaşlı işe geçiş onayı: iki işin günlük maaşını yan yana yazar (HC-13). */
  private downgradeConfirmHtml(): string {
    const s = this.state
    const cur = s?.career.jobId ? careerJobDef(s.career.jobId) : null
    const next = this.pendingJob ? careerJobDef(this.pendingJob) : null
    if (!s || !cur || !next) return ''
    const lvl = s.career.level
    const curWage = Math.floor(cur.baseDailyWage * careerWageMultiplier(lvl))
    const nextWage = Math.floor(next.baseDailyWage * careerWageMultiplier(lvl))
    const text = fmt('ref_career_downgrade_text_fmt', {
      to: careerJobName(next), toWage: this.perDay(nextWage),
      from: careerJobName(cur), fromWage: this.perDay(curWage),
    })
    return `
      <div class="ref-cj-confirm ref-cj-confirm--warn" role="alertdialog">
        <div class="ref-cj-confirm__text">${escapeHtml(text)}</div>
        <div class="ref-cj-confirm__btns">
          <button class="ref-cj-confirm__cancel" type="button" data-career-confirm-cancel>${i18n.t('ref_career_confirm_cancel')}</button>
          <button class="ref-cj-confirm__yes" type="button" data-career-confirm-yes="downgrade">${i18n.t('ref_career_downgrade_yes')}</button>
        </div>
      </div>`
  }

  /** Patron moduna geç: yalnız gerçekten çalışabiliyorsa düğme; değilse eksik tutar. */
  private entrepreneurBlockHtml(s: GameState): string {
    if (this.confirm === 'entre') return this.confirmHtml('entre')
    const missing = Math.ceil(FIRST_GOAL_TARGET - s.empireNetWorth())
    if (missing > 0) {
      return `<div class="ref-entre-note" data-career-entre-missing>${fmt('ref_career_entre_missing_fmt', { amount: fmtMoney(missing) })}</div>`
    }
    const loss = this.wageLossLine(s)
    const warn = loss ? `<div class="ref-entre-note${loss.worse ? ' is-warn' : ''}" data-career-entre-compare>${loss.worse ? '⚠ ' : ''}${loss.html}</div>` : ''
    return `${warn}<button class="ref-entre-cta ref-cj-cta2" type="button" data-career-become-entrepreneur>${i18n.t('ref_career_entre_btn')}</button>`
  }

  /** Önerilen başlangıç işi: açık işler içinde stres başına en yüksek günlük maaş. */
  private recommendedJobId(): CareerJobId | null {
    const s = this.state
    if (!s) return null
    let best: CareerJobId | null = null
    let bestScore = -1
    for (const job of CAREER_JOBS) {
      if (!s.careerJobEligibility(job.id).eligible) continue
      const score = job.baseDailyWage / (job.stressDelta + 1)
      if (score > bestScore) { bestScore = score; best = job.id }
    }
    return best
  }

  /**
   * İşsiz yönlendirme cümlesi — GERÇEK duruma göre: firma kilidi hâlâ kapalıysa "iş seç → hamle → ilk firma";
   * kilit açıksa (veya zaten firması varsa) "firmalar açık; iş seçersen maaşın gelirine eklenir".
   */
  private unemployedGuidance(): string {
    const s = this.state
    const lock = s?.firmsPurchaseLockStatus()
    if (!s || !lock || lock.locked) return i18n.t('ref_career_unemployed_guidance')
    return i18n.t(s.anyProducerOwned() ? 'hfix_career_guidance_owner' : 'hfix_career_guidance_open')
  }

  /** İşsiz oyuncu: kısa yönlendirme + karşılaştırılabilir iş satırları. */
  private buildPickerHtml(): string {
    const rec = this.recommendedJobId()
    const ordered = [...CAREER_JOBS].sort((a, b) => (a.id === rec ? -1 : b.id === rec ? 1 : 0))
    return `
      <div class="ref-career-guidance">🧭 ${this.unemployedGuidance()}</div>
      <div class="ref-career-section-title ref-cj-pick-title">${i18n.t('ref_career_pick_job_section')}</div>
      <div class="ref-cj-jobs" data-att="career_job">${ordered.map((j) => this.careerJobCardHtml(j.id, rec)).join('')}</div>`
  }

  /** Çalışan oyuncu: iş değiştirme listesi katlanır; ayrılma butonu içinde. */
  private buildChangeJobHtml(): string {
    const rec = this.recommendedJobId()
    return `
      <details class="ref-cj-change"${this.jobsOpen ? ' open' : ''}>
        <summary>${i18n.t('ref_career_job_change_title')}</summary>
        <div class="ref-cj-jobs" data-att="career_job">${CAREER_JOBS.map((j) => this.careerJobCardHtml(j.id, rec)).join('')}</div>
        ${this.confirm === 'leave'
          ? this.confirmHtml('leave')
          : this.confirm === 'downgrade' ? this.downgradeConfirmHtml()
          : `<button class="ref-career-leave-btn" type="button" data-career-leave>${i18n.t('ref_career_leave_job_button')}</button>`}
      </details>`
  }

  /**
   * Girişimci paneli: firma sayısı, günlük gelir, net değer/nakit, en iyi firma
   * ve Firmalar sekmesine geçiş. (Salt-okunur GameState getter'ları kullanır.)
   */
  private buildEntrepreneurPanel(): string {
    const s = this.state
    if (!s) return ''
    const firmCount = s.ownedBusinessTiers()
    // Başlıktaki "günlük net gelir" ile aynı kaynak (giderler ve yönetici maaşları dahil).
    const dailyIncome = Math.round(s.dailySettlementBreakdown().total)
    const netWorth = Math.round(s.empireNetWorth())
    const cash = Math.round(s.money)

    let best: { name: string; emoji: string; income: number } | null = null
    for (const p of PRODUCERS) {
      if ((s.producers[p.id] ?? 0) <= 0) continue
      const inc = s.producerIncome(p)
      if (!best || inc > best.income) best = { name: producerName(p), emoji: p.emoji, income: inc }
    }

    const bestRow = best
      ? `<div class="ref-entre-best">
           <span class="ref-entre-best__ico">${best.emoji}</span>
           <div class="ref-entre-best__main">
             <div class="ref-entre-best__lbl">${i18n.t('ref_career_best_earner_label')}</div>
             <div class="ref-entre-best__name">${best.name}</div>
           </div>
           <div class="ref-entre-best__income">${fmtMoney(Math.round(best.income))}${i18n.t('ref_career_best_earner_per_day')}</div>
         </div>`
      : `<div class="ref-career-entrepreneur-badge">${i18n.t('ref_career_no_firms_hint')}</div>`

    // TUR15-C5: meslek→firma bonusu bu kimlikten türeyecek; bonus hesabı domain
    // tarafında (GameState/producerIncomeFactors) kalacak, UI yalnız gösterecek.
    const formerJobDef = s.career.jobId ? careerJobDef(s.career.jobId) : null
    const formerJobLine = formerJobDef
      ? `<div class="ref-entre-note">${fmt('ref_career_former_job_fmt', { job: `${formerJobDef.emoji} ${careerJobName(formerJobDef)}`, level: String(s.career.level) })}</div>`
      : ''

    return `
      <div class="ref-career-entre-explainer">${i18n.t('ref_career_entre_explainer')}</div>
      ${formerJobLine}
      <div class="ref-career-section-title">${i18n.t('ref_career_entrepreneur_panel_title')}</div>
      <div class="ref-entre-grid">
        <div class="ref-entre-stat"><span class="ref-entre-stat__lbl">🏢 ${i18n.t('ref_career_firms_count_label')}</span><span class="ref-entre-stat__val">${firmCount}</span></div>
        <div class="ref-entre-stat"><span class="ref-entre-stat__lbl">💰 ${i18n.t('ref_career_daily_income_label')}</span><span class="ref-entre-stat__val income">${fmtMoney(dailyIncome)}</span></div>
        <div class="ref-entre-stat"><span class="ref-entre-stat__lbl">💎 ${i18n.t('ref_career_net_worth_label')}</span><span class="ref-entre-stat__val">${fmtMoney(netWorth)}</span></div>
        <div class="ref-entre-stat"><span class="ref-entre-stat__lbl">💵 ${i18n.t('ref_career_cash_label')}</span><span class="ref-entre-stat__val">${fmtMoney(cash)}</span></div>
      </div>
      ${bestRow}
      <div class="ref-entre-note">${i18n.t('ref_career_entrepreneur_info')}</div>
      <button class="ref-entre-cta" type="button" data-career-goto-firms>${i18n.t('ref_career_entrepreneur_cta')}</button>
      <button class="ref-entre-cta ref-cj-cta2" type="button" data-career-return-job>${i18n.t('ref_career_return_job_btn')}</button>
      <div class="ref-career-tips">
        <div class="ref-career-tip ref-career-tip--good">${i18n.t('ref_career_manage_firms_tip')}</div>
      </div>
    `
  }

  private careerJobCardHtml(jobId: CareerJobId, recommended: CareerJobId | null): string {
    const s = this.state
    const job = careerJobDef(jobId)
    if (!s || !job) return ''
    const eligibility = s.careerJobEligibility(jobId)
    const active = s.career.jobId === jobId
    const locked = !eligibility.eligible
    const isRec = !active && !locked && recommended === jobId && !s.career.jobId
    const actionLabel = active
      ? i18n.t('ref_career_current_job_badge')
      : s.career.jobId
        ? i18n.t('ref_career_job_change_button')
        : i18n.t('ref_career_job_apply_button')
    const missing = eligibility.missingRequirements
      .map((req) => `<span>🔒 ${this.missingRequirementText(req)}</span>`)
      .join('')
    const pathKey = job.careerPath ? CAREER_PATH_LABEL_KEY[job.careerPath] : undefined
    const pathChip = pathKey ? `<span class="ref-career-job-card__path">→ ${i18n.t(pathKey as Parameters<typeof i18n.t>[0])}</span>` : ''
    return `
      <button class="ref-career-job-card${active ? ' is-active' : ''}${locked ? ' is-locked' : ''}${isRec ? ' is-rec' : ''}" type="button"
              data-career-job="${job.id}" title="${careerJobDesc(job)}" ${active || locked ? 'disabled' : ''}>
        <span class="ref-career-job-card__ico">${artImg({ group: 'kariyer', id: job.id, kind: 'icon', size: 40, fallback: job.emoji, cls: 'ref-art-ico' })}</span>
        <span class="ref-career-job-card__body">
          <span class="ref-career-job-card__name">${careerJobName(job)}${isRec ? ` <em class="ref-cj-rec">⭐ ${i18n.t('ref_career_recommended')}</em>` : ''}</span>
          <span class="ref-career-job-card__facts">
            <span>${fmtMoney(job.baseDailyWage)}${this.dayUnit()}</span>
            <span>😤 +${+(job.stressDelta * JOB_DAILY_STRESS_SCALE).toFixed(2)} ${i18n.t('ref_career_stress_unit')}${this.dayUnit()}</span>
            ${pathChip}
          </span>
          ${locked ? `<span class="ref-career-job-card__missing">${missing}</span>` : ''}
        </span>
        <span class="ref-career-job-card__button">${locked ? '🔒' : actionLabel}</span>
      </button>`
  }

  private missingRequirementText(req: MissingCareerRequirement): string {
    if (req.kind === 'career_level') {
      return `${fmt('ref_career_required_level_fmt', { level: String(req.required) })} · ${fmt('ref_career_current_level_fmt', { level: String(req.actual ?? 0) })}`
    }
    if (req.kind === 'career_total_wage' && typeof req.required === 'number') {
      return fmt('ref_career_req_wage_fmt', { need: fmtMoney(req.required), have: fmtMoney(Number(req.actual) || 0) })
    }
    if (req.kind === 'total_earned' && typeof req.required === 'number') {
      return fmt('ref_career_req_earned_fmt', { need: fmtMoney(req.required), have: fmtMoney(Number(req.actual) || 0) })
    }
    if (req.kind === 'background' && Array.isArray(req.required)) {
      const names = req.required.map((id) => { const bg = backgroundDef(id); return bg ? careerBgName(bg) : id }).join(', ')
      return fmt('ref_career_req_background_fmt', { names })
    }
    return i18n.t('ref_career_requirements_not_met')
  }

  private careerJobResultToast(result: CareerJobChangeResult): void {
    if (!result.ok) {
      const message = result.code === 'same_job'
        ? i18n.t('ref_career_toast_same_job')
        : result.code === 'requirements_not_met'
          ? i18n.t('ref_career_requirements_not_met')
          : i18n.t('ref_career_toast_job_failed')
      refToast(message, 'err')
      return
    }
    if (!result.currentJobId) {
      refToast(i18n.t('ref_career_toast_job_left'), 'ok')
      return
    }
    const current = careerJobDef(result.currentJobId)
    const previous = result.previousJobId ? careerJobDef(result.previousJobId) : null
    const currentName = current ? careerJobName(current) : result.currentJobId
    const previousName = previous ? careerJobName(previous) : ''
    const message = result.previousJobId
      ? fmt('ref_career_toast_job_changed_fmt', { previous: previousName, current: currentName })
      : fmt('ref_career_toast_job_started_fmt', { job: currentName })
    refToast(message, 'ok')
  }

  private renderDyn(c: RefCareerVM): void {
    const secHealth = this.tabs.section('health')
    secHealth.innerHTML = ''
    secHealth.appendChild(this.buildHealthSection(c))
    if (FAME_UI_ENABLED) {
      const secFame = this.tabs.section('fame')
      secFame.innerHTML = ''
      secFame.appendChild(this.buildFameSection(c))
      secFame.appendChild(this.buildKarmaRow(c))
    } else {
      // Şöhret gizli — karma satırı kaybolmasın diye Sağlık sekmesine eklenir.
      secHealth.appendChild(this.buildKarmaRow(c))
    }
  }

  private buildHealthSection(c: RefCareerVM): HTMLElement {
    const wrap = document.createElement('div')
    // Eşikler etiket/emoji ile AYNI olmalı (80/50/20). Eskiden bar 70/40
    // kullanıyordu: sağlık 75'te yazı "Orta" derken bar yeşil, 45'te yazı
    // "Kötü" derken bar sarı çıkıyor, kart kendi kendisiyle çelişiyordu.
    const hClass = c.health >= 80 ? 'high' : c.health >= 50 ? 'medium' : 'low'
    const hEmoji = c.health >= 80 ? '💚' : c.health >= 50 ? '💛' : c.health >= 20 ? '🟠' : '❤️'
    wrap.appendChild(sectionTitle(i18n.t('ref_career_health_section_title'), `${c.health}% · ${c.healthLabel}`))

    const card = document.createElement('div')
    card.className = 'ref-health-card'
    card.innerHTML = `
      <div class="ref-health-stats">
        <div class="ref-health-stat">
          <span class="ref-health-stat__ico">${hEmoji}</span>
          <div>
            <div class="ref-health-stat__lbl">${i18n.t('ref_career_health_score_label')}</div>
            <div class="ref-perf-track sm"><div class="ref-perf-fill ${hClass}" style="width:${c.health}%"></div></div>
          </div>
          <span class="ref-health-val ref-health-val--${hClass}">${c.health}%</span>
        </div>
        <div class="ref-health-stat">
          <span class="ref-health-stat__ico">😤</span>
          <div>
            <div class="ref-health-stat__lbl">${i18n.t('ref_career_stress_label')}</div>
            <div class="ref-perf-track sm"><div class="ref-perf-fill ${c.stress >= 70 ? 'low' : c.stress >= 45 ? 'medium' : 'high'}" style="width:${c.stress}%"></div></div>
          </div>
          <span class="ref-health-val ref-health-val--${c.stress >= 70 ? 'low' : c.stress >= 45 ? 'medium' : 'high'}">${c.stress}%</span>
        </div>
        <div class="ref-health-penalty">⚖️ ${this.penaltyText(this.state?.career.stress ?? c.stress)}</div>
      </div>
      <div class="ref-health-tips">
        ${c.health >= 80 ? `<div class="ref-health-tip good">✅ ${i18n.t('ref_career_health_excellent_tip')}</div>` : ''}
        ${c.health < 50 ? `<div class="ref-health-tip warn">⚠️ ${i18n.t('ref_career_health_low_tip')}</div>` : ''}
        ${c.stress >= 70 ? `<div class="ref-health-tip warn">⚠️ ${i18n.t('ref_career_stress_high_tip')}</div>` : ''}
      </div>
    `

    // Hastalıklar ayrı kart: ücretsiz rutinler ve terapi önce gelir, tedavi en sonda.
    const dCard = document.createElement('div')
    dCard.className = 'ref-health-card ref-health-card--disease'
    if (c.diseases.length > 0) {
      const dTitle = document.createElement('div')
      dTitle.className = 'ref-disease-list-title'
      dTitle.textContent = '🏥 ' + i18n.t('ref_career_diseases_section_title')
      dTitle.style.marginTop = '0'
      dCard.appendChild(dTitle)
      const list = document.createElement('div')
      list.className = 'ref-disease-list'
      for (const d of c.diseases) {
        const row = document.createElement('div')
        row.className = 'ref-disease-row'
        row.innerHTML = `
          <span class="ref-disease-emoji">${artImg({ group: 'hastalik', id: d.id, kind: 'icon', size: 40, fallback: d.emoji, cls: 'ref-art-ico' })}</span>
          <div class="ref-disease-info">
            <div class="ref-disease-name">${d.name}</div>
            <div class="ref-disease-dmg">−${d.dailyDamage} ${i18n.t('ref_career_health_per_day_unit')}</div>
          </div>
          <div class="ref-treat-wrap">
            <button class="ref-disease-treat-btn" type="button" data-disease="${d.id}" ${(this.state?.money ?? 0) >= d.treatCost ? '' : 'disabled'}>
              ${i18n.t('ref_career_treat_button')} · ${fmtMoney(d.treatCost)}
            </button>
            ${(this.state?.money ?? 0) >= d.treatCost ? '' : `<span class="ref-treat-hint">${fmt('ref_career_need_more_fmt', { amount: fmtMoney(Math.ceil(d.treatCost - (this.state?.money ?? 0))) })}</span>`}
          </div>
        `
        list.appendChild(row)
      }
      dCard.appendChild(list)
    } else {
      const ok = document.createElement('div')
      ok.className = 'ref-disease-ok'
      ok.style.marginTop = '0'
      ok.textContent = '✅ ' + i18n.t('ref_career_no_diseases')
      dCard.appendChild(ok)
    }
    wrap.appendChild(card)

    // Günlük dinlenme + stres tedavisi (state'e gerçek bağlı)
    const s = this.state
    if (s) {
      const routine = document.createElement('div')
      routine.innerHTML = this.buildRoutineAndWellbeingHtml(s)
      wrap.appendChild(routine)
    }
    wrap.appendChild(dCard)
    return wrap
  }

  /** Günlük rutin (ücretsiz, önce) + stres tedavisi (ücretli). */
  private buildRoutineAndWellbeingHtml(s: GameState): string {
    const status = s.getDailyRoutineActions()
    const hasFamily = !!s.dynasty?.spouseId || (s.dynasty?.children?.length ?? 0) > 0
    const offered = ROUTINE_META.filter((r) => r.id !== 'family' || hasFamily)
    const limitFull = status.remaining <= 0
    const routineBtns = offered.map((r) => {
      const used = status.used.includes(r.id)
      const disabled = used || limitFull
      const reason = used
        ? `${requiredDomainText('career_routine_done')} · <span data-next-routine>${this.nextDayText()}</span>`
        : limitFull
          ? i18n.t('ref_career_toast_daily_limit')
          : (routinePreviewText(s, r.id) ?? requiredDomainText(r.effectKey))
      return `
        <button class="ref-routine-btn" type="button" data-routine="${r.id}" ${disabled ? 'disabled' : ''}>
          <span class="ref-routine-btn__free">${i18n.t('ref_career_routine_free')}</span>
          <span class="ref-routine-btn__ico">${r.emoji}</span>
          <span class="ref-routine-btn__label">${requiredDomainText(r.labelKey)}</span>
          <span class="ref-routine-btn__effect">${reason}</span>
        </button>`
    }).join('')

    const day = gameDay(s.gameTimeMs)
    const wbRows = CAREER_WELLBEING_IDS.map((id) => {
      const act = WELLBEING_ACTIVITIES.find((a) => a.id === id)
      if (!act) return ''
      // Durum, ücret ve etkin gün sayısı MOTORDAN (wellbeingStatus): aktifken/stres 0 iken satın alınamaz.
      const ws = s.wellbeingStatus(id)
      const isActive = ws.reason === 'active'
      const stressNow = Math.round(s.career.stress)
      // Anında etki: motorun wellbeingStatus().relief'i (Yaşam sayfasıyla aynı kural: min(stres, etki)).
      const effective = Math.round(ws.relief)
      const stressAfter = Math.max(0, stressNow - effective)
      // Günlük etki: motorun dailyStressDelta'sından (aktif/pasif farkı) — metinden değil.
      const lsBase = { ...s.lifestyle, therapyActiveUntilDay: 0, vacationActiveUntilDay: 0 }
      const lsAct = id === 'terapi'
        ? { ...lsBase, therapyActiveUntilDay: day + act.durationDays }
        : { ...lsBase, vacationActiveUntilDay: day + act.durationDays }
      const perDayRelief = Math.round((dailyStressDelta(lsBase, 0, 0, day) - dailyStressDelta(lsAct, 0, 0, day)) * 10) / 10
      const daily = perDayRelief > 0 ? ` · ${fmt('ref_career_well_daily_fmt', { n: String(perDayRelief) })}` : ''
      const dur = isActive
        ? fmt('ref_career_well_active_fmt', { days: String(ws.daysLeft) })
        : fmt('ref_career_well_duration_fmt', { days: String(act.durationDays) })
      const hint = ws.reason === 'cost'
        ? `<div class="ref-treat-hint" data-well-hint="1">${fmt('ref_career_need_more_fmt', { amount: fmtMoney(Math.ceil(ws.cost - s.money)) })}</div>`
        : ws.reason === 'no_stress' ? `<div class="ref-treat-hint" data-well-hint="1">${i18n.t('ref_career_well_stress_zero')}</div>` : ''
      return `
        <div class="ref-wellbeing-row">
          <span class="ref-routine-btn__ico">${artImg({ group: 'saglik-aktiviteleri', id: id, kind: 'icon', size: 40, fallback: act.emoji, cls: 'ref-art-ico' })}</span>
          <div class="ref-wellbeing-row__main">
            <div class="ref-wellbeing-row__name">${wellbeingName(act)}</div>
            <div class="ref-wellbeing-row__effect">😌 ${effective > 0 ? fmt('ref_career_delta_stress_fmt', { n: String(effective) }) : i18n.t('ref_career_well_stress_zero')} <span class="ref-wellbeing-row__after">· ${stressNow}% → ${stressAfter}%${daily} · ${dur}</span></div>
            ${hint}
          </div>
          <button class="ref-disease-treat-btn" type="button" data-wellbeing="${id}" ${ws.canBuy ? '' : 'disabled'}>
            ${isActive ? i18n.t('ref_career_well_active_btn') : fmtMoney(ws.cost)}
          </button>
        </div>`
    }).join('')

    return `
      <div class="ref-career-section-title on-sky">${fmt('ref_career_routine_title_fmt', { left: String(status.remaining), max: String(status.max) })}</div>
      <div class="ref-career-routines-hint">${i18n.t('ref_career_routines_hint')}</div>
      <div class="ref-career-pips" aria-hidden="true">${Array.from({ length: status.max }, (_, i) => `<span class="ref-career-pip${i < status.used.length ? ' is-used' : ''}"></span>`).join('')}</div>
      <div class="ref-routine-grid">${routineBtns}</div>
      <div class="ref-career-section-title on-sky">${i18n.t('ref_career_stress_therapy_title')}</div>
      <div class="ref-wellbeing-list">${wbRows}</div>`
  }

  private buildFameSection(c: RefCareerVM): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'ref-fame-section'
    wrap.appendChild(sectionTitle(i18n.t('ref_career_fame_section_title'), c.fameIsActive ? (c.fameCareerName ?? '') : i18n.t('ref_career_fame_inactive_label')))

    if (c.fameIsActive && c.fameCareerType) {
      const career = FAME_CAREERS.find((f) => f.id === c.fameCareerType)
      const active = document.createElement('div')
      active.className = 'ref-fame-active'
      active.innerHTML = `
        <div class="ref-fame-active__head">
          <span>${career?.emoji ?? '⭐'} ${c.fameCareerName}</span>
          <span class="ref-fame-level">${c.fameLabel} · ${c.fame}%</span>
        </div>
        <div class="ref-perf-track"><div class="ref-perf-fill high" style="width:${c.fame}%"></div></div>
        <div class="ref-fame-income">📈 ${i18n.t('ref_career_fame_income_label')}: ${fmtMoney(c.fame * c.fame * 12 + (career?.baseDailyIncome ?? 0))}${i18n.t('ref_career_best_earner_per_day')}</div>
        <button class="ref-fame-quit-btn" type="button" data-action="quit_fame">${i18n.t('ref_career_fame_quit_button')}</button>
      `
      if (career) {
        const actWrap = document.createElement('div')
        actWrap.className = 'ref-fame-actions'
        for (const act of career.actions) {
          const btn = document.createElement('button')
          btn.className = 'ref-fame-action-btn'
          btn.type = 'button'
          btn.dataset.action = `fame_action:${act.id}`
          btn.innerHTML = `${act.emoji} ${fameActionLabel(career.id, act)}${act.cost > 0 ? ` · ${fmtMoney(act.cost)}` : ''}`
          actWrap.appendChild(btn)
        }
        active.appendChild(actWrap)
      }
      wrap.appendChild(active)
    } else {
      const note = document.createElement('div')
      note.className = 'ref-fame-inactive'
      note.textContent = i18n.t('ref_career_fame_career_prompt') + ':'
      wrap.appendChild(note)
      const grid = document.createElement('div')
      grid.className = 'ref-fame-pick-grid'
      for (const career of FAME_CAREERS) {
        const card = document.createElement('button')
        card.className = 'ref-fame-pick-card'
        card.type = 'button'
        card.dataset.action = `start_fame:${career.id}`
        card.innerHTML = `
          <div class="ref-fame-pick-emoji">${career.emoji}</div>
          <div class="ref-fame-pick-name">${fameCareerName(career)}</div>
          <div class="ref-fame-pick-income">${fmtMoney(career.baseDailyIncome)}${i18n.t('ref_career_best_earner_per_day')}</div>
        `
        grid.appendChild(card)
      }
      wrap.appendChild(grid)
    }
    return wrap
  }

  private buildKarmaRow(c: RefCareerVM): HTMLElement {
    const row = document.createElement('div')
    row.className = `ref-karma-row ${c.karma >= 0 ? 'ref-karma-good' : 'ref-karma-bad'}`
    row.innerHTML = `
      <span>${c.karma >= 0 ? '😇' : '😈'} ${i18n.t('ref_career_karma_label')}</span>
      <span class="ref-karma-val">${c.karma >= 0 ? '+' : ''}${c.karma}</span>
    `
    return row
  }

  private dynSig(c: RefCareerVM): string {
    const s = this.state
    const routine = s?.getDailyRoutineActions()
    const routineUsed = routine ? `${routine.used.join(',')}/${routine.remaining}/${s?.dynasty?.spouseId ?? ''}/${s?.dynasty?.children?.length ?? 0}` : ''
    // Para/"eksik" metni burada YOK: tedavi ve terapi düğmeleri syncLiveControls ile yerinde güncellenir
    // (yeniden çizim, her kuruşta dokunuşu yutmasın). Burada yalnız durum değişimleri (etkin gün, stres) var.
    let afford = ''
    if (s) afford = `|${s.lifestyle.therapyActiveUntilDay}|${s.lifestyle.vacationActiveUntilDay}|${gameDay(s.gameTimeMs)}|${Math.round(s.career.stress)}`
    return `${c.health}|${c.diseases.map((d) => d.id).join(',')}|${c.fame}|${c.fameIsActive}|${c.fameCareerType}|${c.karma}|${routineUsed}${afford}`
  }

  private jobSig(c: RefCareerVM): string {
    const career = this.state?.career
    const acts = career?.actionsUsedToday.join(',') ?? ''
    // Girişimci panelinde nakit/net değer canlı; yalnız o modda imzaya ekle
    // (çalışan modda gereksiz rebuild olmasın).
    const entrePart = career?.isEntrepreneur
      ? `|${Math.round(this.state?.money ?? 0)}|${Math.round(this.state?.empireNetWorth() ?? 0)}`
      : ''
    // TUR15-C1 — İlk Firma Hedefi bloğu bu değerlere bağlı; bayat kalmasın.
    const lock = this.state?.firmsPurchaseLockStatus()
    const lockPart = lock ? `|${lock.locked}|${lock.actions}|${lock.income}` : ''
    const nwPart = career && !career.isEntrepreneur ? `|${Math.max(0, Math.ceil(FIRST_GOAL_TARGET - (this.state?.empireNetWorth() ?? 0)))}` : ''
    const flashPart = `|${this.confirm ?? ''}${nwPart}|${this.flash && this.flash.until > Date.now() ? this.flash.id : 0}|${this.justDone ?? ''}`
    return `${c.jobTitle}|${c.level}|${Math.round(c.salaryDaily)}|${c.stress}|${c.xpPct}|${c.nextRank}|${career?.jobId ?? '-'}|${career?.level ?? 0}|${career?.xp ?? 0}|${career?.isEntrepreneur ?? false}|${acts}${entrePart}${lockPart}${flashPart}`
  }

  /** Banner göster (seviye atlama / terfi): birkaç saniye sayfanın tepesinde kalır. */
  private showFlash(html: string): void {
    this.flash = { id: ++this.flashSeq, html, until: Date.now() + 6000 }
  }

  refresh(state: GameState): void {
    this.state = state
    const vm = this.buildVMFromState(state)

    // Terfi (rütbe) bildirimi: toplam kazanç yeni bir rütbeye ulaştı.
    const rankIdx = PLAYER_RANKS.indexOf(rankProgress(state.totalEarned).current)
    if (this.lastRankIdx >= 0 && rankIdx > this.lastRankIdx) {
      const r = PLAYER_RANKS[rankIdx]!
      this.showFlash(fmt('ref_career_rankup_fmt', { rank: `${r.emoji} ${rankName(r)}` }))
      refToast(fmt('ref_career_rankup_fmt', { rank: `${r.emoji} ${rankName(r)}` }), 'ok')
    }
    this.lastRankIdx = rankIdx

    // Yeni gün: dünkü sonuç satırlarını temizle.
    for (const id of Object.keys(this.results) as CareerActionId[]) {
      if (!state.career.actionsUsedToday.includes(id)) delete this.results[id]
    }

    const jSig = this.jobSig(vm)
    if (jSig !== this.lastJobSig) {
      this.lastJobSig = jSig
      this.jobCard.innerHTML = this.jobCardHtml(vm)
    }
    // Rütbe ilerleme metni her tikte değişir → yeniden çizmeden yerinde güncelle.
    const rankEl = this.jobCard.querySelector<HTMLElement>('[data-rank-money]')
    if (rankEl) rankEl.textContent = fmtMoney(Math.round(state.totalEarned))

    // Profil onboarding'de bir kez seçilir — boşsa ve artık varsa doldur
    if (!this.profileCard.innerHTML && state.characterProfile) {
      this.profileCard.innerHTML = this.profileHtml()
    }

    const sig = this.dynSig(vm)
    if (sig === this.lastDynSig) return
    this.lastDynSig = sig
    this.renderDyn(vm)
  }

  private buildVMFromState(state: GameState): RefCareerVM {
    const st = state as unknown as {
      fameState?: { careerType: string | null; fameLevel: number; isActive: boolean }
      diseases?: { id: DiseaseId; diagnosedDay: number }[]
      karma?: number
    }
    const fs = st.fameState
    const diseases = st.diseases ?? []
    const karma = st.karma ?? 0
    const health = Math.round(state.health?.health ?? 100)
    const fameCareerDef = fs?.careerType
      ? FAME_CAREERS.find((c) => c.id === fs.careerType)
      : undefined

    // Gerçek kariyer basamağı: PlayerRank (totalEarned tabanlı) — TEK KAYNAK
    const rp = rankProgress(state.totalEarned)
    const age = state.playerAge()

    return {
      ...this.vm,
      jobTitle: `${rp.current.emoji} ${rankName(rp.current)}`,
      level: PLAYER_RANKS.indexOf(rp.current) + 1,
      salaryDaily: Math.round(dailyCareerWage(state.career)),
      stress: Math.round(state.career.stress),
      xpPct: Math.round(rp.pct),
      xpText: rp.next ? `${fmtMoney(Math.round(state.totalEarned))} / ${fmtMoney(rp.next.minEarned)}` : `${i18n.t('ref_career_peak_label')} 🏆`,
      nextRank: rp.next ? `${rp.next.emoji} ${rankName(rp.next)}` : `🏆 ${i18n.t('ref_career_at_peak')}`,
      seniorityYears: Math.max(0, age - 18),
      health,
      healthLabel: health >= 80 ? i18n.t('ref_health_good') : health >= 50 ? i18n.t('ref_health_medium') : health >= 20 ? i18n.t('ref_health_bad') : i18n.t('ref_health_critical'),
      diseases: diseases.map((d) => {
        const def = diseaseDef(d.id)
        return { id: d.id, name: diseaseName(def), emoji: def.emoji, treatCost: def.treatCost, dailyDamage: def.dailyHealthDamage }
      }),
      fame: Math.round(fs?.fameLevel ?? 0),
      fameLabel: fameLevelLabel(fs?.fameLevel ?? 0),
      fameCareerName: fameCareerDef ? fameCareerName(fameCareerDef) : null,
      fameCareerType: fs?.careerType ?? null,
      fameIsActive: fs?.isActive ?? false,
      karma,
    }
  }

  /**
   * Sekmeye geç: SHELL'in `ref-nav` olayı. Dinleyici sayfayı gizlemediyse
   * (eski kabuk) bottom-nav butonunu DOM üzerinden tetikleyen yedek yol çalışır.
   */
  private navigateToFirms(): void {
    this.el.dispatchEvent(new CustomEvent('ref-nav', { bubbles: true, detail: { tab: 'firms' } }))
    if (this.el.isConnected && this.el.offsetParent !== null) {
      const shell = this.el.closest('.ref-shell')
      const btns = shell?.querySelectorAll<HTMLButtonElement>('.ref-bottom-nav .ref-nav-btn')
      if (!btns) return
      for (const b of Array.from(btns)) {
        if (b.querySelector('.ref-nav-btn__lbl')?.textContent?.trim() === i18n.t('ref_nav_firms')) {
          b.click()
          return
        }
      }
    }
  }

  /** İş seçildiğinde oyuncuyu doğrudan günlük aksiyon listesine indir. */
  private scrollToActions(): void {
    requestAnimationFrame(() => {
      // Sayfa başına dön: özet + günlük aksiyon listesi alt-sekmelerin hemen altında görünür.
      const scroller = this.el.closest<HTMLElement>('.ref-body') ?? this.el.parentElement
      scroller?.scrollTo({ top: 0 })
    })
  }

  /** Tek aksiyonu motor üzerinden çalıştırır; sonucu satıra yazar. */
  private runAction(id: CareerActionId): { ok: boolean; money: number; bonus: number; xp: number; stress: number; levelUp: boolean } {
    const r = runCareerAction(this.state!, id)
    if (r.ok) this.results[id] = { money: r.money, bonus: r.bonus, xp: r.xp, stress: r.stress }
    return r
  }

  /** Aksiyon öncesi/sonrası karşılaştırma için seviye anlık görüntüsü. */
  private snapshotLevel(): { level: number; wage: number; eligible: number } {
    const s = this.state!
    const eligible = CAREER_JOBS.filter((j) => s.careerJobEligibility(j.id).eligible).length
    return { level: s.career.level, wage: dailyCareerWage(s.career), eligible }
  }

  /** Seviye atlandıysa banner: maaş artışı + açılan işler. */
  private announceLevelUp(before: { level: number; wage: number; eligible: number }): void {
    const after = this.snapshotLevel()
    if (after.level <= before.level) return
    const parts = [
      `<b>${fmt('ref_career_levelup_title_fmt', { level: String(after.level) })}</b>`,
      fmt('ref_career_levelup_wage_fmt', { from: this.perDay(before.wage), to: this.perDay(after.wage) }),
    ]
    if (after.eligible > before.eligible) parts.push(fmt('ref_career_levelup_jobs_fmt', { n: String(after.eligible - before.eligible) }))
    this.showFlash(parts.join(' · '))
  }

  private markJustDone(id: CareerActionId): void {
    this.justDone = id
    window.setTimeout(() => {
      if (this.justDone !== id) return
      this.justDone = null
      this.lastJobSig = ''
      if (this.state) this.refresh(this.state)
    }, 900)
  }

  private moneyBits(money: number, bonus: number, xp: number, stress: number): string[] {
    return careerResultBits(money, bonus, xp, stress)
  }

  /** Yeniden çizimde dönen DOM'a rağmen çalışan 300 ms çift dokunuş koruması (anahtar = eylem). */
  private tapOk(btn: HTMLElement): boolean {
    const key = Object.entries(btn.dataset).map(([k, v]) => `${k}=${v}`).join('&')
    const now = Date.now()
    if (key === this.lastTapKey && now - this.lastTapAt < TAP_GUARD_MS) return false
    this.lastTapKey = key
    this.lastTapAt = now
    return true
  }

  private rerender(): void {
    this.lastJobSig = ''
    if (this.state) this.refresh(this.state)
  }

  private handleClick(e: MouseEvent): void {
    if (!this.state) return
    const btn = (e.target as HTMLElement).closest<HTMLElement>(
      '[data-action],[data-disease],[data-career-job],[data-career-action],[data-career-leave],[data-routine],[data-wellbeing],[data-career-goto-firms],[data-career-become-entrepreneur],[data-career-doall],[data-career-return-job],[data-career-confirm-yes],[data-career-confirm-cancel]',
    )
    if (!btn) return
    if (!this.tapOk(btn)) return
    const s = this.state

    // ── Onay kartı ──
    if (btn.hasAttribute('data-career-confirm-cancel')) { this.confirm = null; this.pendingJob = null; this.rerender(); return }
    if (btn.hasAttribute('data-career-confirm-yes')) {
      const kind = btn.dataset.careerConfirmYes
      this.confirm = null
      if (kind === 'downgrade') {
        const target = this.pendingJob
        this.pendingJob = null
        if (!target) { this.rerender(); return }
        const result = s.setCareerJob(target)
        if (result.ok) { this.jobsOpen = false; this.onPersist?.(); this.rerender(); this.scrollToActions() }
        else this.rerender()
        this.careerJobResultToast(result)
        return
      }
      if (kind === 'leave') {
        const result = s.leaveCareerJob()
        if (result.ok) this.onPersist?.()
        this.rerender()
        this.careerJobResultToast(result)
      } else if (kind === 'entre') {
        s.becomeEntrepreneur()
        const ok = s.career.isEntrepreneur
        this.rerender()
        if (ok) this.onPersist?.()
        refToast(ok ? i18n.t('ref_career_entre_done') : fmt('ref_career_entre_missing_fmt', { amount: fmtMoney(Math.max(0, Math.ceil(FIRST_GOAL_TARGET - s.empireNetWorth()))) }), ok ? 'ok' : 'err')
      }
      return
    }

    // ── Girişimci modundan işe dön (setCareerJob: aynı iş ise motor reddeder → önce ayrıl, sonra seç) ──
    if (btn.hasAttribute('data-career-return-job')) {
      const prev = s.career.jobId
      const target = prev && s.careerJobEligibility(prev).eligible ? prev : this.recommendedJobId()
      if (!target) { refToast(i18n.t('ref_career_toast_job_failed'), 'err'); return }
      if (prev) s.leaveCareerJob()
      const result = s.setCareerJob(target)
      this.rerender()
      if (result.ok) { this.onPersist?.(); this.scrollToActions(); refToast(i18n.t('ref_career_return_job_done'), 'ok') }
      else this.careerJobResultToast(result)
      return
    }

    // ── Firmalara Git (girişimci paneli) ──
    if (btn.hasAttribute('data-career-goto-firms')) {
      this.navigateToFirms()
      return
    }

    // ── Patron moduna geç (İlk Firma Hedefi bloğu) ──
    // becomeEntrepreneur() void döner; başarı, çağrı sonrası isEntrepreneur'dan okunur.
    // Onay istenir; geçiş onaydan sonra (bkz. data-career-confirm-yes).
    if (btn.hasAttribute('data-career-become-entrepreneur')) {
      this.confirm = 'entre'
      this.rerender()
      return
    }

    // ── İş seçimi ──
    const careerJob = btn.dataset.careerJob as CareerJobId | undefined
    if (careerJob) {
      // Maaşı düşen işe geçiş: önce iki maaşı gösteren onay (HC-13).
      const cur = s.career.jobId ? careerJobDef(s.career.jobId) : null
      const next = careerJobDef(careerJob)
      if (cur && next && !s.career.isEntrepreneur) {
        const curWage = Math.floor(cur.baseDailyWage * careerWageMultiplier(s.career.level))
        const nextWage = Math.floor(next.baseDailyWage * careerWageMultiplier(s.career.level))
        if (nextWage < curWage) {
          this.pendingJob = careerJob
          this.confirm = 'downgrade'
          this.jobsOpen = true
          this.rerender()
          return
        }
      }
      const result = s.setCareerJob(careerJob)
      if (result.ok) {
        this.jobsOpen = false
        this.refresh(s)
        this.onPersist?.()
        this.scrollToActions()
      }
      this.careerJobResultToast(result)
      return
    }

    if (btn.hasAttribute('data-career-leave')) {
      this.confirm = 'leave'
      this.jobsOpen = true
      this.rerender()
      return
    }

    // ── Hepsini yap: aynı motor metodu, aksiyon başına (ana sayfa koçuyla ortak yardımcı) ──
    if (btn.hasAttribute('data-career-doall')) {
      if (this.remainingActionIds().length === 0) { refToast('⚠️ ' + i18n.t('ref_career_toast_action_used'), 'err'); return }
      const before = this.snapshotLevel()
      const m0 = s.money
      const res = runRemainingCareerChores(s, (id, r) => { this.results[id] = { money: r.money, bonus: r.bonus, xp: r.xp, stress: r.stress } })
      this.announceLevelUp(before)
      this.refresh(s)
      this.onPersist?.()
      if (res.n > 0 && res.toast) refToastGain(Math.round(s.money - m0), res.toast, i18n.t('v4_rw_unit_default'))
      else refToast('⚠️ ' + i18n.t('ref_career_toast_action_used'), 'err')
      return
    }

    // ── Kariyer günlük aksiyonu ──
    const careerAction = btn.dataset.careerAction as CareerActionId | undefined
    if (careerAction) {
      const before = this.snapshotLevel()
      const r = this.runAction(careerAction)
      const parts = this.moneyBits(r.money, r.bonus, r.xp, r.stress)
      if (r.levelUp) parts.push('🎉 ' + i18n.t('ref_career_toast_level_up'))
      if (r.ok) refToastGain(r.money, `✅ ${parts.join(' · ')}`, i18n.t('v4_rw_unit_default'))
      else refToast('⚠️ ' + i18n.t('ref_career_toast_action_used'), 'err')
      if (r.ok) { this.announceLevelUp(before); this.markJustDone(careerAction) }
      this.refresh(s)
      if (r.ok) this.onPersist?.()
      return
    }

    // ── Günlük rutin (egzersiz/meditasyon) ──
    const routine = btn.dataset.routine as RoutineId | undefined
    if (routine) {
      const m0 = s.money, st0 = s.career.stress, h0 = s.health?.health ?? 0
      const ok = s.doDailyRoutine(routine)
      const bits: string[] = []
      if (ok) {
        const dStress = Math.round(st0 - s.career.stress)
        const dHealth = Math.round((s.health?.health ?? 0) - h0)
        const dMoney = Math.round(s.money - m0)
        if (dMoney > 0) bits.push(`+${fmtMoney(dMoney)}`)
        if (dStress > 0) bits.push(fmt('ref_career_delta_stress_fmt', { n: String(dStress) }))
        if (dHealth > 0) bits.push(fmt('ref_career_delta_health_fmt', { n: String(dHealth) }))
        if (bits.length === 0) bits.push(requiredDomainText(ROUTINE_META.find((r) => r.id === routine)!.effectKey))
      }
      refToast(ok ? '✅ ' + bits.join(' · ') : '⚠️ ' + i18n.t('ref_career_toast_daily_limit'), ok ? 'ok' : 'err')
      this.refresh(s)
      if (ok) this.onPersist?.()
      return
    }

    // ── Stres tedavisi (wellbeing): durum/ücret motorun wellbeingStatus'undan ──
    const wellbeing = btn.dataset.wellbeing as WellbeingActivityId | undefined
    if (wellbeing) {
      const st = s.wellbeingStatus(wellbeing)
      if (st.reason === 'active') { refToast(fmt('ref_career_well_active_fmt', { days: String(st.daysLeft) }), 'err'); return }
      if (st.reason === 'no_stress') { refToast(i18n.t('ref_career_well_stress_zero'), 'err'); return }
      const ok = buyWellbeingWithToast(s, wellbeing)
      this.refresh(s)
      if (ok) this.onPersist?.()
      return
    }

    const diseaseId = btn.dataset.disease as DiseaseId | undefined
    if (diseaseId) {
      const ok = (this.state as unknown as { treatDisease: (id: DiseaseId) => boolean }).treatDisease(diseaseId)
      refToast(ok ? '💊 ' + i18n.t('ref_career_toast_treatment_done') : '💸 ' + i18n.t('ref_career_toast_insufficient_funds'), ok ? 'ok' : 'err')
      // Eskiden ikisi de yoktu: iyileşen hastalığın satırı ekranda kalıyordu
      // (oyuncu ikinci kez basınca yanıltıcı "para yetersiz" alıyordu) ve
      // ödeme 15 sn'lik otomatik kayda kadar diske yazılmıyordu.
      if (ok) { this.refresh(this.state!); this.onPersist?.() }
      return
    }

    const action = btn.dataset.action
    if (!action) return

    if (action === 'quit_fame') {
      ;(this.state as unknown as { quitFameCareer: () => void }).quitFameCareer()
      refToast(i18n.t('ref_career_toast_fame_quit'), 'ok')
      return
    }
    if (action.startsWith('start_fame:')) {
      const type = action.split(':')[1] as FameCareerType
      const ok = (this.state as unknown as { startFameCareer: (t: FameCareerType) => boolean }).startFameCareer(type)
      refToast(ok ? '🌟 ' + i18n.t('ref_career_toast_fame_started') : i18n.t('ref_career_toast_fame_already_active'), ok ? 'ok' : 'err')
      return
    }
    if (action.startsWith('fame_action:')) {
      const actionId = action.split(':')[1]!
      const ok = (this.state as unknown as { doFameAction: (id: string) => boolean }).doFameAction(actionId)
      refToast(ok ? '⭐ ' + i18n.t('ref_career_toast_fame_action_done') : '💸 ' + i18n.t('ref_career_toast_insufficient_funds'), ok ? 'ok' : 'err')
    }
  }
}
