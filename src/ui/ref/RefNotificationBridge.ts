import type { GameState, GameEvent } from '../../game/GameState'
import { crisisDef, crisisTitle, crisisDesc, crisisChoiceLabel, crisisChoiceDesc } from '../../game/CrisisEvents'
import { LIFE_EVENTS, lifeEventTitle, lifeEventDesc, lifeChoiceLabel } from '../../game/LifeEvents'
import type { LifeEventChoice } from '../../game/LifeEvents'
import { gameDay } from '../../game/GameClock'
import {
  canConsumePacedEvent,
  consumePacedEvent,
  createRuntimeToastPacingState,
  EVENT_TOAST_DEDUPE_MS,
  EVENT_TOAST_MIN_INTERVAL_MS,
  getEventPacingMeta,
  isCriticalInputRequiredEvent,
  isNormalSeriousDecision,
  type EventPacingMeta,
} from '../../game/EventPacing'
import { fmtMoney, refToast } from './refShared'
import './pages/decision.css'
import { i18n, fmt } from '../../i18n'
import { achievementName } from '../../game/Achievements'
import { diseaseDef, diseaseName } from '../../game/Diseases'
import { guvenlikRivalReduction } from '../../game/EmpireDepartments'
import { RIVAL_EVENT_MAX_DAMAGE_CASH_FRACTION } from '../../game/Rivals'
import { SUCCESSION_START_AGE } from '../../game/Dynasty'
import type { Translations } from '../../i18n/keys'
import { showNotice } from './extras/lifecycle'

/**
 * RefApp bildirim köprüsü — legacy HUD'un pasif toast bildirimlerini VE bloklayan
 * karar modallarını integration RefApp'e taşır. RefApp'in TEK GameState
 * aboneliğinden beslenir (ayrı abonelik AÇMAZ → duplicate listener riski yok).
 *
 * Kurallar:
 *  - State mutation YALNIZ mevcut GameState resolve metotlarında olur; UI yalnız
 *    kullanıcının seçimini toplar ve doğru metodu BİR kez çağırır.
 *  - Aynı anda tek karar modalı; sonraki kritik olay kuyruğa girer.
 *  - Karar modalı açıkken gelen toastlar kaybolmaz — sıraya girer, kapandıktan
 *    sonra gösterilir (max 8, dedup key ile).
 *  - gazette_headline burada ELE ALINMAZ (RefApp badge + Notifs feed zaten var).
 */
interface DecisionOption {
  label: string
  sub?: string
  /** Seçeneğin parasal bedeli (rozet olarak gösterilir). */
  price?: number
  /** Seçenek şu an uygulanamıyorsa nedeni (null = uygulanabilir). Her tikte yeniden okunur. */
  blocked?: () => string | null
  /** GameState resolve metodunu çağırır; başarı döndürür. UI etki UYGULAMAZ. */
  resolve: () => boolean
}
interface DecisionSpec {
  /** Karar motorda artık yoksa (süre doldu) oyuncuya açıklanacak sonuç. */
  staleNotice?: () => { title: string; body: string } | null
  /** Seçeneklerin üstünde gösterilen ek HTML (kaçışlanmış metinle). */
  extraHtml?: string
  emoji: string
  title: string
  body: string
  options: DecisionOption[]
  /** X ile kapatılabilir mi? false → kullanıcı seçim yapmadan kapatamaz. */
  dismissable: boolean
}

interface QueuedDecision {
  ev: GameEvent
  key: string
  meta: EventPacingMeta
  sequence: number
  /** Ölüm gibi kritik akışlar pacing/oturum bekleme kapılarını atlar. */
  bypass?: boolean
  /** Yükleme sonrası geri gelen, motorda hâlâ yaşayan karar: oyuncuya zaten bildirilmişti, pacing'e takılmaz. */
  restored?: boolean
}

const T = (key: string): string => i18n.t(key as keyof Translations)
const F = (key: string, params: Record<string, string | number>): string => fmt(key as keyof Translations, params)
const esc = (v: string): string => v.replace(/[&<>"']/g, (c) => (
  c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;'
))

const DEATH_META: EventPacingMeta = {
  category: 'critical_decision',
  priority: 1,
  dedupeKey: 'player_death',
  cooldownDays: 0,
  requiresInput: true,
  mayInterrupt: true,
  showInRecentActivities: false,
}

interface QueuedToast {
  msg: string
  kind: 'ok' | 'err'
  key: string
  meta: EventPacingMeta
  sequence: number
}

type FocusDecisionIdentity =
  | { type: 'annual_summary'; year: number }
  | { type: 'age_milestone'; age: number }

const MAX_TOAST_QUEUE = 8
const MAX_DECISION_QUEUE = 1
const MAX_SERIOUS_DECISIONS_PER_SESSION = 2
const SESSION_START_DECISION_SUPPRESS_MS = 90_000
const DECISION_CLOSE_GAP_MS = 15_000
const DECISION_INPUT_LOCK_MS = 700
const DECISION_WATCHDOG_MS = 700

export interface RefDecisionGateOptions {
  canShowDecision?: () => boolean
  now?: () => number
}

export class RefNotificationBridge {
  private readonly state: GameState
  /** Başarılı karar sonrası: aktif sayfayı tazele + kaydet. */
  private readonly onResolved: () => void
  private readonly canShowDecision: () => boolean
  private readonly now: () => number
  private readonly sessionStartedAt: number
  private queue: QueuedDecision[] = []
  private queuedDecisionKeys = new Set<string>()
  private currentDecisionKey: string | null = null
  private nextDecisionSequence = 0
  private overlay: HTMLElement | null = null
  private toastQueue: QueuedToast[] = []
  private queuedToastKeys = new Set<string>()
  private nextToastSequence = 0
  private toastDrainTimer: ReturnType<typeof setTimeout> | null = null
  private runtimeToast = createRuntimeToastPacingState()
  private undoBanner: HTMLElement | null = null
  private undoBannerKey: string | null = null
  private undoBannerTimer: ReturnType<typeof setTimeout> | null = null
  private lastSeenGameDay = -1
  private lastDecisionClosedAtMs = 0
  private lastExternalModalClosedAtMs = 0
  private seriousDecisionsShownThisSession = 0
  private decisionUnlockTimer: ReturnType<typeof setTimeout> | null = null
  private decisionInputLockedUntilMs = 0
  private decisionBusy = false
  private destroyed = false
  private restoring = false
  private currentItem: QueuedDecision | null = null
  private currentSpec: DecisionSpec | null = null
  private watchdogTimer: ReturnType<typeof setInterval> | null = null

  constructor(state: GameState, onResolved: () => void, opts: RefDecisionGateOptions = {}) {
    this.state = state
    this.onResolved = onResolved
    this.canShowDecision = opts.canShowDecision ?? (() => true)
    this.now = opts.now ?? (() => Date.now())
    this.sessionStartedAt = this.now()
  }

  start(): void {
    if (this.destroyed) return
    this.lastSeenGameDay = this.currentGameDay()
    this.restoring = true
    try { this.syncPersistentDecisions() } finally { this.restoring = false }
    this.pump()
  }

  notifyExternalModalClosed(): void {
    if (this.destroyed) return
    this.lastExternalModalClosedAtMs = this.now()
    this.pump()
  }

  handle(ev: GameEvent): void {
    if (this.destroyed) return
    if (ev.type === 'game_time') {
      const day = this.currentGameDay()
      if (this.lastSeenGameDay !== day) {
        this.lastSeenGameDay = day
        this.syncPersistentDecisions()
      }
      this.pump()
    }
    if (ev.type === 'money_changed') this.revalidate()
    if (ev.type === 'crisis_resolved') this.announceCrisisOutcome(ev)
    if (ev.type === 'player_death') { this.enqueueDeath(); return }
    this.routeEvent(ev)
  }

  /** Kriz sonucu sessiz kalmasın: seçilen yolun ne yaptığı söylenir. */
  private announceCrisisOutcome(ev: Extract<GameEvent, { type: 'crisis_resolved' }>): void {
    if (ev.choiceId === 'timeout') return // süre dolumu staleNotice ile anlatılır
    const def = crisisDef(ev.crisisId)
    const choice = def.choices.find((c) => c.id === ev.choiceId)
    const body = document.documentElement.lang === 'tr' && ev.summary
      ? ev.summary
      : choice ? F('ref_crisis_done_body', { choice: crisisChoiceLabel(def.id, choice), effect: crisisChoiceDesc(def.id, choice) }) : ''
    showNotice({
      key: `crisis-done:${ev.crisisId}`,
      emoji: def.emoji,
      title: F('ref_crisis_done_title', { title: crisisTitle(def) }),
      body,
      tone: 'info',
    })
  }

  private enqueueDeath(): void {
    if (!this.state.hasPendingDeath()) return
    const key = DEATH_META.dedupeKey
    if (this.currentDecisionKey === key || this.queuedDecisionKeys.has(key)) return
    const ev = { type: 'baron_eulogy' } as unknown as GameEvent
    this.queue.push({ ev, key, meta: DEATH_META, sequence: -1, bypass: true })
    this.queuedDecisionKeys.add(key)
    this.queue.sort((a, b) => a.meta.priority - b.meta.priority || a.sequence - b.sequence)
    this.pump()
  }

  private syncPersistentDecisions(): void {
    const s = this.state
    const day = this.currentGameDay()

    // Ölüm bekliyorsa (yeniden yükleme dahil) en önce o gösterilir.
    if (s.hasPendingDeath()) this.enqueueDeath()

    if (s.activeCrisis && !s.activeCrisis.resolved) {
      this.routeEvent({ type: 'crisis_started', crisisId: s.activeCrisis.crisisId, title: crisisTitle(crisisDef(s.activeCrisis.crisisId)) })
    }

    for (const event of s.activeRivalEvents) {
      if (event.expiresAtDay > day) this.routeEvent({ type: 'rival_event', event })
    }

    const latestSeen = new Map<string, number>()
    for (const e of s.lifeEvents) {
      const prev = latestSeen.get(e.eventId) ?? 0
      if (e.seenAtGameDay > prev) latestSeen.set(e.eventId, e.seenAtGameDay)
    }
    const latestChoice = new Map<string, number>()
    for (const r of s.eventChoiceHistory) {
      const prev = latestChoice.get(r.eventId) ?? -1
      if (r.gameDay > prev) latestChoice.set(r.eventId, r.gameDay)
    }
    for (const [eventId, seenDay] of latestSeen) {
      if ((latestChoice.get(eventId) ?? -1) < seenDay) {
        const def = LIFE_EVENTS.find(e => e.id === eventId)
        if (def) this.routeEvent({ type: 'life_event_triggered', eventDef: def })
      }
    }

    for (const pd of s.pendingDecisions) {
      if (pd.type === 'marriage_crisis') {
        if (s.dynasty.spouseId && pd.spouseId === s.dynasty.spouseId) {
          this.routeEvent({ type: 'marriage_crisis' })
        }
      } else if (pd.type === 'annual_summary') {
        this.routeEvent({
          type: 'annual_summary',
          year: pd.year,
          playerAge: pd.playerAge,
          totalEarned: pd.totalEarned,
          businessCount: pd.businessCount,
          incomePerDay: pd.incomePerDay,
        })
      } else if (pd.type === 'age_milestone') {
        this.routeEvent({ type: 'age_milestone', age: pd.age, question: pd.question })
      }
    }

    const u = s.pendingUndo
    if (u && Date.now() <= u.expiresAt) {
      this.routeEvent({ type: 'undo_available', label: u.label, cost: u.cost, undoId: u.id })
    }
  }

  private routeEvent(ev: GameEvent): void {
    const meta = getEventPacingMeta(ev)
    if (meta.requiresInput && meta.mayInterrupt) {
      this.enqueueDecision(ev, meta)
      return
    }
    if (meta.actionable && !meta.mayInterrupt) {
      this.showActionable(ev, meta)
      return
    }
    const toast = this.toastParams(ev, meta)
    if (toast) this.enqueueToast(toast)
  }

  private enqueueDecision(ev: GameEvent, meta: EventPacingMeta): void {
    const key = meta.dedupeKey
    if (this.currentDecisionKey === key) return
    if (this.queuedDecisionKeys.has(key)) {
      // Yükleme sonrası geri gelen karar zaten başka yoldan sıraya girmişse "restored" işaretini ona ver.
      if (this.restoring) for (const q of this.queue) if (q.key === key) q.restored = true
      return
    }
    if (isNormalSeriousDecision(meta) && this.queue.filter(item => isNormalSeriousDecision(item.meta)).length >= MAX_DECISION_QUEUE) return
    this.queue.push({ ev, key, meta, sequence: this.nextDecisionSequence++, restored: this.restoring })
    this.queuedDecisionKeys.add(key)
    this.queue.sort((a, b) => a.meta.priority - b.meta.priority || a.sequence - b.sequence)
    this.pump()
  }

  private pump(): void {
    if (this.destroyed || this.overlay) return
    while (this.queue.length > 0) {
      const item = this.queue.shift()!
      this.queuedDecisionKeys.delete(item.key)
      const spec = item.bypass ? this.deathSpec() : this.specFor(item.ev)
      if (!spec) continue
      const day = this.currentGameDay()
      if (!this.canShowDecision()) {
        this.requeueDecisionFront(item)
        return
      }
      if (item.bypass || item.restored) {
        this.render(spec, item.key, item)
        return
      }
      if (isNormalSeriousDecision(item.meta)) {
        if (this.seriousDecisionsShownThisSession >= MAX_SERIOUS_DECISIONS_PER_SESSION) continue
        if (!this.canOpenNormalDecisionNow()) {
          this.requeueDecisionFront(item)
          return
        }
      }
      const pacingOpts = this.decisionPacingOptions(item)
      if (!canConsumePacedEvent(this.state.eventPacing, item.meta, day, pacingOpts)) {
        if (isCriticalInputRequiredEvent(item.meta)) {
          this.requeueDecisionFront(item)
          return
        }
        continue
      }
      consumePacedEvent(this.state.eventPacing, item.meta, day, pacingOpts)
      if (isNormalSeriousDecision(item.meta)) this.seriousDecisionsShownThisSession++
      this.render(spec, item.key, item)
      return
    }
  }

  private requeueDecisionFront(item: QueuedDecision): void {
    if (this.currentDecisionKey === item.key || this.queuedDecisionKeys.has(item.key)) return
    this.queue.unshift(item)
    this.queuedDecisionKeys.add(item.key)
  }

  private canOpenNormalDecisionNow(): boolean {
    const now = this.now()
    if (now - this.sessionStartedAt < SESSION_START_DECISION_SUPPRESS_MS) return false
    const lastModalClosedAt = Math.max(this.lastDecisionClosedAtMs, this.lastExternalModalClosedAtMs)
    if (now - lastModalClosedAt < DECISION_CLOSE_GAP_MS) return false
    return this.canShowDecision()
  }

  private decisionPacingOptions(item: QueuedDecision): { firmLevel: number; seedKey: string } {
    return {
      firmLevel: this.state.highestOwnedFirmLevel(),
      seedKey: `${item.key}:${this.currentGameDay()}:${this.state.highestOwnedFirmLevel()}`,
    }
  }

  private currentGameDay(): number {
    return gameDay(this.state.gameTimeMs)
  }
  private toastParams(ev: GameEvent, meta: EventPacingMeta): QueuedToast | null {
    switch (ev.type) {
      case 'achievement':
        return { msg: `${ev.def.emoji} ${achievementName(ev.def)}`, kind: 'ok', key: meta.dedupeKey, meta, sequence: this.nextToastSequence++ }
      case 'milestone_reached':
        return { msg: fmt('ref_toast_milestone', { amount: fmtMoney(ev.amount) }), kind: 'ok', key: meta.dedupeKey, meta, sequence: this.nextToastSequence++ }
      case 'reputation_changed':
        if (ev.delta <= -5) return { msg: fmt('ref_toast_rep_down', { delta: ev.delta }), kind: 'err', key: meta.dedupeKey, meta, sequence: this.nextToastSequence++ }
        if (ev.delta >= 5) return { msg: fmt('ref_toast_rep_up', { delta: ev.delta }), kind: 'ok', key: meta.dedupeKey, meta, sequence: this.nextToastSequence++ }
        return null
      case 'illegal_raid':
        return { msg: fmt('ref_toast_raid', { fine: fmtMoney(ev.fine) }), kind: 'err', key: meta.dedupeKey, meta, sequence: this.nextToastSequence++ }
      case 'disease_diagnosed': {
        const dname = diseaseName(diseaseDef(ev.diseaseId))
        return { msg: fmt('ref_toast_disease_diag', { emoji: ev.emoji, name: dname }), kind: 'err', key: meta.dedupeKey, meta, sequence: this.nextToastSequence++ }
      }
      case 'disease_treated': {
        const dname = diseaseName(diseaseDef(ev.diseaseId))
        return { msg: fmt('ref_toast_disease_treated', { name: dname }), kind: 'ok', key: meta.dedupeKey, meta, sequence: this.nextToastSequence++ }
      }
      case 'dynasty_update':
        return ev.name ? { msg: fmt('ref_toast_dynasty', { name: ev.name }), kind: 'ok', key: meta.dedupeKey, meta, sequence: this.nextToastSequence++ } : null
      default:
        return null
    }
  }

  private enqueueToast(item: QueuedToast): void {
    const now = Date.now()
    this.pruneRuntimeToastDedupe(now)
    if (this.queuedToastKeys.has(item.key)) return
    if ((this.runtimeToast.dedupeUntilMs[item.key] ?? 0) > now) return
    this.toastQueue.push(item)
    this.queuedToastKeys.add(item.key)
    this.toastQueue.sort((a, b) => a.meta.priority - b.meta.priority || a.sequence - b.sequence)
    if (this.toastQueue.length > MAX_TOAST_QUEUE) {
      const dropped = this.toastQueue.pop()!
      this.queuedToastKeys.delete(dropped.key)
    }
    this.drainToastQueue()
  }

  private drainToastQueue(): void {
    if (this.toastDrainTimer !== null) return
    if (this.destroyed || this.overlay || this.toastQueue.length === 0) return
    const now = Date.now()
    const waitMs = Math.max(0, EVENT_TOAST_MIN_INTERVAL_MS - (now - this.runtimeToast.lastToastAtMs))
    this.toastDrainTimer = setTimeout(() => {
      this.toastDrainTimer = null
      if (this.destroyed || this.overlay || this.toastQueue.length === 0) return
      const item = this.toastQueue.shift()!
      this.queuedToastKeys.delete(item.key)
      const day = this.currentGameDay()
      if (canConsumePacedEvent(this.state.eventPacing, item.meta, day)) {
        consumePacedEvent(this.state.eventPacing, item.meta, day)
        const shownAt = Date.now()
        this.runtimeToast.lastToastAtMs = shownAt
        this.runtimeToast.dedupeUntilMs[item.key] = shownAt + EVENT_TOAST_DEDUPE_MS
        refToast(item.msg, item.kind)
      }
      this.pruneRuntimeToastDedupe(Date.now())
      this.drainToastQueue()
    }, waitMs)
  }

  private pruneRuntimeToastDedupe(now = Date.now()): void {
    for (const [key, until] of Object.entries(this.runtimeToast.dedupeUntilMs)) {
      if (!Number.isFinite(until) || until <= now) delete this.runtimeToast.dedupeUntilMs[key]
    }
  }
  /** Yaşam olayı seçeneğinin etki önizlemesi (HUD ile aynı kalemler). */
  private lifePreview(c: LifeEventChoice): string {
    const parts: string[] = []
    if (c.moneyDelta) parts.push(fmtMoney(c.moneyDelta))
    if (c.reputationDelta) parts.push(`${i18n.t('ref_preview_rep')} ${c.reputationDelta > 0 ? '+' : ''}${c.reputationDelta}`)
    if (c.stressDelta) parts.push(`${i18n.t('ref_preview_stress')} ${c.stressDelta > 0 ? '+' : ''}${c.stressDelta}`)
    if (c.healthDelta) parts.push(`${i18n.t('ref_preview_health')} ${c.healthDelta > 0 ? '+' : ''}${c.healthDelta}`)
    return parts.join(' · ')
  }

  private focusOptions(decision: FocusDecisionIdentity): DecisionOption[] {
    const s = this.state
    return [
      { label: i18n.t('ref_focus_work_label'), sub: i18n.t('ref_focus_work_sub'), resolve: () => s.applyAnnualFocus('work', decision) },
      { label: i18n.t('ref_focus_family_label'), sub: i18n.t('ref_focus_family_sub'), resolve: () => s.applyAnnualFocus('family', decision) },
      { label: i18n.t('ref_focus_health_label'), sub: i18n.t('ref_focus_health_sub'), resolve: () => s.applyAnnualFocus('health', decision) },
      { label: i18n.t('ref_focus_social_label'), sub: i18n.t('ref_focus_social_sub'), resolve: () => s.applyAnnualFocus('social', decision) },
    ]
  }

  private isLatestLifeEventUnresolved(eventId: string): boolean {
    const s = this.state
    const lastSeen = s.lifeEvents
      .filter(e => e.eventId === eventId)
      .reduce((max, e) => Math.max(max, e.seenAtGameDay), -1)
    const lastChoice = s.eventChoiceHistory
      .filter(r => r.eventId === eventId)
      .reduce((max, r) => Math.max(max, r.gameDay), -1)
    return lastSeen >= 0 && lastChoice < lastSeen
  }

  private pendingFocusDecisionExists(decision: FocusDecisionIdentity): boolean {
    return this.state.pendingDecisions.some((d) => (
      decision.type === 'annual_summary'
        ? d.type === 'annual_summary' && d.year === decision.year
        : d.type === 'age_milestone' && d.age === decision.age
    ))
  }
  /** Bedelli seçenek: para yetmiyorsa neden + eksik tutar (canlı okunur). */
  private priced(price: number): Pick<DecisionOption, 'price' | 'blocked'> {
    return {
      price,
      blocked: () => (this.state.canAfford(price)
        ? null
        : F('ref_dec_unaffordable', { price: fmtMoney(price), missing: fmtMoney(Math.max(0, price - this.state.money)) })),
    }
  }

  /** Motor kriz seçenek bedelini açığa çıkarıyorsa (özellik kontrolü) bedel olarak göster. */
  private crisisCost(crisisId: string, choiceId: string): Pick<DecisionOption, 'price' | 'blocked'> {
    const fn = (this.state as unknown as { crisisChoiceCost?: (c: string, ch: string) => number }).crisisChoiceCost
    if (typeof fn !== 'function') return {}
    const cost = fn.call(this.state, crisisId, choiceId)
    return Number.isFinite(cost) && cost > 0 ? this.priced(cost) : {}
  }

  /** Rakip yanıtının GERÇEK toplamı: motor sunuyorsa onu, yoksa bugünkü kurala göre hesapla. */
  private rivalTotal(e: { id: string; moneyDamage: number }, r: { id: string; cost: number }): { total: number; damage: number } {
    const s = this.state as unknown as Record<string, unknown>
    for (const name of ['rivalResponseTotal', 'rivalResponseTotalCost']) {
      const fn = s[name]
      if (typeof fn === 'function') {
        const v = (fn as (a: string, b: string) => unknown).call(this.state, e.id, r.id)
        if (typeof v === 'number' && Number.isFinite(v)) return { total: v, damage: Math.max(0, v - r.cost) }
      }
    }
    const red = guvenlikRivalReduction(this.state.departments['guvenlik'] ?? 0)
    const damage = Math.min(Math.floor(e.moneyDamage * (1 - red)), Math.floor(this.state.money * RIVAL_EVENT_MAX_DAMAGE_CASH_FRACTION))
    return { total: r.cost + Math.max(0, damage), damage: Math.max(0, damage) }
  }

  private rivalSub(e: { id: string; moneyDamage: number }, r: { id: string; cost: number; reputationDelta: number }): string {
    const { total, damage } = this.rivalTotal(e, r)
    const parts: string[] = []
    if (r.cost > 0 && damage > 0) parts.push(F('ref_dec_total_breakdown', { cost: fmtMoney(r.cost), damage: fmtMoney(damage), total: fmtMoney(total) }))
    else if (total > 0) parts.push(F('ref_dec_total', { amount: fmtMoney(total) }))
    else parts.push(T('ref_dec_free'))
    if (r.reputationDelta !== 0) parts.push(`${i18n.t('ref_preview_rep')} ${r.reputationDelta > 0 ? '+' : ''}${r.reputationDelta}`)
    return parts.join(' · ')
  }

  /** Ölüm ekranı: ne oldu, ne miras kalıyor / ne kaybediliyor, varis seçimi. */
  private deathSpec(): DecisionSpec | null {
    const s = this.state
    const death = s.dynasty.pendingDeath
    if (!death) return null
    const rec = s.baronHistory?.[0]
    const name = esc(rec?.name || s.playerName || T('ref_death_baron_fallback'))
    const cause = esc(rec ? `${rec.causeEmoji} ${rec.causeLabel}` : death.message)
    const kids = s.dynasty.children
    const gen = s.dynasty.generation
    const firms = Object.values(s.producers).reduce((a, b) => a + (b ?? 0), 0)
    const penalty = s.heirlessDeathPenalty()
    const li = (arr: string[], max: number): string => arr.slice(0, max).map((a) => `<li>${esc(a)}</li>`).join('')
    const stats = rec
      ? `<p class="ref-death-stats">${esc(F('ref_death_stats', { years: rec.yearsRuled, peak: fmtMoney(rec.peakNetWorth), earned: fmtMoney(rec.totalEarnedLife) }))}</p>
         <div class="ref-death-cols">
           <div><b>${T('ref_death_ach')}</b><ul>${li(rec.achievements, 3)}</ul></div>
           ${rec.weaknesses.length ? `<div><b>${T('ref_death_weak')}</b><ul>${li(rec.weaknesses, 2)}</ul></div>` : ''}
         </div>
         <blockquote class="ref-death-epitaph">“${esc(rec.epitaph)}”</blockquote>`
      : ''
    const legacy = `<p class="ref-death-legacy">${F('ref_death_legacy', { points: Math.round(s.legacyScore) })}</p>`
    const next = kids.length > 0
      ? F('ref_death_next_heir', { firms, cash: fmtMoney(s.money), gen, next: gen + 1, age: SUCCESSION_START_AGE })
      : F('ref_death_next_noheir', { penalty: fmtMoney(penalty) })
    const ins = kids.length > 0 ? '' : ` ${T(s.insurance.dynasty ? 'ref_death_ins_on' : 'ref_death_ins_off')}`
    const options: DecisionOption[] = kids.length > 0
      ? kids.map((c) => ({
          label: F('ref_death_heir_label', { name: esc(c.name) }),
          sub: F('ref_death_heir_sub', { edu: Math.floor(c.educationXp ?? 0), next: gen + 1 }),
          resolve: () => {
            if (s.successionToChild(c.id)) {
              showNotice({ key: 'succession', emoji: '👑', title: F('ref_death_done_heir', { name: c.name, gen: s.dynasty.generation }), tone: 'good' })
              return true
            }
            return false
          },
        }))
      : [{
          label: T('ref_death_noheir_label'),
          sub: F('ref_death_noheir_sub', { penalty: fmtMoney(penalty) }),
          resolve: () => {
            const p = s.heirlessDeathPenalty()
            if (!s.resolveDeathWithoutHeir()) return false
            showNotice({ key: 'succession', emoji: '🕊️', title: F('ref_death_done_noheir', { penalty: fmtMoney(p) }), tone: 'info' })
            return true
          },
        }]
    return {
      emoji: rec?.causeEmoji || '🕊️',
      title: F('ref_death_title', { name }),
      body: `${F('ref_death_age_cause', { age: death.age, cause })}`,
      extraHtml: `<div class="ref-death">${stats}${legacy}<p class="ref-death-next">${esc(next + ins)}</p>${kids.length > 0 ? `<p class="ref-death-pick"><b>${T('ref_death_pick')}</b></p>` : ''}</div>`,
      dismissable: false,
      options,
    }
  }

  private specFor(ev: GameEvent): DecisionSpec | null {
    const s = this.state
    switch (ev.type) {
      case 'crisis_started': {
        if (!s.activeCrisis || s.activeCrisis.resolved || s.activeCrisis.crisisId !== ev.crisisId) return null
        const def = crisisDef(ev.crisisId)
        return {
          emoji: def.emoji,
          title: crisisTitle(def),
          body: crisisDesc(def),
          dismissable: false,
          staleNotice: () => ({ title: crisisTitle(def), body: T('ref_dec_expired_crisis') }),
          options: def.choices.map((choice) => ({
            label: crisisChoiceLabel(def.id, choice),
            sub: crisisChoiceDesc(def.id, choice),
            ...this.crisisCost(def.id, choice.id),
            resolve: () => {
              const live = s.activeCrisis
              if (!live || live.resolved || live.crisisId !== ev.crisisId) return false
              const liveDef = crisisDef(live.crisisId)
              if (!liveDef.choices.some(candidate => candidate.id === choice.id)) return false
              return s.resolveCrisis(choice.id)
            },
          })),
        }
      }
      case 'life_event_triggered': {
        const def = ev.eventDef
        if (!this.isLatestLifeEventUnresolved(def.id)) return null
        return {
          emoji: def.emoji,
          title: lifeEventTitle(def),
          body: lifeEventDesc(def),
          dismissable: false,
          options: def.choices.map((c) => ({
            label: `${c.emoji} ${lifeChoiceLabel(def.id, c)}`,
            sub: this.lifePreview(c),
            ...(c.moneyDelta < 0 ? this.priced(-c.moneyDelta) : {}),
            resolve: () => {
              const choice = def.choices.find((candidate) => candidate.id === c.id)
              if (!choice || !this.isLatestLifeEventUnresolved(def.id)) return false
              s.resolveLifeEventChoice(def.id, choice.id)
              return true
            },
          })),
        }
      }
      case 'marriage_crisis': {
        const renderedSpouseId = s.dynasty.spouseId
        if (!renderedSpouseId || !s.pendingDecisions.some(d => d.type === 'marriage_crisis' && d.spouseId === renderedSpouseId)) return null
        const canResolveRenderedMarriage = (): boolean =>
          s.dynasty.spouseId === renderedSpouseId
          && s.pendingDecisions.some(
            decision =>
              decision.type === 'marriage_crisis'
              && decision.spouseId === renderedSpouseId,
          )
        const name = s.dynasty.spouseName ?? i18n.t('ref_marriage_crisis_spouse_fallback')
        return {
          emoji: '💔',
          title: i18n.t('ref_marriage_crisis_title'),
          body: fmt('ref_marriage_crisis_body', { name }),
          dismissable: false,
          options: [
            {
              label: i18n.t('ref_marriage_crisis_gift_label'),
              sub: F('ref_marriage_crisis_gift_sub', { amount: fmtMoney(s.marriageCrisisCost()) }),
              ...this.priced(s.marriageCrisisCost()),
              resolve: () => {
                if (!canResolveRenderedMarriage()) return false
                if (!s.canAfford(s.marriageCrisisCost())) return false
                s.resolveMarriageCrisis(true)
                return true
              },
            },
            {
              label: i18n.t('ref_marriage_crisis_time_label'),
              sub: i18n.t('ref_marriage_crisis_time_sub'),
              resolve: () => {
                if (!canResolveRenderedMarriage()) return false
                s.resolveMarriageCrisis(false)
                return true
              },
            },
          ],
        }
      }
      case 'annual_summary': {
        const decision = { type: 'annual_summary' as const, year: ev.year }
        if (!this.pendingFocusDecisionExists(decision)) return null
        return {
          emoji: '📅',
          title: fmt('ref_annual_title', { year: ev.year }),
          body: fmt('ref_annual_body', { age: ev.playerAge, biz: ev.businessCount, income: fmtMoney(ev.incomePerDay) }),
          dismissable: false,
          options: this.focusOptions(decision),
        }
      }
      case 'age_milestone': {
        const decision = { type: 'age_milestone' as const, age: ev.age }
        if (!this.pendingFocusDecisionExists(decision)) return null
        return {
          emoji: '🎂',
          title: `${ev.age} ${i18n.t('ref_age_suffix')}`,
          body: ev.question,
          dismissable: false,
          options: this.focusOptions(decision),
        }
      }
      case 'rival_event': {
        const e = s.activeRivalEvents.find((event) => event.id === ev.event.id)
        if (!e || e.expiresAtDay <= this.currentGameDay()) return null
        return {
          emoji: '⚔️',
          title: e.rivalName,
          body: `${e.headline} — ${e.description}<br><b>${i18n.t('ref_rival_risk_label')}</b> ${fmt('ref_rival_rep_damage', { amount: e.reputationDamage })} · ${fmtMoney(e.moneyDamage)}`,
          dismissable: false,
          staleNotice: () => ({
            title: e.rivalName,
            body: F('ref_dec_expired_rival', { rival: e.rivalName, rep: e.reputationDamage, money: fmtMoney(e.moneyDamage) }),
          }),
          options: e.responses.map((r) => ({
            label: `${r.emoji} ${r.label}`,
            sub: this.rivalSub(e, r),
            ...(r.cost > 0 ? this.priced(r.cost) : {}),
            resolve: () => {
              const live = s.activeRivalEvents.find((event) => event.id === e.id)
              if (!live || live.expiresAtDay <= this.currentGameDay()) return false
              if (!live.responses.some((response) => response.id === r.id)) return false
              return s.resolveRivalEvent(live.id, r.id)
            },
          })),
        }
      }
    }
    return null
  }
  private showActionable(ev: GameEvent, meta: EventPacingMeta): void {
    if (ev.type !== 'undo_available') return
    const u = this.state.pendingUndo
    if (!u || u.id !== ev.undoId || Date.now() > u.expiresAt) return
    if (this.undoBannerKey === meta.dedupeKey && this.undoBanner) return
    const day = this.currentGameDay()
    if (!canConsumePacedEvent(this.state.eventPacing, meta, day)) return
    consumePacedEvent(this.state.eventPacing, meta, day)
    this.renderUndoBanner(ev, meta.dedupeKey)
  }

  private renderUndoBanner(ev: Extract<GameEvent, { type: 'undo_available' }>, key: string): void {
    this.clearUndoBanner()
    const banner = document.createElement('div')
    banner.className = 'ref-rival-offer-banner ref-undo-banner'
    banner.style.position = 'fixed'
    banner.style.left = '50%'
    banner.style.bottom = 'calc(78px + env(safe-area-inset-bottom))'
    banner.style.width = 'min(420px, calc(100vw - 28px))'
    banner.style.margin = '0'
    banner.style.transform = 'translateX(-50%)'
    banner.style.zIndex = '3200'
    banner.innerHTML = `
      <div class="ref-rival-offer-banner__head">↩️ ${i18n.t('ref_undo_modal_title')}</div>
      <div class="ref-rival-offer-banner__msg">${ev.label}</div>
      <div class="ref-rival-offer-banner__actions">
        <button class="ref-world-btn" type="button" data-action="undo_exec">${fmt('ref_undo_confirm_label', { cost: fmtMoney(ev.cost) })}</button>
        <button class="ref-world-btn danger" type="button" data-action="undo_dismiss">${i18n.t('ref_undo_dismiss_label')}</button>
      </div>`
    banner.querySelector<HTMLButtonElement>('[data-action="undo_exec"]')?.addEventListener('click', () => {
      const pending = this.state.pendingUndo
      if (!pending || pending.id !== ev.undoId || Date.now() > pending.expiresAt) {
        this.clearUndoBanner()
        return
      }
      const ok = this.state.executeUndo()
      if (ok) {
        this.onResolved()
        refToast(fmt('ref_undo_confirm_label', { cost: fmtMoney(ev.cost) }), 'ok')
        this.clearUndoBanner()
      } else {
        refToast(i18n.t('ref_action_failed'), 'err')
      }
    })
    banner.querySelector<HTMLButtonElement>('[data-action="undo_dismiss"]')?.addEventListener('click', () => {
      const pending = this.state.pendingUndo
      if (!pending || pending.id !== ev.undoId || Date.now() > pending.expiresAt) {
        this.clearUndoBanner()
        return
      }
      this.state.dismissUndo()
      this.onResolved()
      this.clearUndoBanner()
    })
    this.undoBanner = banner
    this.undoBannerKey = key
    document.body.appendChild(banner)
    const ttl = Math.max(0, (this.state.pendingUndo?.expiresAt ?? Date.now()) - Date.now())
    this.undoBannerTimer = setTimeout(() => this.clearUndoBanner(), ttl)
  }

  private clearUndoBanner(): void {
    if (this.undoBannerTimer !== null) {
      clearTimeout(this.undoBannerTimer)
      this.undoBannerTimer = null
    }
    this.undoBanner?.remove()
    this.undoBanner = null
    this.undoBannerKey = null
  }
  private render(spec: DecisionSpec, key: string, item: QueuedDecision): void {
    const overlay = document.createElement('div')
    overlay.className = 'ref-decision-overlay is-locked'
    overlay.style.setProperty('--r-lock-ms', `${DECISION_INPUT_LOCK_MS}ms`)
    this.decisionBusy = false
    this.decisionInputLockedUntilMs = this.now() + DECISION_INPUT_LOCK_MS
    overlay.innerHTML = `
      <div class="ref-decision-card" role="dialog" aria-modal="true">
        ${spec.dismissable ? `<button class="ref-decision-close" type="button" aria-label="${i18n.t('ref_decision_close')}">✕</button>` : ''}
        <div class="ref-decision-emoji">${spec.emoji}</div>
        <h2 class="ref-decision-title">${spec.title}</h2>
        <p class="ref-decision-body">${spec.body}</p>
        ${spec.extraHtml ?? ''}
        <p class="ref-decision-note" hidden></p>
        <div class="ref-decision-options"></div>
        <p class="ref-decision-error" role="alert" hidden></p>
        <button class="ref-decision-later" type="button" hidden>${T('ref_dec_later')}</button>
      </div>
    `
    // Arka plandaki sayfaya dokunuş/scroll sızmasın diye overlay olayları yutar.
    // AMA butonlara gelen dokunuşta preventDefault ÇAĞRILMAZ: touchstart'ta
    // preventDefault tarayıcıya "bu dokunuşu yok say" demektir ve o dokunuştan
    // click ÜRETİLMEZ (dokunmatikte karar pencereleri yanıt vermiyordu).
    for (const type of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click'] as const) {
      overlay.addEventListener(type, (ev) => {
        if ((ev.target as HTMLElement | null)?.closest('button')) {
          ev.stopPropagation()
          return
        }
        ev.preventDefault()
        ev.stopPropagation()
      })
    }
    const errEl = overlay.querySelector<HTMLElement>('.ref-decision-error')!
    const laterBtn = overlay.querySelector<HTMLButtonElement>('.ref-decision-later')!
    const optWrap = overlay.querySelector('.ref-decision-options')!
    spec.options.forEach((opt) => {
      const b = document.createElement('button')
      b.className = 'ref-decision-opt'
      b.type = 'button'
      b.disabled = true
      const price = opt.price && opt.price > 0 ? `<span class="ref-decision-opt__price">−${fmtMoney(opt.price)}</span>` : ''
      b.innerHTML = `<span class="ref-decision-opt__row"><span>${opt.label}</span>${price}</span>${opt.sub ? `<span class="ref-decision-opt__sub">${opt.sub}</span>` : ''}<span class="ref-decision-opt__why" hidden></span>`
      b.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        if (this.decisionBusy || this.now() < this.decisionInputLockedUntilMs) return
        this.decisionBusy = true
        this.setDecisionOptionsDisabled(true)
        let ok = false
        try {
          ok = opt.resolve()
        } catch (err) {
          console.error('Ref decision resolve failed:', err)
        }
        if (ok) {
          this.onResolved()
          this.close(true)
          return
        }
        // Başarısız: sessizce kalma — nedenini kartın İÇİNDE göster (toast overlay altında kalır),
        // karar hâlâ geçerliyse seçenekleri aç ve "Sonra karar ver" çıkışını ver.
        this.decisionBusy = false
        errEl.textContent = opt.blocked?.() ?? T('ref_dec_unavailable')
        errEl.hidden = false
        laterBtn.hidden = false
        this.revalidate()
        if (this.overlay === overlay) this.setDecisionOptionsDisabled(false, true)
      })
      optWrap.appendChild(b)
    })
    laterBtn.addEventListener('click', (ev) => {
      ev.preventDefault()
      ev.stopPropagation()
      this.close(false)
    })
    overlay.querySelector('.ref-decision-close')?.addEventListener('click', (ev) => {
      ev.preventDefault()
      ev.stopPropagation()
      if (this.decisionBusy || this.now() < this.decisionInputLockedUntilMs) return
      this.close(false)
    })
    this.currentDecisionKey = key
    this.currentItem = item
    this.currentSpec = spec
    this.overlay = overlay
    document.body.appendChild(overlay)
    this.decisionUnlockTimer = setTimeout(() => {
      this.decisionUnlockTimer = null
      if (!this.overlay || this.decisionBusy) return
      this.overlay.classList.remove('is-locked')
      this.setDecisionOptionsDisabled(false, true)
    }, DECISION_INPUT_LOCK_MS)
    this.watchdogTimer = setInterval(() => this.revalidate(), DECISION_WATCHDOG_MS)
  }

  /**
   * Güvenlik ağı: açık modalın kararı motorda artık yoksa (süre doldu, başka yerden çözüldü)
   * modal asla açık kalmaz; sonuç açıklanır. Yaşayan kararda seçenek durumlarını (para yetiyor mu)
   * canlı günceller.
   */
  private revalidate(): void {
    const item = this.currentItem
    if (!this.overlay || !item || this.decisionBusy || this.destroyed) return
    const spec = item.bypass ? this.deathSpec() : this.specFor(item.ev)
    if (!spec) {
      const note = this.currentSpec?.staleNotice?.() ?? null
      this.close(true)
      if (note) showNotice({ key: `stale:${item.key}`, emoji: '⌛', title: note.title, body: note.body, tone: 'warn' })
      return
    }
    if (this.overlay.classList.contains('is-locked')) return
    this.applyOptionStates(spec)
  }

  /** Para yetmeyen seçenekleri nedeniyle kapat; HİÇBİR seçenek karşılanamıyorsa kilitleme (çıkışsız kalma). */
  private applyOptionStates(spec: DecisionSpec): void {
    if (!this.overlay) return
    const reasons = spec.options.map((o) => o.blocked?.() ?? null)
    const allBlocked = reasons.length > 0 && reasons.every((r) => r !== null)
    const btns = this.overlay.querySelectorAll<HTMLButtonElement>('.ref-decision-opt')
    btns.forEach((btn, i) => {
      const reason = allBlocked ? null : reasons[i]
      const why = btn.querySelector<HTMLElement>('.ref-decision-opt__why')
      btn.disabled = reason !== null
      btn.classList.toggle('is-blocked', reason !== null)
      if (why) {
        why.textContent = reason ?? ''
        why.hidden = reason === null
      }
    })
    const note = this.overlay.querySelector<HTMLElement>('.ref-decision-note')
    if (note) {
      note.textContent = allBlocked ? T('ref_dec_none_affordable') : ''
      note.hidden = !allBlocked
    }
  }

  private close(syncPersistent: boolean): void {
    if (this.decisionUnlockTimer !== null) {
      clearTimeout(this.decisionUnlockTimer)
      this.decisionUnlockTimer = null
    }
    if (this.watchdogTimer !== null) {
      clearInterval(this.watchdogTimer)
      this.watchdogTimer = null
    }
    this.overlay?.remove()
    this.overlay = null
    this.currentItem = null
    this.currentSpec = null
    this.currentDecisionKey = null
    this.decisionBusy = false
    this.decisionInputLockedUntilMs = 0
    this.lastDecisionClosedAtMs = this.now()
    if (syncPersistent) this.syncPersistentDecisions()
    this.drainToastQueue()
    this.pump()
  }

  private setDecisionOptionsDisabled(disabled: boolean, reapply = false): void {
    this.overlay?.querySelectorAll<HTMLButtonElement>('.ref-decision-opt, .ref-decision-close')
      .forEach((btn) => { btn.disabled = disabled })
    if (reapply && !disabled && this.currentItem) {
      const spec = this.currentItem.bypass ? this.deathSpec() : this.specFor(this.currentItem.ev)
      if (spec) this.applyOptionStates(spec)
    }
  }

  destroy(): void {
    this.destroyed = true
    if (this.toastDrainTimer !== null) {
      clearTimeout(this.toastDrainTimer)
      this.toastDrainTimer = null
    }
    if (this.decisionUnlockTimer !== null) {
      clearTimeout(this.decisionUnlockTimer)
      this.decisionUnlockTimer = null
    }
    this.clearUndoBanner()
    if (this.watchdogTimer !== null) {
      clearInterval(this.watchdogTimer)
      this.watchdogTimer = null
    }
    this.overlay?.remove()
    this.overlay = null
    this.currentDecisionKey = null
    this.queue = []
    this.queuedDecisionKeys.clear()
    this.toastQueue = []
    this.queuedToastKeys.clear()
  }
}
