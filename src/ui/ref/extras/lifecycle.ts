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
  label: string
  nav?: { tab: 'home' | 'career' | 'firms' | 'market' | 'empire' | 'life'; sub?: string }
  open?: 'achievements' | 'profile' | 'notifs' | 'settings'
}

export interface NoticeOpts {
  /** Aynı anahtar kuyrukta/ekranda varsa yeni kart açılmaz, içerik güncellenir. */
  key: string
  emoji: string
  title: string
  body?: string
  tone?: 'info' | 'warn' | 'good'
  action?: NoticeAction
  /** true → kullanıcı kapatana kadar kalır (kilometre taşı). */
  sticky?: boolean
}

const MIN_GAP_MS = 2500
const AUTO_MS = { info: 7000, warn: 9500, good: 7000 } as const
const MAX_QUEUE = 6
const MAX_DIRECT_QUEUE = 2
const BLOCKING_SELECTOR = '.ref-decision-overlay, .ref-reward-overlay, .ob-overlay, .ref-onboarding'

let queue: NoticeOpts[] = []
let current: { opts: NoticeOpts; el: HTMLElement; timer: number | null } | null = null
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
  if (o.action) {
    const act = document.createElement('button')
    act.type = 'button'
    act.className = 'ref-notice__action'
    act.textContent = o.action.label
    act.addEventListener('click', () => {
      const a = o.action!
      const target = shellRoot()
      if (a.nav) target.dispatchEvent(new CustomEvent('ref-nav', { bubbles: true, detail: { tab: a.nav.tab, sub: a.nav.sub } }))
      else if (a.open) target.dispatchEvent(new CustomEvent('ref-open', { bubbles: true, detail: { page: a.open } }))
      dismiss()
    })
    main.appendChild(act)
  }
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
  current = { opts, el, timer: null }
  if (!opts.sticky) {
    current.timer = window.setTimeout(dismiss, AUTO_MS[opts.tone ?? 'info'])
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
  queue.push(opts)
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
      showNotice({
        key: `child:${ev.childName}`,
        emoji: '⚠️',
        title: F('ref_notice_child_title', { child: ev.childName }),
        body: T(bodyKey),
        tone: 'warn',
        action: { label: T('ref_notice_open_family'), nav: { tab: 'life', sub: 'family' } },
      })
      state.addGazette(F('ref_feed_child_crisis', { child: ev.childName }), 'player')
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
