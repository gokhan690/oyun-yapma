import './../pages/opportunities.css'
import type { GameState } from '../../../game/GameState'
import { i18n, fmt } from '../../../i18n'
import { fmtMoney, refToast } from '../refShared'
import { missionProgressLabel } from '../../../game/Missions'
import { currentTier, tierProgress, rewardForTier, xpForTier, type SeasonTrack } from '../../../game/SeasonPass'
import { chapterById, currentCampaignStep, campaignStepSnapshot, isChapterUnlocked } from '../../../game/Campaign'
import { gameDay } from '../../../game/GameClock'

/* ═════════════════════════════════════════════════════════════════════
   Ödül satırları — Başarılar sayfası (hub) ve bu eklenti AYNI mantığı kullanır.
   Para/ödül değerleri motordan okunur (preview / snapshot); UI'da sabit sayı yok.
   ═════════════════════════════════════════════════════════════════════ */

export type RewardKind = 'mission' | 'daily' | 'weekly' | 'campaign' | 'season'

export interface RewardRow {
  id: string
  kind: RewardKind
  icon: string
  title: string
  /** İkincil satır: neyin eksik olduğu / kademe bilgisi */
  sub: string
  reward: string
  ready: boolean
  /** Daha önce alınmış (yalnız ilerleme listesinde gösterilir) */
  claimed: boolean
  pct: number
  progress: string
  /** Hazır satırda aynı türden kaç tane daha var (sezon kademeleri) */
  more: number
  claim: () => boolean
}

function clampPct(cur: number, target: number): number {
  return Math.max(0, Math.min(100, Math.round((cur / Math.max(1, target)) * 100)))
}

function seasonRewardText(tier: number, track: SeasonTrack): string {
  const r = rewardForTier(tier, track)
  if (r.type === 'money') return fmtMoney(r.value)
  if (r.type === 'boost') return fmt('ref_ach_boost_reward_fmt', { min: String(r.value) })
  if (r.type === 'theme') return i18n.t('ref_rw_reward_theme')
  return fmt('ref_rw_reward_chest_fmt', { n: String(r.value) })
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

/** Hazır olan (alınabilir) görevler + günlük/haftalık/kampanya/sezon satırları (ilerleme dahil). */
export function buildRewardRows(s: GameState): RewardRow[] {
  const rows: RewardRow[] = []

  // Görevler: yalnız tamamlanmış ve alınmamış olanlar (diğerleri Görevler sekmesinde)
  for (const m of s.missions ?? []) {
    if (m.claimed || m.progress < m.target) continue
    const reward = m.rewardMoney > 0
      ? fmtMoney(m.rewardMoney)
      : m.rewardBoostMinutes > 0 ? fmt('ref_ach_boost_reward_fmt', { min: String(m.rewardBoostMinutes) }) : '+XP'
    rows.push({
      id: `mission:${m.id}`, kind: 'mission', icon: m.tier === 'risky' ? '🔥' : m.tier === 'strategic' ? '🎯' : '✅',
      title: missionProgressLabel(m), sub: i18n.t('ref_ach_tab_missions'), reward,
      ready: true, claimed: false, pct: 100, progress: `${m.target}/${m.target}`, more: 0,
      claim: () => {
        const r = s.claimMission(m.id)
        return r.money > 0 || r.boostMinutes > 0 || m.claimed
      },
    })
  }

  // Günlük hedef
  {
    const target = s.dailyGoalTarget()
    const earned = s.dailyGoalEarned
    const ready = !s.dailyGoalClaimed && earned >= target
    rows.push({
      id: 'daily', kind: 'daily', icon: '📅', title: i18n.t('ref_rw_daily'),
      sub: ready || s.dailyGoalClaimed ? '' : fmt('ref_rw_left_fmt', { left: fmtMoney(Math.max(0, target - earned)) }),
      reward: fmtMoney(s.dailyGoalRewardPreview()), ready, claimed: s.dailyGoalClaimed,
      pct: clampPct(earned, target), progress: `${fmtMoney(Math.min(earned, target))} / ${fmtMoney(target)}`, more: 0,
      claim: () => s.claimDailyGoalReward() > 0,
    })
  }

  // Haftalık hedef
  {
    s.ensureWeekly()
    const w = s.weekly
    const ready = !w.claimed && w.progress >= w.target
    rows.push({
      id: 'weekly', kind: 'weekly', icon: '🗓️', title: i18n.t('ref_rw_weekly'),
      sub: ready || w.claimed ? '' : fmt('ref_rw_left_fmt', { left: fmtMoney(Math.max(0, w.target - w.progress)) }),
      reward: fmtMoney(s.weeklyRewardPreview()), ready, claimed: w.claimed,
      pct: clampPct(w.progress, w.target), progress: `${fmtMoney(Math.min(w.progress, w.target))} / ${fmtMoney(w.target)}`, more: 0,
      claim: () => s.claimWeeklyReward() > 0,
    })
  }

  // Kampanya adımı
  {
    s.syncCampaignProgress()
    const step = currentCampaignStep(s.campaign)
    const chapter = chapterById(s.campaign.chapterId)
    if (step && chapter) {
      const unlocked = isChapterUnlocked(chapter, s.lifetimeTotalEarned, s.campaign.completedChapters)
      const cur = Math.max(s.campaign.stepProgress, campaignStepSnapshot(s, step))
      const ready = unlocked && cur >= step.target
      const parts: string[] = []
      if (step.rewardMoney > 0) parts.push(fmtMoney(step.rewardMoney))
      if (step.rewardBoostMinutes > 0) parts.push(fmt('ref_ach_boost_reward_fmt', { min: String(step.rewardBoostMinutes) }))
      rows.push({
        id: 'campaign', kind: 'campaign', icon: '📜', title: `${i18n.t('ref_rw_campaign')} · ${step.title}`,
        sub: !unlocked
          ? fmt('ref_rw_locked_unlock_fmt', { amount: fmtMoney(chapter.unlockAtTotalEarned) })
          : ready ? '' : step.description,
        reward: parts.join(' + ') || '+XP', ready, claimed: false,
        pct: unlocked ? clampPct(cur, step.target) : 0,
        progress: unlocked ? `${Math.min(cur, step.target)} / ${step.target}` : '', more: 0,
        claim: () => s.claimCampaignStep() !== null,
      })
    }
  }

  // Sezon
  {
    const ready = readySeasonTiers(s)
    if (ready.length > 0) {
      const first = ready[0]!
      const trackLbl = first.track === 'premium' ? ` · ${i18n.t('ref_rw_premium')}` : ''
      rows.push({
        id: `season:${first.tier}:${first.track}`, kind: 'season', icon: '🎖️',
        title: fmt('ref_rw_season_tier_fmt', { tier: String(first.tier) }) + trackLbl,
        sub: '', reward: seasonRewardText(first.tier, first.track), ready: true, claimed: false,
        pct: 100, progress: '', more: ready.length - 1,
        claim: () => s.claimSeasonTier(first.tier, first.track),
      })
    } else {
      const tier = currentTier(s.season.xp)
      const nextTier = Math.min(30, tier + 1)
      const tp = tierProgress(s.season.xp)
      const nextNeed = Math.max(0, Math.ceil(tp.needed - tp.current))
      rows.push({
        id: 'season', kind: 'season', icon: '🎖️',
        title: fmt('ref_rw_season_tier_fmt', { tier: String(nextTier) }),
        sub: fmt('ref_rw_season_xp_left_fmt', { xp: String(nextNeed) }),
        reward: seasonRewardText(nextTier, 'free'), ready: false, claimed: false,
        pct: Math.round(tp.pct), progress: `${Math.floor(tp.current)} / ${Math.ceil(tp.needed || xpForTier(nextTier))} XP`, more: 0,
        claim: () => false,
      })
    }
  }
  return rows
}

/** Alınabilir ödül sayısı (her görev, günlük, haftalık, kampanya adımı, her sezon kademesi 1 sayılır). */
export function countClaimables(s: GameState): number {
  let n = 0
  for (const m of s.missions ?? []) if (!m.claimed && m.progress >= m.target) n++
  if (!s.dailyGoalClaimed && s.dailyGoalEarned >= s.dailyGoalTarget()) n++
  s.ensureWeekly()
  if (!s.weekly.claimed && s.weekly.progress >= s.weekly.target) n++
  if (s.hasClaimableCampaignReward()) n++
  n += readySeasonTiers(s).length
  return n
}

/** Hazır her şeyi sırayla alır; alınan ödül sayısını döndürür. */
export function claimAllReady(s: GameState): number {
  let claimed = 0
  for (let guard = 0; guard < 300; guard++) {
    const row = buildRewardRows(s).find((r) => r.ready)
    if (!row) break
    if (!row.claim()) break
    claimed++
  }
  return claimed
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
  let lastCount = -1
  let timer: number | null = null
  let dirtyTimer: number | null = null
  let wasConnected = false
  let destroyed = false

  const eventInfo = (): { emoji: string; mult: string; durMs: number; left: number } | null => {
    const ev = s.getActiveGoldenEvent()
    if (!ev) return null
    const exp = (s as unknown as { activeEventExpires?: number }).activeEventExpires ?? 0
    const left = exp - Date.now()
    if (left <= 0) return null
    return { emoji: ev.emoji, mult: BOOST_MULT[ev.boostKind] ?? '2', durMs: ev.boostDurationMs, left }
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
  const onAchievementsPage = (): boolean => !!root.querySelector('.ref-ach-page')

  const chip = (cls: string, key: string, html: string): string =>
    `<button type="button" class="ref-opps__chip ${cls}" data-chip="${key}">${html}</button>`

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
    const count = countClaimables(s)
    const showHint = count > 0 && !onAchievementsPage()

    // Dış sayaç/rozet: yalnız sayı değişince bildir.
    if (count !== lastCount) {
      lastCount = count
      root.dispatchEvent(new CustomEvent('ref-claimables', { bubbles: true, detail: { count } }))
    }

    // Açık panelin içeriği artık geçersizse kapat.
    if (panel === 'event' && !ev) panel = null
    if (panel === 'invest' && !off) panel = null
    if (panel === 'boost' && pending === 0 && active.length === 0) panel = null

    const afford = off ? s.money >= off.o.cost : false
    const sig = [
      ev ? `e:${s.getActiveGoldenEvent()?.id}` : '', off ? `i:${off.o.id}:${afford ? 1 : 0}` : '',
      `p:${s.pendingBoosts.map((b) => b.id).join(',')}`, `a:${active.map((a) => a.mult).join(',')}`,
      `h:${showHint ? count : 0}`, `panel:${panel}`,
    ].join('|')

    if (!force && sig === lastSig) { tickTexts(); return }
    lastSig = sig

    const chips: string[] = []
    if (ev) {
      chips.push(chip('ref-opps__chip--gold ref-opps__chip--pulse', 'event',
        `<span class="ref-opps__emoji">${ev.emoji}</span><span>${esc(i18n.t('ref_rw_evt_label'))}</span><b data-t="event">${fmtClock(ev.left)}</b>`))
    }
    if (off) {
      chips.push(chip('ref-opps__chip--blue', 'invest',
        `<span class="ref-opps__emoji">${esc(off.o.emoji ?? '📈')}</span><span>${esc(i18n.t('ref_rw_inv_title'))}</span><b data-t="invest">${fmtClock(off.left)}</b>`))
    }
    if (pending > 0) {
      chips.push(chip('ref-opps__chip--teal', 'boost', `<span>${esc(fmt('ref_rw_boost_pending_fmt', { n: String(pending) }))}</span>`))
    }
    if (active.length > 0) {
      const top = active.reduce((a, b) => (b.left > a.left ? b : a))
      chips.push(chip('ref-opps__chip--active', 'boost',
        `<span class="ref-opps__emoji">⚡</span><span>${esc(fmt('ref_rw_income_mult_fmt', { mult: top.mult }))}</span><b data-t="boost">${fmtClock(top.left)}</b>`))
    }
    if (showHint) {
      chips.push(chip('ref-opps__chip--gold-soft', 'hint', `<span>${esc(fmt('ref_rw_ready_hint_fmt', { n: String(count) }))}</span>`))
    }
    stack.innerHTML = chips.join('')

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
        <div class="ref-opps__head"><span class="ref-opps__big">${ev.emoji}</span>
          <div class="ref-opps__ttl">${esc(i18n.t('ref_rw_evt_label'))}<small>${esc(fmt('ref_rw_evt_expires_fmt', { time: '\u0001' })).replace('\u0001', `<b data-t="event">${fmtClock(ev.left)}</b>`)}</small></div>
          <button type="button" class="ref-opps__x" data-act="close" aria-label="${esc(i18n.t('ref_rw_close'))}">✕</button></div>
        <p class="ref-opps__p">${esc(fmt('ref_rw_evt_desc_fmt', { mult: ev.mult, dur: fmtClock(ev.durMs) }))}</p>
        <button type="button" class="ref-opps__btn ref-opps__btn--primary" data-act="event-claim">${esc(i18n.t('ref_rw_evt_claim'))}</button>`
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
        <div class="ref-opps__head"><span class="ref-opps__big">⚡</span>
          <div class="ref-opps__ttl">${esc(i18n.t('ref_rw_boost_title'))}</div>
          <button type="button" class="ref-opps__x" data-act="close" aria-label="${esc(i18n.t('ref_rw_close'))}">✕</button></div>
        ${act.length ? `<div class="ref-opps__sec">${esc(i18n.t('ref_rw_boost_active_title'))}</div>
          ${act.map((a, i) => `<div class="ref-opps__row"><span class="ref-opps__emoji">${esc(a.emoji)}</span>
            <span class="ref-opps__grow">${esc(a.label)}<small>${esc(fmt('ref_rw_income_mult_fmt', { mult: a.mult }))}</small></span>
            <b data-t="active${i}">${fmtClock(a.left)}</b></div>`).join('')}` : ''}
        ${pend.map((b) => `<div class="ref-opps__row"><span class="ref-opps__emoji">${esc(b.emoji)}</span>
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
      if (k === 'hint') {
        root.dispatchEvent(new CustomEvent('ref-open', { bubbles: true, detail: { page: 'achievements' } }))
        return
      }
      panel = k === 'event' ? 'event' : k === 'invest' ? 'invest' : 'boost'
      render(true)
      return
    }
    const actEl = target.closest<HTMLElement>('[data-act]')
    if (!actEl || (actEl as HTMLButtonElement).disabled) return
    switch (actEl.dataset.act) {
      case 'close': closePanel(); break
      case 'event-claim':
        if (s.claimGoldenEvent()) { refToast(i18n.t('ref_rw_evt_added_toast'), 'ok'); doPersist() }
        panel = null; render(true)
        break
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
    if (ev.type === 'event_missed') refToast(i18n.t('ref_rw_evt_missed_toast'), 'err')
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
  }

  timer = window.setInterval(() => {
    if (root.isConnected) wasConnected = true
    else if (wasConnected) { teardown(); return }
    render()
  }, 500)
  if (root.isConnected) wasConnected = true
  render(true)
}
