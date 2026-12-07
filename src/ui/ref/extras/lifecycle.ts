// LIFECYCLE eklentisi: oyunun oyuncuyla konuşması gereken ama KARAR istemeyen anları
// (afet, çocuk krizi, zafer, düşman, kardeş/evcil hayvan ölümü …) engellemeyen,
// tek seferlik bir haber kartı olarak gösterir. Karar gerektiren her şey
// RefNotificationBridge'de (modal) kalır; paraya bağlı ödüller RefRewardQueue'dadır.
//
// Rahatlık kuralları (COMFORT-21): aynı anda tek kart, kartlar arası asgari boşluk,
// modal açıkken beklemek, 2'den fazla bekleyen kart tek "N haber daha" kartına dönüşür,
// hiçbir kart girişi engellemez, kapatma düğmesi her zaman vardır.
import '../pages/lifecycle.css'
import type { GameState, GameEvent } from '../../../game/GameState'
import { i18n, fmt } from '../../../i18n'
import type { Translations } from '../../../i18n/keys'
import { fmtMoney } from '../refShared'

interface ExtrasCtx {
  state: GameState
  root: HTMLElement
  sound: unknown
  persist: () => void
  navigate: (tab: 'home' | 'career' | 'firms' | 'market' | 'empire' | 'life') => void
}

export interface NoticeAction {
  label: string | (() => string)
  nav?: { tab: 'home' | 'career' | 'firms' | 'market' | 'empire' | 'life'; sub?: string }
  open?: 'achievements' | 'profile' | 'notifs' | 'settings'
  /** Satır içi eylem (motor çağrısı): true → yapıldı, kart kapanır. false → kart açık kalır, neden gösterilir. */
  run?: () => boolean
  /** Eylem şu an yapılamıyorsa nedeni (kart açıkken her saniye yeniden okunur); null = yapılabilir. */
  blocked?: () => string | null
  /** true döndürürse kart kendiliğinden kapanır (konu başka yerden çözüldü). */
  stale?: () => boolean
}

export interface NoticeOpts {
  /** Aynı anahtar kuyrukta/ekranda varsa yeni kart açılmaz, içerik güncellenir. */
  key: string
  emoji: string
  title: string
  body?: string
  tone?: 'info' | 'warn' | 'good'
  action?: NoticeAction
  /** İkincil eylem (ör. aile sayfasına git). */
  action2?: NoticeAction
  /** true → kullanıcı kapatana kadar kalır (kilometre taşı). */
  sticky?: boolean
  /** Otomatik kapanma süresi (ms); verilmezse tona göre. */
  autoMs?: number
  /** true → bekleyen sıradaki diğer kartların ÖNÜNE geçer (korumanın kalkması gibi kaçırılmaması gereken haber). */
  urgent?: boolean
}

const MIN_GAP_MS = 2500
const AUTO_MS = { info: 7000, warn: 9500, good: 7000 } as const
const MAX_QUEUE = 6
const MAX_DIRECT_QUEUE = 2
// Haber kartı, kendi içinde karar/ödül/onay içeren HİÇBİR katmanın üstüne binmez (sandık sheet'i, alım/satım sheet'leri, sıfırlama onayı…).
const BLOCKING_SELECTOR = [
  '.ref-decision-overlay', '.ref-reward-overlay', '.onboarding-overlay', '.ref-tabconflict', '.ref-reset-modal-overlay',
  '.ref-trade-overlay', '.ref-ach-detail-scrim', '.ref-opps__scrim:not([hidden])', 'body.ref-sheet-open',
].join(', ')

let queue: NoticeOpts[] = []
let current: { opts: NoticeOpts; el: HTMLElement; timer: number | null; poll: number | null } | null = null
let pollTimer: number | null = null
let lastClosedAt = 0

const T = (key: string): string => i18n.t(key as keyof Translations)
const F = (key: string, params: Record<string, string | number>): string => fmt(key as keyof Translations, params)

function shellRoot(): HTMLElement {
  return (document.querySelector('.ref-shell') as HTMLElement | null) ?? document.body
}

function blocked(): boolean {
  return !!document.querySelector(BLOCKING_SELECTOR)
}

function schedulePoll(ms: number): void {
  if (pollTimer !== null) return
  pollTimer = window.setTimeout(() => {
    pollTimer = null
    pump()
  }, ms)
}

function fill(el: HTMLElement, o: NoticeOpts): void {
  el.className = `ref-notice tone-${o.tone ?? 'info'}${el.classList.contains('is-in') ? ' is-in' : ''}`
  el.textContent = ''
  const emoji = document.createElement('div')
  emoji.className = 'ref-notice__emoji'
  emoji.textContent = o.emoji
  const main = document.createElement('div')
  main.className = 'ref-notice__main'
  const title = document.createElement('div')
  title.className = 'ref-notice__title'
  title.textContent = o.title
  main.appendChild(title)
  if (o.body) {
    const body = document.createElement('div')
    body.className = 'ref-notice__body'
    body.textContent = o.body
    main.appendChild(body)
  }
  const acts = document.createElement('div')
  acts.className = 'ref-notice__acts'
  for (const a of [o.action, o.action2]) {
    if (!a) continue
    const row = document.createElement('div')
    row.className = 'ref-notice__actrow'
    const act = document.createElement('button')
    act.type = 'button'
    act.className = `ref-notice__action${a === o.action2 ? ' is-secondary' : ''}`
    const why = document.createElement('div')
    why.className = 'ref-notice__why'
    why.hidden = true
    const paint = (): void => {
      act.textContent = typeof a.label === 'function' ? a.label() : a.label
      const reason = a.blocked ? a.blocked() : null
      act.disabled = reason !== null
      why.textContent = reason ?? ''
      why.hidden = reason === null
    }
    paint()
    ;(act as HTMLButtonElement & { __paint?: () => void }).__paint = paint
    act.addEventListener('click', () => {
      if (act.disabled) return
      const target = shellRoot()
      if (a.run) {
        let ok = false
        try { ok = a.run() } catch (err) { console.error('notice action failed:', err) }
        if (!ok) { paint(); return }
        dismiss()
        return
      }
      if (a.nav) target.dispatchEvent(new CustomEvent('ref-nav', { bubbles: true, detail: { tab: a.nav.tab, sub: a.nav.sub } }))
      else if (a.open) target.dispatchEvent(new CustomEvent('ref-open', { bubbles: true, detail: { page: a.open } }))
      dismiss()
    })
    row.append(act, why)
    acts.appendChild(row)
  }
  if (acts.childElementCount > 0) main.appendChild(acts)
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'ref-notice__close'
  close.setAttribute('aria-label', T('ref_notice_close'))
  close.textContent = '✕'
  close.addEventListener('click', dismiss)
  el.append(emoji, main, close)
}

function dismiss(): void {
  if (!current) return
  if (current.timer !== null) window.clearTimeout(current.timer)
  if (current.poll !== null) window.clearInterval(current.poll)
  current.el.remove()
  current = null
  lastClosedAt = Date.now()
  if (queue.length > 0) schedulePoll(MIN_GAP_MS)
}

function pump(): void {
  if (current || queue.length === 0) return
  if (blocked()) { schedulePoll(600); return }
  const wait = MIN_GAP_MS - (Date.now() - lastClosedAt)
  if (wait > 0) { schedulePoll(wait); return }

  // Çok fazla bekleyen kart varsa ilk kartı göster, kalanları tek özet karta çevir.
  if (queue.length > MAX_DIRECT_QUEUE + 1) {
    const first = queue.shift()!
    const rest = queue.splice(0)
    queue.push({
      key: 'notice-batch',
      emoji: '🗞️',
      title: F('ref_notice_more', { count: rest.length }),
      tone: 'info',
      action: { label: T('ref_notice_open_feed'), open: 'notifs' },
    })
    queue.unshift(first)
  }
  const opts = queue.shift()!
  const el = document.createElement('div')
  el.setAttribute('role', 'status')
  el.setAttribute('aria-live', 'polite')
  el.classList.add('is-in')
  fill(el, opts)
  document.body.appendChild(el)
  current = { opts, el, timer: null, poll: null }
  if (!opts.sticky) {
    current.timer = window.setTimeout(dismiss, opts.autoMs ?? AUTO_MS[opts.tone ?? 'info'])
  }
  // Eylem durumu (para yetiyor mu / konu hâlâ geçerli mi) kart açıkken canlı okunur.
  if (opts.action?.run || opts.action2?.run) {
    current.poll = window.setInterval(() => {
      const c = current
      if (!c) return
      if (c.opts.action?.stale?.() || c.opts.action2?.stale?.()) { dismiss(); return }
      c.el.querySelectorAll<HTMLButtonElement & { __paint?: () => void }>('.ref-notice__action').forEach((b) => b.__paint?.())
    }, 1000)
  }
}

/** Engellemeyen haber kartı göster (kuyruğa alır; modal açıkken bekler). */
export function showNotice(opts: NoticeOpts): void {
  if (current && current.opts.key === opts.key) {
    current.opts = opts
    fill(current.el, opts)
    return
  }
  const qi = queue.findIndex((q) => q.key === opts.key)
  if (qi >= 0) { queue[qi] = opts; return }
  if (queue.length >= MAX_QUEUE) {
    const drop = queue.findIndex((q) => !q.sticky)
    queue.splice(drop >= 0 ? drop : 0, 1)
  }
  if (opts.urgent) queue.unshift(opts)
  else queue.push(opts)
  pump()
}

function money(n: number): string {
  return fmtMoney(n)
}

function handle(state: GameState, ev: GameEvent): void {
  switch (ev.type) {
    case 'disaster_hit': {
      showNotice({
        key: `disaster:${ev.title}:${ev.city}`,
        emoji: ev.emoji,
        title: F('ref_notice_disaster', { title: ev.title, city: ev.city }),
        body: ev.insured
          ? F('ref_notice_disaster_insured', { damage: money(ev.damage) })
          : F('ref_notice_disaster_loss', { damage: money(ev.damage) }),
        tone: ev.insured ? 'info' : 'warn',
      })
      return
    }
    case 'child_crisis': {
      const bodyKey = ev.crisisType === 'illegal'
        ? 'ref_notice_child_illegal'
        : ev.crisisType === 'scandal' ? 'ref_notice_child_scandal' : 'ref_notice_child_gambler'
      // Müdahale bedeli ve yapılabilirlik motordan (childCrisisInfo); eylem motorun resolveChildCrisis'ini çağırır.
      const child = state.dynasty.children.find((c) => c.name === ev.childName)
      const info = (): { active: boolean; resolveCost: number; affordable: boolean } =>
        child ? state.childCrisisInfo(child.id) : { active: false, resolveCost: 0, affordable: false }
      showNotice({
        key: `child:${ev.childName}`,
        emoji: '⚠️',
        title: F('ref_notice_child_title', { child: ev.childName }),
        body: T(bodyKey),
        tone: 'warn',
        autoMs: 20000,
        action: child ? {
          label: () => F('ref_notice_child_resolve', { cost: money(info().resolveCost) }),
          run: () => {
            if (!state.resolveChildCrisis(child.id)) return false
            showNotice({ key: `child-done:${ev.childName}`, emoji: '✅', title: F('ref_notice_child_resolved', { child: ev.childName }), tone: 'good' })
            return true
          },
          blocked: () => {
            const i = info()
            return i.affordable ? null : F('ref_notice_child_need', { missing: money(Math.max(0, i.resolveCost - state.money)) })
          },
          stale: () => !info().active,
        } : undefined,
        action2: { label: T('ref_notice_open_family'), nav: { tab: 'life', sub: 'family' } },
      })
      state.addGazette(F('ref_feed_child_crisis', { child: ev.childName }), 'player')
      return
    }
    case 'insurance_lapsed': {
      // ENG-10: ödenemeyen poliçe düştü — oyuncu korumasının kalktığını görmeden kalmasın.
      const names = ev.kinds.map((k) => T(`ref_market_insurance_${k}`)).join(', ')
      showNotice({
        key: 'insurance-lapsed',
        emoji: '🛡️',
        title: T('ref_notice_insurance_lapsed_title'),
        body: F('ref_notice_insurance_lapsed_body', { kinds: names, cost: money(ev.cost) }),
        tone: 'warn',
        sticky: true,
        urgent: true,
        action: { label: T('ref_notice_open_insurance'), nav: { tab: 'market', sub: 'insurance' } },
      })
      return
    }
    case 'lucky_chest_ready':
      // ENG2-08: şans sandığının canlı tetikleyicisi — sessizce birikmesin.
      showNotice({
        key: 'lucky-chest',
        emoji: '🎁',
        title: T('ref_notice_chest_title'),
        body: T('ref_notice_chest_body'),
        tone: 'good',
        action: { label: T('ref_notice_open_achievements'), open: 'achievements' },
      })
      return
    case 'underground_market_lapsed': {
      // ENG2-07: günlük bedeli ödenemeyen yeraltı eylemi kapandı — oyuncu gelir çarpanının gittiğini bilmeli.
      const names = ev.actions.map((a) => T(`ref_empire_um_${a}`)).join(', ')
      showNotice({
        key: 'um-lapsed',
        emoji: '🕶️',
        title: T('ref_notice_um_lapsed_title'),
        body: F('ref_notice_um_lapsed_body', { names }),
        tone: 'warn',
        action: { label: T('ref_notice_open_empire'), nav: { tab: 'empire', sub: 'world' } },
      })
      return
    }
    case 'victory_unlocked':
      showNotice({
        key: `victory:${ev.victoryId}`,
        emoji: ev.emoji,
        title: F('ref_notice_victory', { name: ev.name }),
        tone: 'good',
      })
      return
    case 'victory_mechanic_unlocked':
      showNotice({
        key: `victory:${ev.victoryId}`,
        emoji: ev.emoji,
        title: F('ref_notice_victory', { name: ev.title }),
        body: F('ref_notice_victory_body', { title: ev.title, description: ev.description }),
        tone: 'good',
      })
      return
    case 'victory_achieved':
      showNotice({
        key: `won:${ev.victoryId}`,
        emoji: '🏆',
        title: T('ref_notice_won_title'),
        body: F('ref_notice_won_body', {
          player: ev.playerName,
          earned: money(ev.totalEarned),
          ipo: ev.ipoCount,
          gen: ev.generation,
        }),
        tone: 'good',
        sticky: true,
        action: { label: T('ref_notice_open_achievements'), open: 'achievements' },
      })
      return
    case 'enemy_appeared':
      showNotice({
        key: `enemy:${ev.enemyName}`,
        emoji: '🗡️',
        title: F('ref_notice_enemy', { name: ev.enemyName }),
        body: F('ref_notice_enemy_body', { title: ev.title }),
        tone: 'warn',
        action: { label: T('ref_notice_open_rivals'), nav: { tab: 'empire', sub: 'rivals' } },
      })
      state.addGazette(F('ref_notice_enemy', { name: ev.enemyName }), 'rival')
      return
    case 'sibling_died':
      showNotice({
        key: `sibling:${ev.siblingName}`,
        emoji: '🕯️',
        title: F('ref_notice_sibling', { name: ev.siblingName }),
        body: ev.inheritance > 0
          ? F('ref_notice_sibling_body_inh', { amount: money(ev.inheritance) })
          : T('ref_notice_sibling_body_none'),
        tone: ev.inheritance > 0 ? 'good' : 'info',
      })
      state.addGazette(F('ref_notice_sibling', { name: ev.siblingName }), 'player')
      return
    case 'pet_died':
      // Küçük haber: yalnızca haber akışına yazılır, kart/modal yok.
      state.addGazette(F('ref_feed_pet_died', { emoji: ev.petEmoji, name: ev.petName }), 'player')
      return
    case 'surprise_investor':
      showNotice({
        key: 'investor',
        emoji: '🎁',
        title: T('ref_notice_investor'),
        body: T('ref_notice_investor_body'),
        tone: 'good',
      })
      return
    case 'mentor_quest_completed':
      showNotice({
        key: `mentor:${ev.questLabel}`,
        emoji: '🎓',
        title: F('ref_notice_mentor', { quest: ev.questLabel }),
        body: F('ref_notice_mentor_body', { reward: ev.rewardLabel }),
        tone: 'good',
      })
      return
    default:
      return
  }
}

export function install(ctx: ExtrasCtx): void {
  const { state } = ctx
  state.subscribe((ev) => {
    try { handle(state, ev) } catch (err) { console.error('lifecycle notice failed:', err) }
  })
}
