// FEEL eklentisi: ses + titreşim + görsel geri bildirim. Hiçbir sayfanın çağırmasına gerek yok;
// GameState olaylarını, kayıt defterini (moneyTransactions) ve dokunuşları dinler.
import '../pages/feedback.css'
import type { GameState, GameEvent } from '../../../game/GameState'
import type { SoundManager } from '../../../audio/SoundManager'
import { fmtMoney } from '../refShared'

interface ExtrasCtx {
  state: GameState
  root: HTMLElement
  sound: SoundManager | null
  persist: () => void
  navigate: (tab: 'home' | 'career' | 'firms' | 'market' | 'empire' | 'life') => void
}

const PREFS_KEY = 'ii_feel_prefs_v1'   // RefSettingsPage ile aynı
interface Prefs { sfx: boolean; volume: number; ambient: boolean }

function loadPrefs(): Prefs {
  const d: Prefs = { sfx: true, volume: 0.7, ambient: false }
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') as Partial<Prefs>
    if (typeof raw.sfx === 'boolean') d.sfx = raw.sfx
    if (typeof raw.ambient === 'boolean') d.ambient = raw.ambient
    if (typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1) d.volume = raw.volume
  } catch { /* varsayılan */ }
  return d
}

type CueName =
  | 'playTap' | 'playCoin' | 'playError' | 'playPurchase' | 'playReward' | 'playAchievement'
  | 'playEvent' | 'playRaid' | 'playRivalAttack' | 'playDisaster' | 'playDeath'
  | 'playPrestige' | 'playCityUnlock' | 'playVictory' | 'playLegendaryChest'

const HAPTIC = {
  tap: 8,
  success: [14, 40, 20],
  big: [20, 40, 20, 40, 40],
  warn: [28, 50, 28],
} as const

/** Para girişleri otomatik günlük/maaş/kira yerleşimleri: yüzen rakam çıkarma. */
const AUTO_SOURCES = new Set([
  'daily_business_income', 'career_salary', 'rental_income', 'dynasty_income',
  'manager_salary', 'offline_reward',
])

const CONTROL_SEL = 'button, [role="button"], a[href], summary, .ref-btn, .ref-card-btn, label[for]'
const TAP_WINDOW_MS = 1200
const MAX_LIVE_DELTAS = 6
const MAX_LIVE_BURSTS = 2
/** Saniyede en çok bu kadar ses ipucu / titreşim (normal oyunda üst üste yığılmasın). Hata sesi her zaman çalar. */
const MAX_CUES_PER_SEC = 4
const MAX_HAPTICS_PER_SEC = 3

export function install(ctx: ExtrasCtx): void {
  const { state, sound } = ctx
  const prefs = loadPrefs()
  let unlocked = false
  const lastCue = new Map<string, number>()
  let lastHaptic = 0
  let tap = { x: 0, y: 0, t: -1e9 }
  const now = (): number => performance.now()

  // ── Ses ──
  const applyPrefs = (): void => {
    if (!sound) return
    sound.setVolume(prefs.volume)
    sound.setEnabled(prefs.sfx)
    sound.setAmbientEnabled(prefs.ambient)
    if (!prefs.sfx || !prefs.ambient) sound.stopAmbient()
    else if (unlocked) sound.setAmbient(state.isNight ? 'night' : 'day')
  }
  applyPrefs()

  const cueTimes: number[] = []
  const hapticTimes: number[] = []
  const underCap = (times: number[], max: number, t: number): boolean => {
    while (times.length && t - times[0] > 1000) times.shift()
    return times.length < max
  }
  const cue = (name: CueName, gap = 90, ...args: unknown[]): void => {
    if (!sound || !prefs.sfx || !unlocked) return
    const t = now()
    if (t - (lastCue.get(name) ?? -1e9) < gap) return
    if (name !== 'playError' && !underCap(cueTimes, MAX_CUES_PER_SEC, t)) return
    lastCue.set(name, t)
    cueTimes.push(t)
    const fn = (sound as unknown as Record<string, (...a: unknown[]) => void>)[name]
    try { fn.apply(sound, args) } catch { /* ses yok */ }
  }

  // ── Titreşim ──
  const vibrate = (pattern: number | readonly number[], gap = 70): void => {
    if (!state.hapticsEnabled || typeof navigator.vibrate !== 'function') return
    // V4 LS-27: kullanıcı henüz etkileşmediyse (ilk yükleme, arka plan ödülü) tarayıcı titreşimi engeller ve konsola yazar; hiç çağırma.
    const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
    if (activation && !activation.hasBeenActive) return
    const t = now()
    if (t - lastHaptic < gap) return
    if (!underCap(hapticTimes, MAX_HAPTICS_PER_SEC, t)) return
    lastHaptic = t
    hapticTimes.push(t)
    try { navigator.vibrate(pattern as number | number[]) } catch { /* desteklenmiyor */ }
  }

  // ── Görsel katman ──
  const reduced = (): boolean =>
    state.reducedMotion
    || document.documentElement.classList.contains('reduced-motion')
    || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)

  let layer: HTMLElement | null = null
  const getLayer = (): HTMLElement => {
    if (!layer || !layer.isConnected) {
      layer = document.createElement('div')
      layer.className = 'ii-feel-layer'
      layer.setAttribute('aria-hidden', 'true')
      document.body.appendChild(layer)
    }
    return layer
  }
  const deltas: HTMLElement[] = []
  const bursts: HTMLElement[] = []

  const dispose = (el: HTMLElement, list: HTMLElement[]): void => {
    const i = list.indexOf(el)
    if (i >= 0) list.splice(i, 1)
    el.remove()
  }

  /**
   * Yüzen para farkları YALNIZ üst çubuktaki nakit göstergesinin yanında çıkar (dokunulan yere değil: o yer bir
   * firma başlığı ya da "NET GÜNLÜK" etiketi olabiliyordu). Nakit göstergesi bir katmanın altındaysa (modal, firma
   * detayı) rakam hiç çıkmaz: bakılmayan bir yerde kontrol ya da başlığın üstüne binmez.
   */
  const cashAnchor = (): { x: number; y: number } | null => {
    const cash = document.querySelector<HTMLElement>('.ref-hdr-cash')
    if (!cash) return null
    const r = cash.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return null
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    const top = document.elementFromPoint(x, y)
    if (!top || !top.closest('.ref-hdr-cash')) return null
    // Çapa nakit değerinin HEMEN ALTI: rakam, değerin üstünde değil yanında/altında okunur kalır.
    return { x, y: r.bottom + 2 }
  }

  const showDelta = (amount: number, credit: boolean, stackIndex: number): void => {
    const a = cashAnchor()
    if (!a) return
    const el = document.createElement('span')
    // Yerinde solan (yükselmez): rakam nakit değerinin üstünden geçip başlığı örtmesin.
    el.className = 'ii-delta ' + (credit ? 'up' : 'down') + ' is-static'
    el.textContent = `${credit ? '+' : '−'}${fmtMoney(Math.abs(amount))}`
    const x = Math.min(Math.max(a.x, 56), window.innerWidth - 56)
    const y = Math.max(a.y + stackIndex * 20, 8)
    el.style.left = `${x}px`
    el.style.top = `${y}px`
    getLayer().appendChild(el)
    deltas.push(el)
    while (deltas.length > MAX_LIVE_DELTAS) dispose(deltas[0], deltas)
    const done = (): void => dispose(el, deltas)
    el.addEventListener('animationend', done, { once: true })
    window.setTimeout(done, 1600)
  }

  const burst = (): void => {
    if (reduced()) return
    const a = cashAnchor()
    if (!a) return
    const box = document.createElement('div')
    box.className = 'ii-burst'
    box.style.left = `${Math.min(Math.max(a.x, 40), window.innerWidth - 40)}px`
    box.style.top = `${Math.max(a.y, 8)}px`
    const N = 12
    for (let i = 0; i < N; i++) {
      const p = document.createElement('i')
      const ang = (i / N) * Math.PI * 2 + Math.random() * 0.4
      const r = 46 + Math.random() * 38
      p.style.setProperty('--dx', `${Math.cos(ang) * r}px`)
      p.style.setProperty('--dy', `${Math.sin(ang) * r - 14}px`)
      p.style.animationDelay = `${Math.random() * 60}ms`
      box.appendChild(p)
    }
    getLayer().appendChild(box)
    bursts.push(box)
    while (bursts.length > MAX_LIVE_BURSTS) dispose(bursts[0], bursts)
    window.setTimeout(() => dispose(box, bursts), 1100)
  }

  // ── Para farkı: kayıt defterinden + kayıt dışı kalanlardan ──
  let lastSeenTx = state.moneyTransactions[state.moneyTransactions.length - 1] ?? null
  let lastMoney = state.money
  let settledFlag = false
  let flushTimer = 0

  const flush = (): void => {
    flushTimer = 0
    const txs = state.moneyTransactions
    let from = 0
    if (lastSeenTx) {
      const idx = txs.lastIndexOf(lastSeenTx)
      from = idx >= 0 ? idx + 1 : Math.max(0, txs.length - 5)
    }
    const fresh = txs.slice(from)
    if (txs.length) lastSeenTx = txs[txs.length - 1]
    let ledgerNet = 0
    let credit = 0
    let debit = 0
    for (const tx of fresh) {
      const signed = tx.direction === 'credit' ? tx.amount : -tx.amount
      ledgerNet += signed
      if (AUTO_SOURCES.has(tx.source)) continue
      if (signed > 0) credit += signed
      else debit += -signed
    }
    const moneyDelta = state.money - lastMoney
    lastMoney = state.money
    // Kayıt dışı değişim (ledger'a girmeyen `money -=` yolları): yalnız dokunuşa bağlıysa göster.
    const residual = moneyDelta - ledgerNet
    const tapDriven = now() - tap.t < TAP_WINDOW_MS
    if (!settledFlag && tapDriven && Math.abs(residual) >= 1) {
      if (residual > 0) credit += residual
      else debit += -residual
    }
    settledFlag = false
    let idx = 0
    if (credit >= 1) showDelta(credit, true, idx++)
    if (debit >= 1) showDelta(debit, false, idx++)
  }
  const scheduleFlush = (): void => {
    if (!flushTimer) flushTimer = window.setTimeout(flush, 0)
  }

  // ── Olay → ses/titreşim/görsel ──
  let hadFirm = state.anyProducerOwned()
  // Kurulumda zaten tamamlanmış görevler "yeni" sayılmaz
  const celebratedMissions = new Set<string>()
  for (const m of state.missions ?? []) if (m.progress >= m.target) celebratedMissions.add(m.id)
  let cityCount = state.cities?.unlocked?.length ?? 0

  const onEvent = (ev: GameEvent): void => {
    switch (ev.type) {
      case 'game_time':
      case 'stock_tick':
        return
      case 'day_settled':
      case 'passive_income':
      case 'career_wage':
        settledFlag = true
        break
      case 'purchase':
        cue('playPurchase', 140)
        vibrate(HAPTIC.success)
        if (!hadFirm && state.anyProducerOwned()) { burst(); vibrate(HAPTIC.big, 0) }
        break
      case 'manager_hired':
      case 'research_purchased':
      case 'prestige_tree':
        cue('playPurchase', 140); vibrate(HAPTIC.success); break
      case 'achievement':
        cue('playAchievement', 300); vibrate(HAPTIC.big); burst(); break
      case 'mission_complete': {
        // Motor, tamamlanmış ama alınmamış görev için ilerleme olayında tekrar tekrar yayar:
        // her görevi YALNIZ BİR KEZ kutla (görev kimliği günü içerir).
        const id = ev.mission?.id
        if (id) {
          if (celebratedMissions.has(id)) break
          celebratedMissions.add(id)
        }
        cue('playReward', 200); vibrate(HAPTIC.success)
        break
      }
      case 'milestone_reached':
      case 'daily_reward':
      case 'event_claimed':
      case 'season_claimed':
      case 'campaign_step':
      case 'theme_unlocked':
      case 'skill_unlocked':
      case 'badge_earned':
      case 'producer_unlocked':
      case 'mentor_quest_completed':
      case 'friend_unlocked':
        cue('playReward', 200); vibrate(HAPTIC.success); break
      case 'chest_opened':
        cue('playLegendaryChest', 300); vibrate(HAPTIC.big); burst(); break
      case 'career_action':
        if (ev.levelUp) { cue('playAchievement', 300); vibrate(HAPTIC.big); burst() }
        else if (ev.money > 0) { cue('playCoin', 90); vibrate(HAPTIC.tap, 30) }
        break
      case 'stock_trade':
      case 'skyline_building_click':
        cue('playCoin', 90); break
      case 'click':
        cue('playTap', 60); break
      case 'golden_event':
      case 'life_event_triggered':
      case 'crisis_started':
      case 'investment_offer':
      case 'rival_alliance_offer':
      case 'age_milestone':
      case 'surprise_investor':
        cue('playEvent', 400); vibrate(HAPTIC.tap, 200); break
      case 'rival_event':
        cue('playRivalAttack', 600); vibrate(HAPTIC.warn); break
      case 'illegal_raid':
        cue('playRaid', 800); vibrate(HAPTIC.warn); break
      case 'disaster_hit':
      case 'child_crisis':
      case 'marriage_crisis':
        cue('playDisaster', 800); vibrate(HAPTIC.warn); break
      case 'bankruptcy':
      case 'player_death':
        cue('playDeath', 1500); vibrate(HAPTIC.warn); break
      case 'prestige':
        cue('playPrestige', 800); vibrate(HAPTIC.big); burst(); break
      case 'world_stage':
        cue('playCityUnlock', 600); vibrate(HAPTIC.success); break
      case 'victory_achieved':
        cue('playVictory', 1500); vibrate(HAPTIC.big); burst(); break
      case 'event_missed':
      case 'loan_denied':
        cue('playError', 250); vibrate(HAPTIC.warn); break
      case 'day_night':
        if (sound && prefs.sfx && prefs.ambient && unlocked) sound.setAmbient(ev.isNight ? 'night' : 'day')
        break
      default:
        break
    }
    const cc = state.cities?.unlocked?.length ?? 0
    if (cc > cityCount) { cue('playCityUnlock', 600); vibrate(HAPTIC.big); burst() }
    cityCount = cc
    if (ev.type === 'purchase') hadFirm = state.anyProducerOwned()
    scheduleFlush()
  }
  state.subscribe(onEvent)

  // ── Dokunuş: capture, çünkü karar katmanı pointer olaylarını durduruyor ──
  const isDisabled = (el: Element): boolean =>
    (el as HTMLButtonElement).disabled === true
    || el.getAttribute('aria-disabled') === 'true'
    || el.classList.contains('disabled')
    || el.classList.contains('is-locked')
    || el.classList.contains('locked')

  const unlock = (): void => {
    if (unlocked) return
    unlocked = true
    sound?.unlock()
    applyPrefs()
  }
  const onDown = (e: PointerEvent): void => {
    unlock()
    tap = { x: e.clientX, y: e.clientY, t: now() }
    const target = e.target as Element | null
    const el = target?.closest?.(CONTROL_SEL)
    if (!el || el.closest('.ii-feel-layer')) return
    if (isDisabled(el)) {
      cue('playError', 220)
      vibrate(HAPTIC.warn, 150)
      return
    }
    cue('playTap', 45)
    // V4 LS-10: anahtar (ayar switch'i) düğmesine dokunuş titreşmez: titreşim bayrağı henüz değişmemiştir,
    // kapatırken bir kez daha titreşmesi yanlış. Ayar sayfası kendi önizlemesini verir.
    if (el.getAttribute('role') === 'switch') return
    vibrate(HAPTIC.tap, 40)
  }
  document.addEventListener('pointerdown', onDown, true)
  document.addEventListener('keydown', unlock, { capture: true, once: true })

  // ── Hata bildirimi (refToast 'err') → alçak "bonk" ──
  let toastObs: MutationObserver | null = null
  const watchToast = (el: Element): void => {
    toastObs?.disconnect()
    toastObs = new MutationObserver(() => {
      if (el.classList.contains('err') && el.classList.contains('show')) {
        cue('playError', 250)
        vibrate(HAPTIC.warn, 150)
      }
    })
    toastObs.observe(el, { attributes: true, attributeFilter: ['class'] })
  }
  const existing = document.querySelector('.ref-toast')
  if (existing) watchToast(existing)
  new MutationObserver((recs) => {
    for (const r of recs) {
      r.addedNodes.forEach((n) => {
        if (n instanceof Element && n.classList.contains('ref-toast')) watchToast(n)
      })
    }
  }).observe(document.body, { childList: true })

  // ── Ayarlar sayfasından gelen tercih değişimleri ──
  window.addEventListener('ii-feel-prefs', (e) => {
    const d = (e as CustomEvent<Prefs & { commit?: boolean }>).detail
    if (!d) return
    prefs.sfx = !!d.sfx
    prefs.ambient = !!d.ambient
    prefs.volume = Math.min(1, Math.max(0, d.volume))
    applyPrefs()
    if (d.commit) {
      lastCue.delete('playReward')
      cue('playReward', 0)
    }
  })
}
