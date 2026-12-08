import type { GameState, GameEvent } from '../../game/GameState'
import { crisisDef, crisisTitle, crisisDesc, crisisChoiceLabel, crisisChoiceDesc } from '../../game/CrisisEvents'
import { LIFE_EVENTS, lifeEventTitle, lifeEventDesc, lifeChoiceLabel } from '../../game/LifeEvents'
import type { LifeEventChoice, LifeEventId } from '../../game/LifeEvents'
import { gameDay } from '../../game/GameClock'
import {
  canConsumePacedEvent,
  consumePacedEvent,
  createRuntimeToastPacingState,
  EVENT_TOAST_DEDUPE_MS,
  EVENT_TOAST_MIN_INTERVAL_MS,
  getEventPacingMeta,
  type EventPacingMeta,
} from '../../game/EventPacing'
import { fmtMoney, refToast, notePendingAchievement } from './refShared'
import './pages/decision.css'
import { i18n, fmt } from '../../i18n'
import { diseaseDef, diseaseName } from '../../game/Diseases'
import type { Translations } from '../../i18n/keys'
import { showNotice } from './extras/lifecycle'
import { artImg, artCover, hasArt } from './refArt'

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
  /** Üst kapak görseli (paket kimliği); varsa emoji yerine kapak şeridi gösterilir (görsel yoksa emoji kalır). */
  cover?: { group: string; id: string }
  /** Emoji yerine geçen hazır HTML (ör. ölüm nedeni ikonu); güvenilir HTML. */
  emojiHtml?: string
  /** Karar motorda artık yoksa (süre doldu) oyuncuya açıklanacak sonuç. */
  staleNotice?: () => { title: string; body: string } | null
  /** Seçeneklerin üstünde gösterilen ek HTML (kaçışlanmış metinle). */
  extraHtml?: string
  emoji: string
  title: string
  body: string
  options: DecisionOption[]
  /** Sonuç satırı + feed kaydı kategorisi (V4 LS-04). Kriz kendi sonuç bildirimini zaten gösterir → false. */
  reportsOutcome?: boolean
  gazette?: 'player' | 'rival' | 'crisis'
  /** Seçenek KÜMESİNİN kimliği: açıkken değişirse (ör. varis listesi) kart yeni seçeneklerle yeniden kurulur. */
  sig?: string
  /** Kart açıkken canlı güncellenen düz metin (ör. mirassız devir bedeli nakitle değişir). */
  liveText?: { sel: string; text: string }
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
  /** Oyuncu bir şerit/liste satırına dokunarak açtı: gezinme koruması (NAV_OPEN_GUARD_MS) bunu bekletmez. */
  userOpen?: boolean
  /** Sıraya girdiği an (ms): tempo kapıları en çok DECISION_MAX_WAIT_MS bekletir. */
  queuedAt: number
}

const T = (key: string): string => i18n.t(key as keyof Translations)
const F = (key: string, params: Record<string, string | number>): string => fmt(key as keyof Translations, params)
const esc = (v: string): string => v.replace(/[&<>"']/g, (c) => (
  c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;'
))

/** HTML içeren etiketi düz metne çevirir (bildirim metni textContent ile basılır). */
const plainText = (html: string): string => {
  const d = document.createElement('div')
  d.innerHTML = html
  return (d.textContent ?? '').trim()
}

/** Etiketin sonundaki "— ₺1,2K" / "— −₺200K" biçimli bedel parçasını söker (bedel artık rozetten okunur). */
const stripTrailingPrice = (label: string): string =>
  label.replace(/\s*[—–-]\s*[−-]?\s*₺[\d.,]+\s*[KMBkmb]?\s*$/u, '').trim()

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
/**
 * ENG-09: hiçbir karar oyuncu görmeden sonuçlanmaz. Kararlar kendiliğinden açılır (bekleyen karar sayfanın
 * üstüne, tek tek sıraya girerek açılır); bir açık sheet/onay/ödül kartı varken ise kapanana kadar bekler.
 */
const DECISION_INPUT_LOCK_MS = 700
const DECISION_WATCHDOG_MS = 700
/** V4 LS-03: "Sonra karar ver" ile ertelenen karar bu kadar süre sonra kendiliğinden geri gelir. */
const DECISION_PARK_MS = 90_000
/** Her dokunuştan sonra ~1.5 sn içinde hiçbir karar modalı açılmaz (oyuncu ne yaptığını görsün). */
const NAV_OPEN_GUARD_MS = 1500
/** Açılamayan (başka modal açık / gezinme koruması) karar için yeniden deneme aralığı. */
const DECISION_RETRY_MS = 1000
/** Bu seçicilerden biri görünürse başka bir katman açıktır: karar modalı onun üstüne binmez. */
const OTHER_MODAL_SELECTOR = [
  '.ref-trade-overlay', '.ref-ach-detail-scrim', '.ref-opps__scrim:not([hidden])', '.ref-reward-overlay',
  '.ref-tabconflict', '.ref-reset-modal-overlay', '.onboarding-overlay', '.ref-shell.ref-detail',
].join(', ')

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
  /** Süresi dolabilen rakip saldırısının "yanıtsız bırakılırsa" sonucu (olay motordan silinince oyuncuya anlatılır). */
  private rivalIgnoreSnapshot = new Map<string, { rep: number; money: number; name: string }>()
  private decisionUnlockTimer: ReturnType<typeof setTimeout> | null = null
  private decisionInputLockedUntilMs = 0
  private decisionBusy = false
  private destroyed = false
  private restoring = false
  private currentItem: QueuedDecision | null = null
  private currentSpec: DecisionSpec | null = null
  private watchdogTimer: ReturnType<typeof setInterval> | null = null
  /** Ertelenen kararlar: dedupeKey → yeniden sorulacağı an (ms). */
  private parkedUntil = new Map<string, number>()
  private parkTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  /** Son gezinme dokunuşu (alt sekme / sayfa geçişi): bu andan NAV_OPEN_GUARD_MS sonrasına kadar karar açılmaz. */
  private lastNavTapAt = Number.NEGATIVE_INFINITY
  /** Seçimin hemen ardından motorun yaydığı şans sonucu başlığı (sonuç satırına eklenir). */
  private pendingRiskHeadline: string | null = null

  constructor(state: GameState, onResolved: () => void, opts: RefDecisionGateOptions = {}) {
    this.state = state
    this.onResolved = onResolved
    this.canShowDecision = opts.canShowDecision ?? (() => true)
    this.now = opts.now ?? (() => Date.now())
    document.addEventListener('pointerdown', this.onDocPointerDown, true)
    document.addEventListener('ref-nav', this.onNavEvent)
    document.addEventListener('ref-decide', this.onDecideEvent)
  }

  /** Yaşam sayfasındaki "Karara bak" düğmesi: bekleyen aile kararını hemen (pacing'siz) yeniden açar. */
  private readonly onDecideEvent = (e: Event): void => {
    const kind = (e as CustomEvent<{ kind?: unknown }>).detail?.kind
    if (kind === 'annual_summary' || kind === 'age_milestone' || kind === 'marriage_crisis') this.reopenPendingKind(kind)
  }

  private reopenPendingKind(kind: 'annual_summary' | 'age_milestone' | 'marriage_crisis', id?: string): boolean {
    const s = this.state
    let ev: GameEvent | null = null
    for (const pd of s.pendingDecisions) {
      if (kind === 'annual_summary' && pd.type === 'annual_summary' && (!id || id === `year:${pd.year}`)) {
        ev = { type: 'annual_summary', year: pd.year, playerAge: pd.playerAge, totalEarned: pd.totalEarned, businessCount: pd.businessCount, incomePerDay: pd.incomePerDay }
        break
      }
      if (kind === 'age_milestone' && pd.type === 'age_milestone' && (!id || id === `age:${pd.age}`)) {
        ev = { type: 'age_milestone', age: pd.age, question: pd.question }
        break
      }
      if (kind === 'marriage_crisis' && pd.type === 'marriage_crisis' && s.dynasty.spouseId && pd.spouseId === s.dynasty.spouseId) {
        ev = { type: 'marriage_crisis' }
        break
      }
    }
    if (!ev) return false
    this.reopenNow(ev, getEventPacingMeta(ev))
    return true
  }

  /**
   * Yapılacaklar satırı (oyuncu dokunuşu): bekleyen kararı HEMEN açar, bulunduğu sayfada (sekme değişmez). Gezinme
   * koruması bu açılışı bekletmez: dokunuşun kendisi korumayı başlatmış olsa da karar gecikmeden gelir.
   * Karar artık bekleyen değilse (başka yoldan çözülmüş) false döner.
   */
  openAttentionDecision(kind: string, id: string): boolean {
    switch (kind) {
      case 'life_event': return this.reopenLifeEvent(id.replace(/^life:/, ''))
      case 'annual_summary':
      case 'age_milestone':
      case 'marriage_crisis': return this.reopenPendingKind(kind, id)
      case 'rival_event': {
        const e = this.state.activeRivalEvents.find((x) => `rival:${x.id}` === id)
        if (!e || e.expiresAtDay <= this.currentGameDay()) return false
        const ev: GameEvent = { type: 'rival_event', event: e }
        this.reopenNow(ev, getEventPacingMeta(ev))
        return true
      }
      default: return false
    }
  }

  /** UI-FIX: her dokunuş (hedef ne olursa olsun) 2 sn'lik açılış korumasını başlatır. */
  private readonly onDocPointerDown = (): void => {
    this.lastNavTapAt = this.now()
  }

  private readonly onNavEvent = (): void => { this.lastNavTapAt = this.now() }

  start(): void {
    if (this.destroyed) return
    this.lastSeenGameDay = this.currentGameDay()
    this.restoring = true
    try { this.syncPersistentDecisions() } finally { this.restoring = false }
    this.pump()
  }

  notifyExternalModalClosed(): void {
    if (this.destroyed) return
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
    if (ev.type === 'money_changed') {
      this.revalidate()
      this.refreshUndoAffordability()
    }
    if (ev.type === 'crisis_resolved') this.announceCrisisOutcome(ev)
    if (ev.type === 'player_death') { this.enqueueDeath(); return }
    if (ev.type === 'life_event_risk_outcome') this.pendingRiskHeadline = ev.headline
    if (ev.type === 'life_event_consequence') this.announceLifeConsequence(ev)
    this.routeEvent(ev)
  }

  /** Yaşam olayının GECİKMELİ sonucu (önceki seçimin etkisi): sessiz kalmaz, bir bildirim + feed kaydı. */
  private announceLifeConsequence(ev: Extract<GameEvent, { type: 'life_event_consequence' }>): void {
    const money = ev.moneyDelta === 0 ? '' : `${T('ref_dec_cash_label')} ${ev.moneyDelta > 0 ? '+' : '−'}${fmtMoney(Math.abs(ev.moneyDelta))}`
    showNotice({
      key: `lifeconsq:${ev.headline}:${this.currentGameDay()}`,
      emoji: '⏳',
      title: ev.headline,
      body: money,
      tone: ev.moneyDelta < 0 ? 'warn' : 'info',
    })
  }

  /** Kriz sonucu sessiz kalmasın: seçilen yolun ne yaptığı söylenir. */
  private announceCrisisOutcome(ev: Extract<GameEvent, { type: 'crisis_resolved' }>): void {
    if (ev.choiceId === 'timeout') return // süre dolumu staleNotice ile anlatılır
    const def = crisisDef(ev.crisisId)
    const choice = def.choices.find((c) => c.id === ev.choiceId)
    const body = ev.summary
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
    this.queue.push({ ev, key, meta: DEATH_META, sequence: -1, bypass: true, queuedAt: this.now() })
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
    // Ertelenmiş karar süresi dolana kadar yeniden sorulmaz (karar motorda bekler; bildirimden hemen açılabilir).
    const parkedTo = this.parkedUntil.get(key)
    if (parkedTo !== undefined && this.now() < parkedTo) return
    if (this.queuedDecisionKeys.has(key)) {
      // Yükleme sonrası geri gelen karar zaten başka yoldan sıraya girmişse "restored" işaretini ona ver.
      if (this.restoring) for (const q of this.queue) if (q.key === key) q.restored = true
      return
    }
    // ENG-09: sıra sınırı YOK — gecikir ama düşmez (aynı anahtar zaten tek kez girer).
    this.queue.push({ ev, key, meta, sequence: this.nextDecisionSequence++, restored: this.restoring, queuedAt: this.now() })
    this.queuedDecisionKeys.add(key)
    this.queue.sort((a, b) => a.meta.priority - b.meta.priority || a.sequence - b.sequence)
    this.pump()
  }

  private pump(): void {
    if (this.destroyed || this.overlay || this.pumping) return
    this.pumping = true
    try { this.pumpInner() } finally { this.pumping = false }
  }

  private pumpInner(): void {
    if (this.queue.length === 0) return
    const day = this.currentGameDay()
    const now = this.now()
    // V4 LS-03: gezinme dokunuşundan hemen sonra modal açılmaz; başka bir katman açıksa onun üstüne binmez.
    const sinceNav = now - this.lastNavTapAt
    if (sinceNav < NAV_OPEN_GUARD_MS && !this.queue[0]?.userOpen) { this.scheduleRetry(NAV_OPEN_GUARD_MS - sinceNav); return }
    if (this.otherModalOpen()) { this.scheduleRetry(DECISION_RETRY_MS); return }
    // Sıra öncelik sırasındadır; ilk gösterilebilir karar açılır, bekleyenler kuyrukta KALIR (düşmez).
    for (const item of [...this.queue]) {
      const spec = item.bypass ? this.deathSpec() : this.specFor(item.ev)
      if (!spec) {
        this.removeQueued(item)
        this.announceExpired(item)
        continue
      }
      if (!this.canShowDecision()) { this.scheduleRetry(DECISION_RETRY_MS); return }
      if (item.bypass || item.restored) { this.removeQueued(item); this.render(spec, item.key, item); return }
      const pacingOpts = this.decisionPacingOptions(item)
      if (canConsumePacedEvent(this.state.eventPacing, item.meta, day, pacingOpts)) consumePacedEvent(this.state.eventPacing, item.meta, day, pacingOpts)
      this.removeQueued(item)
      this.render(spec, item.key, item)
      return
    }
    // Hepsi kuralla (tempo/oturum) bekletildi: düşmez; birkaç saniye sonra yeniden denenir (oyun tick'ine bağlı kalmaz).
    if (this.queue.length > 0) this.scheduleRetry(DECISION_RETRY_MS)
  }

  private pumping = false

  private removeQueued(item: QueuedDecision): void {
    const i = this.queue.indexOf(item)
    if (i >= 0) this.queue.splice(i, 1)
    this.queuedDecisionKeys.delete(item.key)
  }

  private scheduleRetry(ms: number): void {
    if (this.retryTimer !== null || this.destroyed) return
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.pump()
    }, Math.max(50, Math.ceil(ms)))
  }

  /** Başka bir tam ekran katman (sayfa sheet'i, sandık, başarı detayı…) açık mı? Karar onun üstüne binmez. */
  private otherModalOpen(): boolean {
    if (document.body.classList.contains('ref-sheet-open')) return true
    // Yalnız GÖRÜNEN katman sayılır: gizli kalmış bir kalıntı karar kuyruğunu sonsuza dek tutmaz.
    for (const el of document.querySelectorAll<HTMLElement>(OTHER_MODAL_SELECTOR)) {
      if (el.getClientRects().length > 0) return true
    }
    return false
  }

  /** Karar seçiminden önceki durum: sonuç satırı bunun farkından üretilir. */
  private snapshot(): { money: number; rep: number; stress: number; health: number } {
    const s = this.state
    return { money: s.money, rep: s.reputation, stress: s.lifestyle.stress, health: s.health.health }
  }

  /** "−₺992 · İtibar −3 · Stres +5": yalnız değişen kalemler; hiçbiri değişmediyse "Etkisi yok". */
  private resultLine(before: { money: number; rep: number; stress: number; health: number }): { text: string; bad: boolean; good: boolean } {
    const after = this.snapshot()
    const parts: string[] = []
    let bad = false
    let good = false
    // Her kalem için oyuncu açısından iyi/kötü yön: para, itibar, sağlık yukarı = iyi; stres yukarı = kötü.
    const judge = (dir: number, positiveIsGood: boolean): void => {
      if (dir === 0) return
      const isGood = (dir > 0) === positiveIsGood
      if (isGood) good = true; else bad = true
    }
    const dm = Math.round(after.money - before.money)
    if (dm !== 0) { parts.push(`${dm > 0 ? '+' : '−'}${fmtMoney(Math.abs(dm))}`); judge(dm, true) }
    const dr = Math.round(after.rep - before.rep)
    if (dr !== 0) { parts.push(`${i18n.t('ref_preview_rep')} ${dr > 0 ? '+' : '−'}${Math.abs(dr)}`); judge(dr, true) }
    const ds = Math.round(after.stress - before.stress)
    if (ds !== 0) { parts.push(`${i18n.t('ref_preview_stress')} ${ds > 0 ? '+' : '−'}${Math.abs(ds)}`); judge(ds, false) }
    const dh = Math.round(after.health - before.health)
    if (dh !== 0) { parts.push(`${i18n.t('ref_preview_health')} ${dh > 0 ? '+' : '−'}${Math.abs(dh)}`); judge(dh, true) }
    return { text: parts.length ? parts.join(' · ') : T('ref_dec_result_none'), bad, good }
  }

  /**
   * Seçim sonrası sonuç (V4 LS-04): bildirim satırı + gazete kaydı. Motor bu seçim için zaten gazete yazdıysa
   * (kriz, rakip, varis…) ikinci kayıt eklenmez; yalnız bildirim gösterilir.
   */
  private reportOutcome(spec: DecisionSpec, optionLabel: string, before: { money: number; rep: number; stress: number; health: number }, gazetteBefore: string): void {
    if (spec.reportsOutcome === false) return
    const res = this.resultLine(before)
    const risk = this.pendingRiskHeadline
    this.pendingRiskHeadline = null
    const label = plainText(optionLabel)
    // Sayısal değişim yoksa ama motor bir gazete satırı yazdıysa (ör. yıllık odak: gelir çarpanı) "Etkisi yok" yerine o yazılır.
    const newHeadline = this.state.latestGazetteHeadlines(1)[0]?.headline ?? ''
    const useHeadline = res.text === T('ref_dec_result_none') && newHeadline !== gazetteBefore && newHeadline !== ''
    const body = useHeadline
      ? (risk ? `${newHeadline}\n${risk}` : newHeadline)
      : (risk ? `${label} — ${res.text}\n${risk}` : `${label} — ${res.text}`)
    showNotice({
      key: `decision-result:${spec.title}:${this.now()}`,
      emoji: spec.emoji,
      title: spec.title,
      body,
      tone: res.bad ? 'warn' : res.good ? 'good' : 'info',
    })
    const latest = this.state.latestGazetteHeadlines(1)[0]?.headline ?? ''
    if (latest === gazetteBefore) {
      this.state.addGazette(`${spec.emoji} ${spec.title}: ${body.replace(/\n/g, ' ')}`, spec.gazette ?? 'player')
    }
  }

  /**
   * "Sonra karar ver": karar motorda kalır, bu kadar süre sonra yeniden sorulur; hemen açmak için bildirim düğmesi.
   * Ölüm kararı ertelenemez (çağıran kontrol eder).
   */
  private postpone(item: QueuedDecision, spec: DecisionSpec): void {
    this.parkedUntil.set(item.key, this.now() + DECISION_PARK_MS)
    this.clearParkTimer(item.key)
    this.parkTimers.set(item.key, setTimeout(() => this.unpark(item), DECISION_PARK_MS))
    this.close(false)
    showNotice({
      key: `parked:${item.key}`,
      emoji: spec.emoji,
      title: spec.title,
      body: T('ref_dec_parked_body'),
      tone: 'info',
      // Ertelenen karar bildirimden hemen açılabilsin diye uzun kalır (varsayılan ~7 sn çok kısa).
      autoMs: 20000,
      action: { label: T('ref_dec_parked_now'), run: () => { this.reopenNow(item.ev, item.meta); return true } },
    })
  }

  /** Ertelenen karar süresi dolunca kendiliğinden yeniden sıraya girer (şeritte zaten görünüyordu). */
  private unpark(item: QueuedDecision): void {
    this.parkTimers.delete(item.key)
    if (this.destroyed) return
    this.parkedUntil.delete(item.key)
    this.enqueueDecision(item.ev, item.meta)
  }

  private clearParkTimer(key: string): void {
    const t = this.parkTimers.get(key)
    if (t !== undefined) clearTimeout(t)
    this.parkTimers.delete(key)
  }

  /**
   * Şerit "Git" (life_event): bekleyen yaşam olayının seçim modalını hemen yeniden açar (ertelenmiş olsa da).
   * Olay artık bekleyen değilse (seçim yapılmış) false döner.
   */
  reopenLifeEvent(eventId: string): boolean {
    const def = LIFE_EVENTS.find((e) => e.id === eventId)
    if (!def || !this.isLatestLifeEventUnresolved(def.id)) return false
    const ev: GameEvent = { type: 'life_event_triggered', eventDef: def }
    this.reopenNow(ev, getEventPacingMeta(ev))
    return true
  }

  /** Ertelenmiş bir kararı hemen (pacing'siz) yeniden açar. */
  private reopenNow(ev: GameEvent, meta: EventPacingMeta): void {
    const key = meta.dedupeKey
    this.parkedUntil.delete(key)
    if (this.currentDecisionKey === key) return
    let item = this.queue.find((q) => q.key === key)
    if (!item) {
      item = { ev, key, meta, sequence: this.nextDecisionSequence++, restored: true, queuedAt: this.now() }
      this.queue.push(item)
      this.queuedDecisionKeys.add(key)
    }
    // Oyuncunun kendi isteği: kuyruğun başına geçer ve gezinme korumasına takılmaz (dokunuş no-op olmasın).
    // Zaten sıradaki öğe de "geri yüklenmiş" sayılır: tempo kuralı onu bekletmez, dokunuş hemen açar.
    item.restored = true
    item.userOpen = true
    this.queue.splice(this.queue.indexOf(item), 1)
    this.queue.unshift(item)
    this.pump()
  }

  /** Süre dolduğu için artık yaşamayan karar: sonucu oyuncuya söylenmeden kaybolmaz. */
  private announceExpired(item: QueuedDecision): void {
    const ev = item.ev
    if (ev.type === 'crisis_started') {
      const live = this.state.activeCrisis
      if (live && !live.resolved) return
      const def = crisisDef(ev.crisisId)
      showNotice({ key: `stale:${item.key}`, emoji: '⌛', title: crisisTitle(def), body: T('ref_dec_expired_crisis'), tone: 'warn' })
    } else if (ev.type === 'rival_event') {
      if (this.currentGameDay() < ev.event.expiresAtDay) return // süre dolmadan başka yoldan çözüldü
      const snap = this.rivalIgnoreSnapshot.get(ev.event.id)
      this.rivalIgnoreSnapshot.delete(ev.event.id)
      const name = snap?.name ?? ev.event.rivalName
      showNotice({
        key: `stale:${item.key}`, emoji: '⌛', title: name,
        body: F('ref_dec_expired_rival', { rival: name, rep: Math.round(snap?.rep ?? ev.event.reputationDamage), money: fmtMoney(snap?.money ?? 0) }),
        tone: 'warn',
      })
    }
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
        // Başarılar ayrı kuyruğa girmez: eylem sonucuna eklenir ya da kendi (toplu, dokunulabilir) satırında çıkar.
        notePendingAchievement(ev.def, ev.payout)
        return null
      case 'milestone_reached':
        // UI-FIX 5: tutar bir kazanç eşiğidir (toplam kazanç); para gibi okunmasın diye adı yazılır.
        return { msg: fmt('v4_toast_milestone_fmt', { amount: fmtMoney(ev.amount) }), kind: 'ok', key: meta.dedupeKey, meta, sequence: this.nextToastSequence++ }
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
      // Taşmada en düşük öncelikli bildirim düşer (başarılar bu kuyrukta değil).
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
      // Bildirimler aralık/ritim kuralına tabi (başarılar bu kuyrukta değil: onlar hiç düşmez).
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
  /**
   * Yaşam olayı seçeneğinin GERÇEK etkisi (V4 LS-02/LS-04): motorun lifeEventChoiceEffect'i — tahsil edilecek
   * nakit (%40 üst sınırı uygulanmış), itibar, stres (beceri çarpanlı), sağlık. Bedel ve metin aynı kaynaktan.
   */
  private lifePreview(eventId: LifeEventId, c: LifeEventChoice): { sub: string; cash: number } {
    const eff = this.state.lifeEventChoiceEffect(eventId, c.id)
    const cash = eff ? eff.moneyDelta : c.moneyDelta
    const parts: string[] = []
    if (cash) parts.push(`${cash > 0 ? '+' : '−'}${fmtMoney(Math.abs(cash))}`)
    const rep = eff ? eff.reputationDelta : c.reputationDelta
    if (rep) parts.push(`${i18n.t('ref_preview_rep')} ${rep > 0 ? '+' : '−'}${Math.abs(rep)}`)
    const stress = eff ? eff.stressDelta : c.stressDelta
    if (stress) parts.push(`${i18n.t('ref_preview_stress')} ${stress > 0 ? '+' : '−'}${Math.abs(Math.round(stress * 10) / 10)}`)
    const health = eff ? eff.healthDelta : (c.healthDelta ?? 0)
    if (health) parts.push(`${i18n.t('ref_preview_health')} ${health > 0 ? '+' : '−'}${Math.abs(health)}`)
    if (eff?.moneyCapped) parts.push(`⚠ ${T('ref_dec_capped_note')}`)
    // Zarlı seçenek: şans ve iki olası sonuç da kartta yazılır (eskiden yalnız sabit kısım yazıyordu).
    let riskLine = ''
    if (eff?.risk) {
      const side = (money: number, repD: number): string => {
        const bits: string[] = []
        if (money) bits.push(`${money > 0 ? '+' : '−'}${fmtMoney(Math.abs(money))}`)
        if (repD) bits.push(`${i18n.t('ref_preview_rep')} ${repD > 0 ? '+' : '−'}${Math.abs(repD)}`)
        return bits.length ? bits.join(' · ') : T('fl2_dec_risk_nothing')
      }
      riskLine = `<br>${F('fl2_dec_risk_fmt', { chance: Math.round(eff.risk.chance * 100), win: side(eff.risk.winMoney, eff.risk.winRep), lose: side(eff.risk.lossMoney, eff.risk.lossRep) })}`
    }
    return { sub: parts.join(' · ') + riskLine, cash }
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

  /** Kriz seçeneğinin bedeli: motorun crisisChoiceCost'u (resolveCrisis aynı değeri tahsil eder). */
  private crisisCost(crisisId: string, choiceId: string): Pick<DecisionOption, 'price' | 'blocked'> {
    const cost = this.state.crisisChoiceCost(crisisId, choiceId)
    return Number.isFinite(cost) && cost > 0 ? this.priced(cost) : {}
  }

  /**
   * Rakip yanıtının sonucu motordan okunur (`rivalEventOutcome`): ücretli yanıt saldırı zararını ÜSTLENİR
   * (yalnız yanıt bedeli ödenir), ücretsiz yanıt ("yok say") süre dolumuyla aynıdır.
   */
  private rivalSub(e: { id: string }, r: { id: string }): string {
    const out = this.state.rivalEventOutcome(e.id, r.id)
    if (!out) return ''
    const parts: string[] = []
    if (out.waivesDamage) parts.push(F('ref_dec_rival_paid', { cost: fmtMoney(out.cost) }))
    else if (out.moneyDamage > 0) parts.push(F('ref_dec_rival_free_damage', { damage: fmtMoney(out.moneyDamage) }))
    else parts.push(T('ref_dec_free'))
    const rep = Math.round(out.reputationDelta - out.reputationDamage)
    if (rep !== 0) parts.push(`${i18n.t('ref_preview_rep')} ${rep > 0 ? '+' : '−'}${Math.abs(rep)}`)
    return parts.join(' · ')
  }

  /** Karar kartındaki risk satırı: yanıtsız bırakırsan ne olur (motorun `null` yanıt sonucu), sıfır kalemler gösterilmez. */
  private rivalRiskHtml(eventId: string): string {
    const out = this.state.rivalEventOutcome(eventId, null)
    if (!out) return ''
    const parts: string[] = []
    const rep = Math.round(out.reputationDamage)
    if (rep > 0) parts.push(fmt('ref_rival_rep_damage', { amount: rep }))
    if (out.moneyDamage > 0) parts.push(fmtMoney(out.moneyDamage))
    return parts.length ? `<br><b>${i18n.t('ref_rival_risk_label')}</b> ${parts.join(' · ')}` : ''
  }

  /** Ölüm ekranı: ne oldu, ne miras kalıyor / ne kaybediliyor, varis seçimi — sayılar motorun `deathSummary()` / `successionCandidates()` çıktısından. */
  private deathSpec(): DecisionSpec | null {
    const s = this.state
    const death = s.dynasty.pendingDeath
    if (!death) return null
    const sum = s.deathSummary()
    const rec = s.baronHistory?.[0]
    const name = esc(rec?.name || s.playerName || T('ref_death_baron_fallback'))
    const cause = esc(rec ? `${rec.causeEmoji} ${rec.causeLabel}` : death.message)
    const kids = s.successionCandidates()
    const gen = sum.generation
    const firms = Object.values(s.producers).reduce((a, b) => a + (b ?? 0), 0)
    const penalty = sum.heirlessPenalty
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
    const next = sum.canSucceed
      ? F('ref_death_next_heir', { firms, cash: fmtMoney(s.money), gen, next: gen + 1, age: sum.restartAge })
      : F('ref_death_next_noheir_age', { penalty: fmtMoney(penalty), age: sum.restartAge })
    const ins = sum.canSucceed ? '' : ` ${T(sum.insured ? 'ref_death_ins_on' : 'ref_death_ins_off')}`
    const options: DecisionOption[] = sum.canSucceed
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
          sub: F('ref_death_noheir_sub_age', { penalty: fmtMoney(penalty), age: sum.restartAge }),
          resolve: () => {
            const p = s.deathSummary().heirlessPenalty
            if (!s.resolveDeathWithoutHeir()) return false
            showNotice({ key: 'succession', emoji: '🕊️', title: F('ref_death_done_noheir', { penalty: fmtMoney(p) }), tone: 'info' })
            return true
          },
        }]
    return {
      emoji: rec?.causeEmoji || '🕊️',
      emojiHtml: rec && hasArt('olum-nedenleri', rec.causeId)
        ? artImg({ group: 'olum-nedenleri', id: rec.causeId, kind: 'icon', size: 56, fallback: rec.causeEmoji || '🕊️' })
        : undefined,
      title: F('ref_death_title', { name }),
      body: `${F('ref_death_age_cause', { age: sum.age, cause })}`,
      extraHtml: `<div class="ref-death">${stats}${legacy}<p class="ref-death-next">${esc(next + ins)}</p>${sum.canSucceed ? `<p class="ref-death-pick"><b>${T('ref_death_pick')}</b></p>` : ''}</div>`,
      sig: sum.canSucceed ? kids.map((k) => k.id).join(',') : 'none',
      liveText: { sel: '.ref-death-next', text: next + ins },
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
          cover: { group: 'krizler', id: def.id },
          title: crisisTitle(def),
          body: crisisDesc(def),
          reportsOutcome: false,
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
          gazette: 'player',
          options: def.choices.map((c) => {
            const pv = this.lifePreview(def.id, c)
            return {
              // Etiket metnindeki sabit "— ₺200K" parçası kaldırılır: gerçek bedel rozette ve önizlemede gösterilir.
              label: `${c.emoji} ${stripTrailingPrice(lifeChoiceLabel(def.id, c))}`,
              sub: pv.sub,
              // Rozet = tahsil edilecek GERÇEK tutar (üst sınır uygulanmış); tıklayınca bu kadar çekilir.
              ...(pv.cash < 0 ? this.priced(-pv.cash) : {}),
              resolve: () => {
                const choice = def.choices.find((candidate) => candidate.id === c.id)
                if (!choice || !this.isLatestLifeEventUnresolved(def.id)) return false
                s.resolveLifeEventChoice(def.id, choice.id)
                return true
              },
            }
          }),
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
        const name = esc(s.dynasty.spouseName ?? i18n.t('ref_marriage_crisis_spouse_fallback'))
        return {
          emoji: '💔',
          title: i18n.t('ref_marriage_crisis_title'),
          body: fmt('ref_marriage_crisis_body', { name }),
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
          options: this.focusOptions(decision),
        }
      }
      case 'rival_event': {
        const e = s.activeRivalEvents.find((event) => event.id === ev.event.id)
        if (!e || e.expiresAtDay <= this.currentGameDay()) return null
        const ignored = s.rivalEventOutcome(e.id, null)
        if (ignored) this.rivalIgnoreSnapshot.set(e.id, { rep: ignored.reputationDamage, money: ignored.moneyDamage, name: e.rivalName })
        return {
          emoji: '⚔️',
          title: esc(e.rivalName),
          body: `${esc(e.headline)} — ${esc(e.description)}${this.rivalRiskHtml(e.id)}`,
          staleNotice: () => {
            if (this.currentGameDay() < e.expiresAtDay) return null // süre dolmadan başka yoldan çözüldü
            const snap = this.rivalIgnoreSnapshot.get(e.id)
            return {
              title: e.rivalName,
              body: F('ref_dec_expired_rival', { rival: e.rivalName, rep: Math.round(snap?.rep ?? e.reputationDamage), money: fmtMoney(snap?.money ?? 0) }),
            }
          },
          options: e.responses.map((r) => ({
            label: `${r.emoji} ${esc(r.label)}`,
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
    // V4 LS-15: düğmedeki tutar GERÇEK nakit çıkışı: ücret + (satışta) geri alınan satış geliri.
    const reversal = this.state.pendingUndo?.id === ev.undoId ? (this.state.pendingUndo.soldCost ?? 0) : 0
    const total = ev.cost + reversal
    const breakdown = reversal > 0
      ? `<div class="ref-rival-offer-banner__sub">${esc(fmt('ref_undo_breakdown_fmt', { sale: fmtMoney(reversal), fee: fmtMoney(ev.cost) }))}</div>`
      : ''
    // Motor geri almada toplam kadar nakit ister (satış geliri + ücret); yetmiyorsa düğme kapalı, neden yazılı.
    const short = this.state.money < total
    const why = `<div class="ref-rival-offer-banner__sub ref-undo-banner__why"${short ? '' : ' hidden'}>${esc(i18n.t('ref_market_insufficient_cash'))}</div>`
    banner.innerHTML = `
      <div class="ref-rival-offer-banner__head">↩️ ${i18n.t('ref_undo_modal_title')}</div>
      <div class="ref-rival-offer-banner__msg">${esc(ev.label)}</div>
      ${breakdown}
      ${why}
      <div class="ref-rival-offer-banner__actions">
        <button class="ref-world-btn" type="button" data-action="undo_exec"${short ? ' disabled' : ''}>${fmt('ref_undo_confirm_label', { cost: fmtMoney(total) })}</button>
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
        refToast(fmt('hp_undo_done_fmt', { label: ev.label }), 'ok')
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

  /** Geri alma düğmesi nakit yetince açılır (gerçek toplam: satış geliri + ücret; bkz. renderUndoBanner). */
  private refreshUndoAffordability(): void {
    const banner = this.undoBanner
    const u = this.state.pendingUndo
    if (!banner || !u || this.undoBannerKey === null) return
    const btn = banner.querySelector<HTMLButtonElement>('[data-action="undo_exec"]')
    const why = banner.querySelector<HTMLElement>('.ref-undo-banner__why')
    if (!btn) return
    const total = u.cost + (u.soldCost ?? 0)
    const short = this.state.money < total
    btn.disabled = short
    if (why) why.hidden = !short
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
    // V4 LS-03: ölüm dışındaki her karar ertelenebilir (motorda bekler); ertelemek her zaman görünür.
    const canPostpone = !item.bypass
    overlay.innerHTML = `
      <div class="ref-decision-card" role="dialog" aria-modal="true">
        ${canPostpone ? `<button class="ref-decision-close" type="button" aria-label="${i18n.t('ref_decision_close')}">✕</button>` : ''}
        ${spec.cover && hasArt(spec.cover.group, spec.cover.id)
          ? artCover({ group: spec.cover.group, id: spec.cover.id, fallback: spec.emoji, cls: 'ref-decision-cover' })
          : `<div class="ref-decision-emoji">${spec.emojiHtml ?? spec.emoji}</div>`}
        <h2 class="ref-decision-title">${spec.title}</h2>
        <p class="ref-decision-body">${spec.body}</p>
        ${spec.extraHtml ?? ''}
        <p class="ref-decision-note" hidden></p>
        <div class="ref-decision-options"></div>
        <p class="ref-decision-error" role="alert" hidden></p>
        <button class="ref-decision-later" type="button" ${canPostpone ? '' : 'hidden'}>${T('ref_dec_later')}</button>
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
      const hasPrice = !!opt.price && opt.price > 0
      const price = `<span class="ref-decision-opt__price"${hasPrice ? '' : ' hidden'}>${hasPrice ? `−${fmtMoney(opt.price!)}` : ''}</span>`
      b.innerHTML = `<span class="ref-decision-opt__row"><span>${opt.label}</span>${price}</span>${opt.sub ? `<span class="ref-decision-opt__sub">${opt.sub}</span>` : ''}<span class="ref-decision-opt__why" hidden></span>`
      b.addEventListener('click', (ev) => {
        ev.preventDefault()
        ev.stopPropagation()
        if (this.decisionBusy || this.now() < this.decisionInputLockedUntilMs) return
        this.decisionBusy = true
        this.setDecisionOptionsDisabled(true)
        const before = this.snapshot()
        const gazetteBefore = this.state.latestGazetteHeadlines(1)[0]?.headline ?? ''
        let ok = false
        try {
          ok = opt.resolve()
        } catch (err) {
          console.error('Ref decision resolve failed:', err)
        }
        if (ok) {
          this.onResolved()
          if (item.bypass) { this.close(true); return }
          // Sonuç her zaman görünür: değişen kalemler + gazete kaydı (V4 LS-04).
          this.reportOutcome(spec, opt.label, before, gazetteBefore)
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
      if (this.decisionBusy || this.now() < this.decisionInputLockedUntilMs) return
      if (item.bypass) { this.close(false); return }
      this.postpone(item, spec)
    })
    overlay.querySelector('.ref-decision-close')?.addEventListener('click', (ev) => {
      ev.preventDefault()
      ev.stopPropagation()
      if (this.decisionBusy || this.now() < this.decisionInputLockedUntilMs) return
      this.postpone(item, spec)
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
    if (spec.sig !== undefined && this.currentSpec?.sig !== undefined && spec.sig !== this.currentSpec.sig) {
      // Seçenek kümesi değişti (ör. varis listesi): eski seçenekler gerçek durumu yansıtmaz → yeniden kur.
      this.disposeOverlay()
      this.render(spec, item.key, item)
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
      const subEl = btn.querySelector<HTMLElement>('.ref-decision-opt__sub')
      const liveSub = spec.options[i]?.sub
      if (subEl && liveSub && subEl.innerHTML !== liveSub) subEl.innerHTML = liveSub // nakit değişince "zarar" rakamı canlı kalır
      // Bedel rozeti de canlı: nakit değişince tahsil edilecek GERÇEK tutar güncellenir.
      const livePrice = spec.options[i]?.price ?? 0
      const priceEl = btn.querySelector<HTMLElement>('.ref-decision-opt__price')
      if (priceEl) {
        priceEl.hidden = livePrice <= 0
        const txt = livePrice > 0 ? `−${fmtMoney(livePrice)}` : ''
        if (priceEl.textContent !== txt) priceEl.textContent = txt
      }
      btn.disabled = reason !== null
      btn.classList.toggle('is-blocked', reason !== null)
      if (why) {
        why.textContent = reason ?? ''
        why.hidden = reason === null
      }
    })
    if (spec.liveText) {
      const lt = this.overlay.querySelector<HTMLElement>(spec.liveText.sel)
      if (lt && lt.textContent !== spec.liveText.text) lt.textContent = spec.liveText.text
    }
    const note = this.overlay.querySelector<HTMLElement>('.ref-decision-note')
    if (note) {
      note.textContent = allBlocked ? T('ref_dec_none_affordable') : ''
      note.hidden = !allBlocked
    }
  }

  /** Açık kartı kaldırır (zamanlayıcılar dahil); kuyruğu işlemez, tempo kayıtlarını değiştirmez. */
  private disposeOverlay(): void {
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
    document.removeEventListener('pointerdown', this.onDocPointerDown, true)
    document.removeEventListener('ref-nav', this.onNavEvent)
    document.removeEventListener('ref-decide', this.onDecideEvent)
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    if (this.toastDrainTimer !== null) {
      clearTimeout(this.toastDrainTimer)
      this.toastDrainTimer = null
    }
    if (this.decisionUnlockTimer !== null) {
      clearTimeout(this.decisionUnlockTimer)
      this.decisionUnlockTimer = null
    }
    for (const t of this.parkTimers.values()) clearTimeout(t)
    this.parkTimers.clear()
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
