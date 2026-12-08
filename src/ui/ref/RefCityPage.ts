import './pages/city.css'
import { i18n, fmt } from '../../i18n'
import { artImg, artCover } from './refArt'
import type { GameState } from '../../game/GameState'
import { PRODUCERS, producerName, type ProducerDef } from '../../game/Economy'
import { cityLabel, type CityId, type CityLogEntry } from '../../game/ExpansionMap'
import {
  BRANCH_MAX_LEVEL, BRANCH_MIN_UNITS, TIER_PCT, TIER_BONUS, branchEligible, firmSector,
  type BranchPreview, type ShareInfo,
} from '../../game/Cities'
import { RIVAL_FAMILY_DEFS, isRivalUnlocked, attitudeLabel, rivalFamilyName, type RivalFamilyState } from '../../game/Rivals'
import { COUNTRIES, countryDisplayName } from '../../game/Countries'
import { registerSheetDismiss, refToast, fmtMoney, fmtMoneyTrim, escapeHtml } from './refShared'

/*
 * Şehir ayrıntısı (bottom sheet): kapak, pazar payı + eşikler, güçlü sektörler, şubeler (aç / yükselt),
 * bu şehirdeki rakipler ve eylemleri, son gelişmeler. Gösterilen her bedel / gelir / pay, motorun
 * `branchPreview` / `rivalCityImpact` / `takeoverStatus` çıktısıdır; düğmeler aynı bedeli `quote` olarak motora geri verir.
 * Ham sayılar `data-n` ile taşınır (ölçüm testi).
 */

export interface CitySheetOpts {
  state: GameState
  cityId: CityId
  /** Dikkat şeridinden gelen: bu firmanın satırı kısa süre vurgulanır. */
  focusProducerId?: string
  onClose?: () => void
}

const SECTOR_KEY: Record<string, string> = {
  retail: 'city2_sec_retail', industry: 'city2_sec_industry', tech: 'city2_sec_tech', finance: 'city2_sec_finance',
  media: 'city2_sec_media', politics: 'city2_sec_politics', luxury: 'city2_sec_luxury', science: 'city2_sec_science', sport: 'city2_sec_sport',
}

export function sectorLabel(sector: string): string {
  const k = SECTOR_KEY[sector]
  return k ? i18n.t(k as Parameters<typeof i18n.t>[0]) : sector
}

const perDay = (n: number): string => fmt('city2_per_day', { amount: fmtMoneyTrim(n) })

export function rivalName(id: string): string {
  const def = RIVAL_FAMILY_DEFS.find((d) => d.id === id)
  return def ? rivalFamilyName(def) : id
}

/** Pay çubuğu: parça başına renk + desen + (≥12 px) etiket; eşik çizgileri %25/50/75. */
export function shareBarHtml(info: ShareInfo, opts: { compact?: boolean; ticks?: boolean } = {}): string {
  let ri = 0
  const segs = info.rows.filter((r) => r.pct > 0).map((r) => {
    const cls = r.id === 'player' ? 'cc-seg cc-seg--p' : r.id === 'others' ? 'cc-seg cc-seg--o' : `cc-seg cc-seg--r${ri++ % 3}`
    const label = r.id === 'player' && r.pct >= 12 && !opts.compact ? `<span class="cc-seg__t">${r.pct}%</span>` : ''
    return `<i class="${cls}" style="flex:${r.pct} 1 0" data-id="${escapeHtml(r.id)}">${label}</i>`
  }).join('')
  const ticks = opts.ticks === false ? '' : TIER_PCT.map((p) => `<b class="cc-tick" style="inset-inline-start:${p}%" aria-hidden="true"></b>`).join('')
  return `<div class="cc-bar${opts.compact ? ' cc-bar--sm' : ''}" role="img" aria-label="${escapeHtml(legendText(info))}">${segs}${ticks}</div>`
}

function legendText(info: ShareInfo): string {
  return info.rows.filter((r) => r.pct > 0).map((r) => `${rowName(r.id)} ${r.pct}%`).join(', ')
}

function rowName(id: string): string {
  return id === 'player' ? i18n.t('city2_d_you') : id === 'others' ? i18n.t('city2_d_local') : rivalName(id)
}

/** Pay çubuğunun altındaki renk + ad + yüzde göstergesi (renk tek başına anlam taşımaz). */
export function shareLegendHtml(info: ShareInfo): string {
  let ri = 0
  return `<ul class="cc-legend">${info.rows.filter((r) => r.pct > 0).map((r) => {
    const cls = r.id === 'player' ? 'cc-seg--p' : r.id === 'others' ? 'cc-seg--o' : `cc-seg--r${ri++ % 3}`
    return `<li><i class="cc-sw ${cls}" aria-hidden="true"></i><span>${escapeHtml(rowName(r.id))}</span><b>${r.pct}%</b></li>`
  }).join('')}</ul>`
}

let current: { close: () => void } | null = null
export function closeCitySheet(): void { current?.close() }

/** Şehir ayrıntısını aç (tek sheet; yenisi eskisini kapatır). */
export function openCitySheet(opts: CitySheetOpts): void {
  current?.close()
  const s = opts.state
  const cityId = opts.cityId
  const meta = s.cityMetaOf(cityId)
  const overlay = document.createElement('div')
  overlay.className = 'ref-trade-overlay ref-firm-overlay cc-overlay'
  const sheet = document.createElement('div')
  sheet.className = 'ref-trade-sheet ref-firm-sheet cc-sheet'
  sheet.setAttribute('role', 'dialog')
  sheet.setAttribute('aria-modal', 'true')
  overlay.appendChild(sheet)

  let focusPid = opts.focusProducerId ?? null
  let lockedOpen = false
  let busy = false
  let pointerDown = false
  let lastHtml = ''
  let unsub: (() => void) | null = null
  let cleanup: (() => void) | null = null
  let timer: number | null = null
  const lastTap = new Map<string, number>()

  const close = (): void => {
    if (current?.close !== close) return
    overlay.remove()
    cleanup?.(); cleanup = null
    unsub?.(); unsub = null
    if (timer !== null) { clearTimeout(timer); timer = null }
    current = null
    opts.onClose?.()
  }
  current = { close }
  cleanup = registerSheetDismiss(close)

  const defOf = (id: string): ProducerDef | undefined => PRODUCERS.find((p) => p.id === id)

  /* ── Bölümler ───────────────────────────────────────────────── */

  const coverHtml = (): string => {
    const cDef = COUNTRIES.find((c) => c.id === meta.country)
    const scrim = `<b class="cc-cover__name">${escapeHtml(cityLabel(cityId))}</b><span class="cc-cover__sub">${cDef?.flag ?? ''} ${escapeHtml(countryDisplayName(meta.country))}</span>`
    return `<div class="cc-cover">${artCover({ group: meta.art.group, id: meta.art.id, fallback: meta.emoji, scrim })}</div>`
  }

  const shareHtml = (info: ReturnType<GameState['cityShare']>): string => {
    const tiers = TIER_PCT.map((_p, i) => {
      const reached = info.tier >= i + 1
      const txt = fmt(`city2_tier${i + 1}` as 'city2_tier1', { pct: Math.round(TIER_BONUS[i]! * 100) })
      return `<li class="cc-tier${reached ? ' is-on' : ''}" data-tier="${i + 1}">
        <span class="cc-tier__mark" aria-hidden="true">${reached ? '✓' : '○'}</span>
        <span class="cc-tier__txt">${escapeHtml(txt)}</span>
        <span class="cc-tier__st">${reached ? i18n.t('city2_tier_reached') : i18n.t('city2_tier_pending')}</span>
      </li>`
    }).join('')
    const title = info.tier >= 3 ? i18n.t('city2_dominant') : info.tier >= 2 ? i18n.t('city2_leader') : ''
    return `<section class="cc-sec">
      <div class="cc-sec__head"><h3>${i18n.t('city2_d_share')}</h3><b class="cc-pill" data-n="${info.pct}">${fmt('city2_share_pct', { pct: info.pct })}${title ? ` · ${title}` : ''}</b></div>
      ${shareBarHtml(info)}
      <div class="cc-ticklbl" aria-hidden="true"><span style="inset-inline-start:25%">25</span><span style="inset-inline-start:50%">50</span><span style="inset-inline-start:75%">75</span></div>
      ${shareLegendHtml(info)}
      <h4 class="cc-sub">${i18n.t('city2_d_tiers')}</h4>
      <ul class="cc-tiers">${tiers}</ul>
    </section>`
  }

  const statsHtml = (nBranches: number, income: number): string => `
    <div class="cc-stats">
      <div class="cc-stat"><span>${i18n.t('city2_d_branches')}</span><b data-n="${nBranches}">${nBranches}</b></div>
      <div class="cc-stat"><span>${i18n.t('city2_d_income')}</span><b data-n="${income}">${perDay(income)}</b></div>
      <div class="cc-stat"><span>${i18n.t('city2_d_size')}</span><b>×${meta.size.toFixed(2).replace(/\.?0+$/, '')}</b></div>
    </div>
    <div class="cc-sectors"><span class="cc-sectors__lbl">${i18n.t('city2_d_sectors')}</span>${meta.sectors.map((x) => `<span class="cc-chip">★ ${sectorLabel(x)}</span>`).join('')}</div>`

  const firmRow = (def: ProducerDef, pv: BranchPreview): string => {
    const star = pv.sector ? `<span class="cc-chip cc-chip--star">★ ${i18n.t('city2_b_star')}</span>` : ''
    const icon = artImg({ group: 'firmalar', id: def.id, kind: 'icon', size: 40, fallback: def.emoji })
    const focus = focusPid === def.id ? ' is-focus' : ''
    const att = ` data-att="city_branch" data-att-sub="${cityId}:${def.id}"`
    const head = (meta2: string): string => `<div class="cc-brow__head"><span class="cc-brow__ico" aria-hidden="true">${icon}</span><div class="cc-brow__main"><div class="cc-brow__name">${escapeHtml(producerName(def))} ${star}</div><div class="cc-brow__meta">${meta2}</div></div></div>`
    if (pv.status === 'max') {
      return `<div class="cc-brow${focus}" data-pid="${def.id}"${att}>${head(`${fmt('city2_b_level', { level: pv.level, max: BRANCH_MAX_LEVEL })} · ${i18n.t('city2_b_max')}`)}</div>`
    }
    if (pv.status === 'open' || pv.status === 'upgrade') {
      const isUp = pv.status === 'upgrade'
      const label = isUp ? fmt('city2_b_upgrade', { level: pv.toLevel }) : i18n.t('city2_b_open')
      const meta2 = isUp ? fmt('city2_b_level', { level: pv.level, max: BRANCH_MAX_LEVEL }) : `${fmt('city2_b_need', { need: BRANCH_MIN_UNITS, have: pv.owned }).replace(/\s*\(.*\)$/, '')}`
      const dis = pv.afford ? '' : ' disabled'
      const miss = pv.afford ? '' : `<span class="cc-btn__miss">${fmt('ref_empire_missing_fmt', { amount: fmtMoney(Math.ceil(pv.cost - s.money)) })}</span>`
      return `<div class="cc-brow${focus}" data-pid="${def.id}"${att}>${head(isUp ? meta2 : `${pv.owned} ${i18n.t('ref_profile_units')}`)}
        <button class="cc-btn${pv.afford ? '' : ' is-off'}" type="button" data-act="${isUp ? 'upgrade' : 'open'}" data-pid="${def.id}" data-quote="${pv.cost}" data-n="${pv.cost}" data-gain="${pv.gain}" data-from="${pv.pctFrom}" data-to="${pv.pctTo}"${dis}>
          <span class="cc-btn__l1">${label} · ${fmtMoneyTrim(pv.cost)}</span>
          <span class="cc-btn__l2">${fmt('city2_b_gain_pct', { gain: fmtMoneyTrim(pv.gain), from: pv.pctFrom, to: pv.pctTo })}</span>${miss}
        </button></div>`
    }
    // need_units
    return `<div class="cc-brow cc-brow--need" data-pid="${def.id}">${head(fmt('city2_b_need', { need: BRANCH_MIN_UNITS, have: pv.owned }))}</div>`
  }

  const branchesHtml = (): string => {
    const owned = PRODUCERS.filter((p) => (s.producers[p.id] ?? 0) > 0 && branchEligible(p))
    const incMap = s.branchIncomeMap([...owned.map((p) => p.id)])
    const curTotal = s.branchIncomeTotal()
    const rows = owned.map((def) => ({ def, pv: s.branchPreview(def.id, cityId, incMap, curTotal) }))
    const have = rows.filter((r) => r.pv.level > 0)
    const can = rows.filter((r) => r.pv.level === 0 && r.pv.status === 'open').sort((a, b) => a.pv.payback - b.pv.payback)
    const need = rows.filter((r) => r.pv.status === 'need_units')
    have.sort((a, b) => b.pv.level - a.pv.level)
    const parts: string[] = []
    const ups = have.filter((r) => r.pv.status === 'upgrade').sort((a, b) => a.pv.payback - b.pv.payback)
    const maxed = have.filter((r) => r.pv.status === 'max')
    parts.push(...can.map((r) => firmRow(r.def, r.pv)))
    parts.push(...ups.map((r) => firmRow(r.def, r.pv)))
    parts.push(...maxed.map((r) => firmRow(r.def, r.pv)))
    // Uykudaki şubeler: firmanın hiç birimi kalmadı → şube silinmedi ama pazar payı/kademe vermez; firma yeniden alınınca döner.
    for (const br of s.cityBranches(cityId)) {
      if ((s.producers[br.producerId] ?? 0) > 0) continue
      const d = PRODUCERS.find((p) => p.id === br.producerId)
      if (!d) continue
      const ic = artImg({ group: 'firmalar', id: d.id, kind: 'icon', size: 40, fallback: d.emoji })
      parts.push(`<div class="cc-brow cc-brow--need" data-pid="${d.id}"><div class="cc-brow__head"><span class="cc-brow__ico" aria-hidden="true">${ic}</span><div class="cc-brow__main"><div class="cc-brow__name">${escapeHtml(producerName(d))}</div><div class="cc-brow__meta">${fmt('city2_b_level', { level: br.level, max: BRANCH_MAX_LEVEL })} · ${i18n.t('bal_city_dormant')}</div></div></div></div>`)
    }
    if (need.length > 0) {
      parts.push(`<button class="cc-more" type="button" data-act="toggle-need" aria-expanded="${lockedOpen}">${fmt('city2_b_locked_n', { n: need.length })} · ${lockedOpen ? i18n.t('city2_b_hide') : i18n.t('city2_b_show')}</button>`)
      if (lockedOpen) parts.push(...need.map((r) => firmRow(r.def, r.pv)))
    }
    if (rows.length === 0 || (can.length === 0 && have.length === 0 && need.length === 0 && s.cityBranches(cityId).length === 0)) {
      parts.push(`<p class="cc-empty">${fmt('city2_b_none', { need: BRANCH_MIN_UNITS })}</p>`)
    }
    return `<section class="cc-sec"><div class="cc-sec__head"><h3>${i18n.t('city2_d_branches')}</h3></div><p class="cc-note">${i18n.t('city2_d_branches_sub')}</p><div class="cc-brows">${parts.join('')}</div></section>`
  }

  const rivalHtml = (): string => {
    const taken = s.cities.taken?.[cityId] ?? []
    const info = s.cityShare(cityId)
    const rows = meta.rivals.map((mr) => {
      const rv: RivalFamilyState | undefined = s.rivals.find((r) => r.id === mr.id)
      const def = RIVAL_FAMILY_DEFS.find((d) => d.id === mr.id)
      if (!rv || !def) return ''
      const pct = info.rows.find((r) => r.id === mr.id)?.pct ?? 0
      const met = isRivalUnlocked(rv.id, s.totalEarned)
      const gone = rv.relation === 'merged'
      const tk = taken.includes(rv.id)
      let status = attitudeLabel(rv.attitude)
      if (gone) status = i18n.t('city2_r_merged')
      else if (tk) status = i18n.t('city2_r_taken')
      else if (rv.relation === 'allied') status = i18n.t('city2_r_allied')
      else if (rv.relation === 'bankrupt') status = i18n.t('city2_r_bankrupt')
      let actions = ''
      if (!met) {
        actions = `<p class="cc-note">${fmt('city2_r_unmet', { goal: fmtMoney(def.minPlayerEarned) })}</p>`
      } else if (!gone && !tk && rv.relation !== 'bankrupt') {
        const effect = (act: 'lobby' | 'coop'): string => {
          const e = s.rivalCityImpact(rv.id, act).find((x) => x.cityId === cityId)
          return e ? fmt('city2_r_effect', { from: e.from, to: e.to }) : ''
        }
        const lobbyCost = s.rivalLobbyCost(rv.id)
        const coopCost = s.rivalCooperateCost()
        const btn = (act: string, label: string, cost: number, eff: string, extra = ''): string => {
          const can = s.money >= cost
          return `<button class="cc-btn cc-btn--sm${can ? '' : ' is-off'}" type="button" data-act="${act}" data-rival="${rv.id}" data-quote="${cost}" data-n="${cost}"${can ? '' : ' disabled'}${extra}>
            <span class="cc-btn__l1">${label}</span><span class="cc-btn__l2">${eff}</span>${can ? '' : `<span class="cc-btn__miss">${fmt('ref_empire_missing_fmt', { amount: fmtMoney(Math.ceil(cost - s.money)) })}</span>`}</button>`
        }
        const tk3 = s.takeoverStatus(cityId, rv.id)
        const takeover = tk3.available
          ? btn('rv-takeover', fmt('city2_r_takeover', { cost: fmtMoneyTrim(tk3.cost) }), tk3.cost, fmt('city2_r_effect', { from: tk3.from, to: tk3.to }))
          : `<p class="cc-note">${i18n.t('city2_r_takeover_need')}</p>`
        actions = `<div class="cc-rv__acts">
          ${btn('rv-lobby', fmt('city2_r_lobby', { cost: fmtMoneyTrim(lobbyCost) }), lobbyCost, effect('lobby'))}
          ${btn('rv-coop', fmt('city2_r_coop', { cost: fmtMoneyTrim(coopCost) }), coopCost, effect('coop'))}
          ${takeover}
        </div>`
      }
      return `<div class="cc-rv" data-rival="${rv.id}">
        <div class="cc-rv__head"><span class="cc-rv__av" aria-hidden="true">${escapeHtml(rv.emoji)}</span>
          <div class="cc-rv__main"><b>${escapeHtml(rivalName(rv.id))}</b><span>${fmt('city2_r_share', { pct })} · ${escapeHtml(status)}</span></div></div>
        ${actions}</div>`
    }).join('')
    return `<section class="cc-sec"><div class="cc-sec__head"><h3>${i18n.t('city2_d_rivals')}</h3></div>${rows}</section>`
  }

  const logLine = (e: CityLogEntry): string => {
    const firm = e.producerId ? (defOf(e.producerId) ? producerName(defOf(e.producerId)!) : e.producerId) : ''
    const rival = e.rivalId ? rivalName(e.rivalId) : ''
    const n = e.n ?? 0
    switch (e.kind) {
      case 'open': return i18n.t('city2_log_open')
      case 'branch': return fmt('city2_log_branch', { firm })
      case 'upgrade': return fmt('city2_log_upgrade', { firm, level: n })
      case 'tier': return fmt('city2_log_tier', { pct: TIER_PCT[Math.max(0, n - 1)] ?? n })
      case 'counter': return fmt('city2_log_counter', { rival, pct: n })
      case 'handled': return fmt('city2_log_handled', { pct: n })
      case 'takeover': return fmt('city2_log_takeover', { rival, pct: n })
      case 'merge': return fmt('city2_log_merge', { rival, pct: n })
      case 'lobby': return fmt('city2_log_lobby', { rival, pct: n })
      default: return fmt('city2_log_coop', { rival, pct: n })
    }
  }

  const historyHtml = (): string => {
    const log = s.cityLog(cityId, 8)
    const body = log.length === 0
      ? `<p class="cc-empty">${i18n.t('city2_d_history_empty')}</p>`
      : `<ul class="cc-log">${log.map((e) => `<li><span class="cc-log__d">${fmt('city2_log_day', { day: e.day })}</span><span>${escapeHtml(logLine(e))}</span></li>`).join('')}</ul>`
    return `<section class="cc-sec"><div class="cc-sec__head"><h3>${i18n.t('city2_d_history')}</h3></div>${body}</section>`
  }

  const render = (force = false): void => {
    const info = s.cityShare(cityId)
    const nBranches = s.cityBranches(cityId).filter((b) => (s.producers[b.producerId] ?? 0) > 0).length
    const income = s.cityBranchIncome(cityId)
    const isHq = s.cities.activeCity === cityId
    const html = `
      <div class="ref-trade-handle"></div>
      <div class="ref-trade-head">
        <div class="ref-trade-title">${escapeHtml(meta.emoji)} ${escapeHtml(cityLabel(cityId))}${isHq ? ` <span class="cc-hq">${i18n.t('city2_hq')}</span>` : ''}</div>
        <button class="ref-trade-close" type="button" data-close aria-label="${i18n.t('city2_close')}">✕</button>
      </div>
      ${coverHtml()}
      ${shareHtml(info)}
      ${statsHtml(nBranches, income)}
      ${branchesHtml()}
      ${rivalHtml()}
      ${historyHtml()}
      ${isHq ? `<p class="cc-note cc-note--hq">${i18n.t('city2_hq_is')}</p>` : `<button class="cc-btn cc-btn--wide" type="button" data-act="hq">${i18n.t('city2_hq_set')}</button>`}`
    if (!force && html === lastHtml) return
    const top = sheet.scrollTop
    lastHtml = html
    sheet.innerHTML = html
    sheet.scrollTop = top
  }

  const gate = (key: string, ms = 450): boolean => {
    const now = Date.now()
    if (now - (lastTap.get(key) ?? 0) < ms) return false
    lastTap.set(key, now)
    return true
  }

  const settle = (ms = 400): void => {
    busy = true
    window.setTimeout(() => { busy = false }, ms)
  }

  const act = (btn: HTMLButtonElement): void => {
    const a = btn.dataset.act!
    const pid = btn.dataset.pid
    const quote = Number(btn.dataset.quote)
    const q = Number.isFinite(quote) ? quote : undefined
    if (a === 'hq') {
      if (s.setActiveCity(cityId)) refToast(fmt('city2_hq_toast', { city: cityLabel(cityId) }), 'ok')
      render(true)
      return
    }
    if (a === 'toggle-need') { lockedOpen = !lockedOpen; render(true); return }
    if (!gate(`${a}:${pid ?? btn.dataset.rival ?? ''}`) || busy) return
    const priceChanged = (): void => refToast(i18n.t('v4_emp_price_changed'), 'err')
    if (a === 'open' || a === 'upgrade') {
      const def = defOf(pid ?? '')
      if (!def) return
      const i0 = s.baselineIncomePerDay()
      const pv0 = s.branchPreview(def.id, cityId)
      const ok = a === 'open' ? s.openBranch(def.id, cityId, q) : s.upgradeBranch(def.id, cityId, q)
      if (ok) {
        const gain = s.baselineIncomePerDay() - i0
        const lvl = s.branchOf(def.id, cityId)?.level ?? 1
        refToast(a === 'open'
          ? fmt('city2_t_branch', { firm: producerName(def), city: cityLabel(cityId), gain: fmtMoneyTrim(gain) })
          : fmt('city2_t_upgrade', { firm: producerName(def), city: cityLabel(cityId), level: lvl, gain: fmtMoneyTrim(gain) }), 'ok')
        focusPid = null
        settle()
      } else if (pv0.afford && q !== undefined && Math.abs(q - pv0.cost) > 0) priceChanged()
      else refToast(i18n.t('ref_action_failed'), 'err')
      render(true)
      return
    }
    const rid = btn.dataset.rival
    if (!rid) return
    if (a === 'rv-lobby' || a === 'rv-coop') {
      const cur = a === 'rv-lobby' ? s.rivalLobbyCost(rid) : s.rivalCooperateCost()
      const ok = a === 'rv-lobby' ? s.rivalLobby(rid, q) : s.rivalCooperate(rid, q)
      if (ok) {
        const e = s.cityLog(cityId, 1)[0]
        refToast(fmt(a === 'rv-lobby' ? 'city2_log_lobby' : 'city2_log_coop', { rival: rivalName(rid), pct: e?.n ?? s.cityShare(cityId).pct }), 'ok')
        settle()
      } else if (q !== undefined && cur !== q && s.money >= cur) priceChanged()
      else refToast(i18n.t('ref_action_failed'), 'err')
      render(true)
      return
    }
    if (a === 'rv-takeover') {
      const ok = s.takeoverRivalInCity(cityId, rid, q)
      if (ok) { refToast(fmt('city2_t_takeover', { rival: rivalName(rid), city: cityLabel(cityId), pct: s.cityShare(cityId).pct }), 'ok'); settle() }
      else refToast(i18n.t('ref_action_failed'), 'err')
      render(true)
    }
  }

  sheet.addEventListener('pointerdown', () => { pointerDown = true })
  const up = (): void => { pointerDown = false }
  sheet.addEventListener('pointerup', up)
  sheet.addEventListener('pointercancel', up)
  overlay.addEventListener('click', (e) => {
    const t = e.target as HTMLElement
    if (t === overlay || t.closest('[data-close]')) { close(); return }
    const btn = t.closest<HTMLButtonElement>('button[data-act]')
    if (btn && !btn.disabled) act(btn)
  })

  // Canlı güncelleme: para / satın alma olaylarında en çok 400 ms'de bir; parmak basılıyken bekler.
  unsub = s.subscribe((ev) => {
    if (ev.type !== 'money_changed' && ev.type !== 'purchase') return
    if (timer !== null) return
    timer = window.setTimeout(() => {
      timer = null
      if (!pointerDown) render()
    }, 400)
  })

  document.body.appendChild(overlay)
  render(true)
  if (focusPid) {
    window.requestAnimationFrame(() => {
      const row = sheet.querySelector<HTMLElement>(`.cc-brow[data-pid="${CSS.escape(focusPid!)}"]`)
      row?.scrollIntoView({ block: 'center' })
    })
    window.setTimeout(() => { if (focusPid) { focusPid = null } }, 1500)
  }
}

/** Firma sektörünün çevirisi (ör. firma ayrıntısında "güçlü sektör" etiketi). */
export function firmSectorLabel(def: ProducerDef): string {
  return sectorLabel(firmSector(def))
}
