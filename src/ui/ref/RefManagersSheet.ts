import { i18n, fmt } from '../../i18n'
import { artImg } from './refArt'
import type { GameState } from '../../game/GameState'
import { PRODUCERS, producerName, type ProducerDef } from '../../game/Economy'
import {
  NAMED_MANAGERS, namedManagerDef, managerDisplayName, managerSpecialty, managerApplicability,
  type NamedManagerDef,
} from '../../game/NamedManagers'
import { registerSheetDismiss, refToast, fmtMoneyTrim, formatSignedMoneyPerDay, escapeHtml } from './refShared'

/*
 * Menajer kadrosu (bottom sheet). Üç görünüm, tek kaynak = motor:
 *   list     : tüm menajerler (durum, maaş, nerede çalışıyor) + toplamlar + eylemler
 *   pickFirm : bir menajer için firma seç (ata / taşı / işe al)
 *   pickMgr  : bir firma için menajer seç (firma ayrıntısından açılır)
 *   confirm  : her eylemin GERÇEK etkisi (motorun previewManagerChange / managerHireStatus çıktısı) + onay
 * Gösterilen her sayı `data-n` ile ham değeri taşır; onaydan sonra gerçek durumla birebir eşleşir.
 */

export interface ManagersSheetOpts {
  state: GameState
  /** Firma merkezli mod: bu firma için menajer seç. */
  forFirmId?: string
  /** Liste yerine doğrudan bu menajerin "firma seç" görünümü (dikkat şeridi). */
  focusManagerId?: string
  /** Firma merkezli modda doğrudan mevcut menajerin "geri çek" onayını aç. */
  startTakeBack?: boolean
  /** Firma bağlantısına dokunulunca (sheet kapanır, sonra çağrılır). */
  openFirm?: (firmId: string) => void
  onPersist?: () => void
}

type Hire = ReturnType<GameState['managerHireStatus']>
type Act = 'takeback' | 'move' | 'assign' | 'fire'
type View =
  | { v: 'list' }
  | { v: 'pickFirm'; mid: string }
  | { v: 'pickMgr'; firmId: string }
  | { v: 'confirm'; mid: string; act: Act; to: string | null; back: View }

const defOfFirm = (id: string): ProducerDef | undefined => PRODUCERS.find((p) => p.id === id)
const firmName = (id: string): string => { const d = defOfFirm(id); return d ? producerName(d) : id }
const mname = (m: NamedManagerDef): string => escapeHtml(managerDisplayName(m))
const money = (n: number): string => fmtMoneyTrim(n)
const perDay = (n: number): string => `${money(n)}/${i18n.t('time_day')}`
/** Bir menajer işe alım bedelini bu günden uzun sürede geri ödüyorsa kartta uyarı çıkar (oyuncuya "pahalı" demek için). */
const MGR_PAYBACK_WARN_DAYS = 60
const TIER_KEY: Record<string, string> = { junior: 'mgr2_tier_junior', mid: 'mgr2_tier_mid', senior: 'mgr2_tier_senior', elite: 'mgr2_tier_elite' }

let current: { close: () => void } | null = null
export function closeManagersSheet(): void { current?.close() }

/** Firma kaydı kapanıp açıldığında tek bir sheet açık kalsın. */
export function openManagersSheet(opts: ManagersSheetOpts): void {
  current?.close()
  const s = opts.state
  const overlay = document.createElement('div')
  overlay.className = 'ref-trade-overlay ref-firm-overlay mgr2-overlay'
  const sheet = document.createElement('div')
  sheet.className = 'ref-trade-sheet ref-firm-sheet mgr2-sheet'
  sheet.setAttribute('role', 'dialog')
  sheet.setAttribute('aria-modal', 'true')
  overlay.appendChild(sheet)

  const root: View = opts.forFirmId ? { v: 'pickMgr', firmId: opts.forFirmId } : { v: 'list' }
  const curMgr = opts.forFirmId ? s.firmAssignedManager(opts.forFirmId) : undefined
  let view: View = opts.startTakeBack && curMgr ? { v: 'confirm', mid: curMgr, act: 'takeback', to: null, back: root }
    : opts.focusManagerId && !opts.forFirmId ? { v: 'pickFirm', mid: opts.focusManagerId } : root
  let busy = false
  let lastHtml = ''
  let pointerDown = false
  let unsub: (() => void) | null = null
  let cleanup: (() => void) | null = null
  let timer: number | null = null

  const close = (): void => {
    if (current?.close !== close) return
    overlay.remove()
    cleanup?.(); cleanup = null
    unsub?.(); unsub = null
    if (timer !== null) { clearTimeout(timer); timer = null }
    current = null
  }
  current = { close }
  cleanup = registerSheetDismiss(close)

  // ── Görünüm üreticileri ────────────────────────────────────────────────
  const head = (title: string, back: boolean): string => `
    <div class="ref-trade-handle"></div>
    <div class="ref-trade-head">
      ${back ? `<button class="mgr2-back" type="button" data-back>${i18n.t('mgr2_back')}</button>` : ''}
      <div class="ref-trade-title">${title}</div>
      <button class="ref-trade-close" type="button" data-close aria-label="${i18n.t('firmx_confirm_cancel')}">✕</button>
    </div>`

  const avatar = (m: NamedManagerDef): string => `<span class="mgr2-avatar" data-mgr-art="${m.id}" aria-hidden="true">${artImg({ group: 'yoneticiler', id: m.id, kind: 'portrait', size: 48, round: true, fallback: m.emoji })}</span>`
  /** Menajer kimliği. `specOverride`: belirli bir firma bağlamında GERÇEK etki metni (etiket yerine); yoksa uzmanlık + "yalnız tek firma" notu. */
  const idCell = (m: NamedManagerDef, specOverride?: string): string => `
    <div class="mgr2-card__id">
      <div class="mgr2-card__name">${mname(m)}${m.tier ? ` <span class="mgr2-tier" data-tier="${m.tier}">${i18n.t(TIER_KEY[m.tier] as Parameters<typeof i18n.t>[0])}</span>` : ''}</div>
      ${specOverride !== undefined
        ? `<div class="mgr2-card__spec">${specOverride}</div>`
        : `<div class="mgr2-card__spec">${escapeHtml(managerSpecialty(m))}</div><div class="mgr2-card__spec mgr2-card__spec--note">${i18n.t('hfix_mgr_one_firm')}</div>`}
    </div>`

  /** Bir firmada bu menajerin GERÇEK etkisi (motor önizlemesinden): gelir yüzdesi + brüt + maaş. */
  const hereLine = (st: Hire): string => {
    const pct = st.incomeBefore > 0 ? Math.round((st.incomeAfter / st.incomeBefore - 1) * 100) : 0
    return fmt('hfix_mgr_here_fmt', {
      pct: `${pct > 0 ? '+' : ''}${pct}%`, gross: formatSignedMoneyPerDay(st.grossDailyDelta), salary: perDay(st.salaryPerDay),
    })
  }

  /** Geri dönüş satırı: bedel / net günlük kazanç. 60 günden uzun veya hiç ödemiyorsa uyarı. */
  const paybackHtml = (cost: number, net: number): string => {
    if (cost <= 0) return ''
    if (net <= 0) return `<div class="mgr2-warn" role="note">${i18n.t('hfix_mgr_no_payback')}</div>`
    const days = Math.ceil(cost / net)
    return days > MGR_PAYBACK_WARN_DAYS
      ? `<div class="mgr2-warn" role="note">${fmt('hfix_mgr_payback_warn_fmt', { days: days > 999 ? '999+' : String(days), limit: String(MGR_PAYBACK_WARN_DAYS) })}</div>`
      : `<div class="mgr2-card__meta mgr2-payback">${fmt('hfix_mgr_payback_fmt', { days: String(days) })}</div>`
  }

  /** Henüz atanmamış menajer için en iyi firma (sahip olunan, uygun, menajersiz firmalar içinden net kazanca göre). Kısa süreli önbellek. */
  const bestCache = new Map<string, { at: number; v: { firmId: string; st: Hire } | null }>()
  const bestFirmFor = (mid: string): { firmId: string; st: Hire } | null => {
    const hit = bestCache.get(mid)
    if (hit && Date.now() - hit.at < 2500) return hit.v
    const m = namedManagerDef(mid)
    let best: { firmId: string; st: Hire } | null = null
    if (m) {
      for (const p of PRODUCERS) {
        if ((s.producers[p.id] ?? 0) <= 0 || managerApplicability(m, p.id, !!p.illegal) === null) continue
        if (s.firmAssignedManager(p.id)) continue
        const st = s.managerHireStatus(p.id, mid)
        if (!st.eligible) continue
        if (!best || st.netDailyDelta > best.st.netDailyDelta) best = { firmId: p.id, st }
      }
    }
    bestCache.set(mid, { at: Date.now(), v: best })
    return best
  }
  const bestHtml = (mid: string, hireCost: number): string => {
    const b = bestFirmFor(mid)
    if (!b) return `<div class="mgr2-card__meta">${i18n.t('hfix_mgr_no_firm')}</div>`
    return `<div class="mgr2-card__meta mgr2-best">${fmt('hfix_mgr_best_fmt', { firm: escapeHtml(firmName(b.firmId)), net: formatSignedMoneyPerDay(b.st.netDailyDelta) })}</div>`
      + paybackHtml(hireCost > 0 ? hireCost : b.st.reassignFee, b.st.netDailyDelta)
  }

  const reqLine = (r: { kind: string; need: number; have: number }): string => {
    const key = `mgr2_req_${r.kind}_fmt` as Parameters<typeof i18n.t>[0]
    const isMoney = r.kind === 'totalEarned'
    return fmt(key, { need: isMoney ? money(r.need) : String(r.need), have: isMoney ? money(r.have) : String(Math.floor(r.have)) })
  }

  const totalsHtml = (): string => {
    const t = s.managerTotals()
    const tile = (k: string, label: string, val: string): string =>
      `<div class="mgr2-tile"><span class="mgr2-tile__lbl">${label}</span><b class="mgr2-tile__val" data-k="${k}" data-n="${k === 'salary' ? t.salaryPerDay : t[k as 'hired']}">${val}</b></div>`
    return `<div class="mgr2-totals">
      ${tile('hired', i18n.t('mgr2_t_hired'), String(t.hired))}
      ${tile('working', i18n.t('mgr2_t_working'), String(t.working))}
      ${tile('idle', i18n.t('mgr2_t_idle'), String(t.idle))}
      ${tile('salary', i18n.t('mgr2_t_salary'), money(t.salaryPerDay))}
    </div>`
  }

  const listHtml = (): string => {
    const roster = s.managerRoster()
    const sec = (status: string, titleKey: string): string => {
      const rows = roster.filter((r) => r.status === status)
      if (rows.length === 0) return ''
      return `<section class="mgr2-sec" data-sec="${status}">
        <div class="mgr2-sec__title" role="heading" aria-level="3">${i18n.t(titleKey as Parameters<typeof i18n.t>[0])} <span class="mgr2-sec__n">${rows.length}</span></div>
        ${rows.map((r) => cardHtml(r)).join('')}
      </section>`
    }
    return head(i18n.t('mgr2_sheet_title'), root.v !== 'list') + totalsHtml()
      + sec('working', 'mgr2_sec_working') + sec('idle', 'mgr2_sec_idle')
      + sec('available', 'mgr2_sec_available') + sec('locked', 'mgr2_sec_locked')
  }

  const cardHtml = (r: ReturnType<GameState['managerRoster']>[number]): string => {
    const m = namedManagerDef(r.id)
    if (!m) return ''
    let status = ''
    let meta = ''
    let actions = ''
    let danger = ''
    if (r.status === 'working' && r.firmId) {
      status = `<button class="mgr2-firmlink" type="button" data-open-firm="${r.firmId}">${fmt('mgr2_works_at_fmt', { firm: escapeHtml(firmName(r.firmId)) })} <span aria-hidden="true">›</span></button>`
      const sum = s.assignedManagerSummary(r.firmId)
      meta = `<div class="mgr2-card__meta" data-k="sal-${m.id}" data-n="${r.salaryNow}">${sum
        ? `${i18n.t('ref_mgr_gross_daily')}: ${formatSignedMoneyPerDay(sum.grossDailyDelta)} · ${fmt('mgr2_salary_fmt', { amount: money(r.salaryNow) })} · ${i18n.t('ref_mgr_net_daily')}: ${formatSignedMoneyPerDay(sum.netDailyDelta)}`
        : fmt('mgr2_salary_fmt', { amount: money(r.salaryNow) })}</div>`
      actions = `<button class="mgr2-btn" type="button" data-act="move" data-mid="${m.id}">${i18n.t('mgr2_act_move')}</button>
                 <button class="mgr2-btn" type="button" data-act="takeback" data-mid="${m.id}">${i18n.t('mgr2_act_takeback')}</button>`
    } else if (r.status === 'idle') {
      status = `<div class="mgr2-card__state idle">${i18n.t('mgr2_status_idle')}</div>`
      meta = bestHtml(m.id, 0)
      actions = `<button class="mgr2-btn primary" type="button" data-act="assign" data-mid="${m.id}">${i18n.t('mgr2_act_assign')}</button>`
    } else if (r.status === 'available') {
      status = `<div class="mgr2-card__state new">${i18n.t('mgr2_status_new')} · ${fmt('mgr2_hire_cost_fmt', { cost: money(r.hireCost) })}</div>`
      meta = bestHtml(m.id, r.hireCost)
      actions = `<button class="mgr2-btn primary" type="button" data-act="assign" data-mid="${m.id}">${i18n.t('mgr2_act_hire')}</button>`
    } else {
      status = `<div class="mgr2-card__state locked">🔒 ${i18n.t('mgr2_status_locked')}</div>
        <ul class="mgr2-req">${r.missing.map((x) => `<li>${reqLine(x)}</li>`).join('')}</ul>
        <div class="mgr2-card__meta">${fmt('mgr2_hire_cost_fmt', { cost: money(r.hireCost) })}</div>`
    }
    if (r.hired) {
      danger = `<div class="mgr2-card__danger"><button class="mgr2-btn danger" type="button" data-act="fire" data-mid="${m.id}">${i18n.t('mgr2_act_fire')}</button></div>`
    }
    return `<div class="mgr2-card" data-mid="${m.id}" data-status="${r.status}">
      <div class="mgr2-card__head">${avatar(m)}${idCell(m)}</div>
      ${status}${meta}
      ${actions ? `<div class="mgr2-card__actions">${actions}</div>` : ''}
      ${danger}
    </div>`
  }

  /** Bir menajer için firma seçimi. */
  const pickFirmHtml = (mid: string): string => {
    const m = namedManagerDef(mid)
    if (!m) return head('', true)
    const hired = s.isNamedManagerHired(mid)
    const now = s.namedManagerAssignedFirm(mid)
    const rows: { id: string; html: string; sort: number }[] = []
    for (const p of PRODUCERS) {
      if ((s.producers[p.id] ?? 0) <= 0 || p.id === now) continue
      if (managerApplicability(m, p.id, !!p.illegal) === null) continue
      const pv = s.previewManagerChange(mid, p.id)
      // Satır, onay ekranıyla AYNI motor önizlemesinden: net = toplam gelir farkı − maaş farkı (eski firmanın kaybı dahil).
      const gross = pv.totalIncomeAfter - pv.totalIncomeBefore
      const salaryDelta = pv.salaryAfter - pv.salaryBefore
      const net = pv.netAfter - pv.netBefore
      const holder = s.firmAssignedManager(p.id)
      const holderDef = holder ? namedManagerDef(holder) : undefined
      const reasonKey = pv.reason === 'firm_has_manager' ? 'mgr2_reason_firm_has' : pv.reason === 'firm_level_required' ? 'ref_mgr_reason_firm_level'
        : pv.reason === 'insufficient' ? 'ref_mgr_reason_insufficient' : pv.reason === 'locked' ? 'mgr2_reason_locked' : 'ref_detail_manager_failed'
      const state = holderDef
        ? `<span class="mgr2-firm__now">${fmt('mgr2_firm_has_fmt', { name: mname(holderDef) })}</span>`
        : `<span class="mgr2-firm__free">${i18n.t('mgr2_firm_free')}</span>`
      const ok = pv.reason === 'ok' || pv.reason === 'insufficient'
      const oneOff = pv.fee + pv.hireCost
      const fxt = pv.ok || pv.reason === 'insufficient'
        ? `<div class="mgr2-firm__fx">${fmt('hfix_mgr_row_net_fmt', { net: formatSignedMoneyPerDay(net), gross: formatSignedMoneyPerDay(gross), salary: formatSignedMoneyPerDay(-salaryDelta) })}${oneOff > 0 ? ` · ${fmt('hfix_mgr_fee_fmt', { fee: money(oneOff) })}` : ''}</div>${paybackHtml(oneOff, net)}`
        : `<div class="mgr2-firm__why">${i18n.t(reasonKey as Parameters<typeof i18n.t>[0])}</div>`
      rows.push({
        id: p.id,
        sort: ok ? -net : 1e18 + p.tier,
        html: `<button class="mgr2-firm" type="button" data-pick-firm="${p.id}" ${pv.ok ? '' : 'disabled'}>
          <span class="mgr2-firm__emoji" aria-hidden="true">${artImg({ group: 'firmalar', id: p.id, kind: 'icon', size: 40, fallback: p.emoji })}</span>
          <span class="mgr2-firm__main"><span class="mgr2-firm__name">${escapeHtml(producerName(p))}</span>${state}${fxt}</span>
        </button>`,
      })
    }
    rows.sort((a, b) => a.sort - b.sort)
    if (rows.length && rows[0]!.sort < 0) rows[0]!.html = rows[0]!.html.replace('<span class="mgr2-firm__name">', `<span class="mgr2-firm__best">${i18n.t('hfix_mgr_best_badge')}</span><span class="mgr2-firm__name">`)
    const sub = hired
      ? (now ? `<div class="mgr2-note">${fmt('mgr2_works_at_fmt', { firm: escapeHtml(firmName(now)) })}</div>` : '')
      : `<div class="mgr2-note">${fmt('mgr2_hire_cost_fmt', { cost: money(s.namedManagerHireCost(mid)) })}</div>`
    return head(fmt('mgr2_pick_firm_title_fmt', { name: mname(m) }), true)
      + `<div class="mgr2-pickhead">${avatar(m)}${idCell(m)}</div>${sub}`
      + (rows.length ? `<div class="mgr2-firmlist">${rows.map((r) => r.html).join('')}</div>` : `<div class="mgr2-empty">${i18n.t('mgr2_pick_no_firm')}</div>`)
  }

  /** Bir firma için menajer seçimi (firma ayrıntısından). */
  const pickMgrHtml = (firmId: string): string => {
    const p = defOfFirm(firmId)
    if (!p) return head('', false)
    const cur = s.firmAssignedManager(firmId)
    const curDef = cur ? namedManagerDef(cur) : undefined
    let curHtml = ''
    if (curDef) {
      const sum = s.assignedManagerSummary(firmId)
      curHtml = `<section class="mgr2-sec" data-sec="current"><div class="mgr2-sec__title" role="heading" aria-level="3">${i18n.t('mgr2_detail_managed_by')}</div>
        <div class="mgr2-card" data-mid="${curDef.id}" data-status="working">
          <div class="mgr2-card__head">${avatar(curDef)}${idCell(curDef, sum ? hereLine(s.managerHireStatus(firmId, curDef.id)) : undefined)}</div>
          ${sum ? `<div class="mgr2-card__meta" data-k="sal-${curDef.id}" data-n="${sum.salaryPerDay}">${i18n.t('ref_mgr_gross_daily')}: ${formatSignedMoneyPerDay(sum.grossDailyDelta)} · ${fmt('mgr2_salary_fmt', { amount: money(sum.salaryPerDay) })}</div>` : ''}
          <div class="mgr2-card__actions"><button class="mgr2-btn" type="button" data-act="takeback" data-mid="${curDef.id}">${i18n.t('mgr2_act_takeback')}</button></div>
        </div></section>`
    }
    const cands = NAMED_MANAGERS
      .filter((m) => m.id !== cur && managerApplicability(m, firmId, !!p.illegal) !== null && (s.isNamedManagerHired(m.id) || s.managerUnlockStatus(m.id).unlocked))
      .map((m) => ({ m, st: s.managerHireStatus(firmId, m.id) }))
      .sort((a, b) => b.st.netDailyDelta - a.st.netDailyDelta)
    const cardOf = (m: NamedManagerDef, st: Hire): string => {
      const where = st.assignedFirmId
        ? `<div class="mgr2-card__state other">${fmt('mgr2_now_at_fmt', { firm: escapeHtml(firmName(st.assignedFirmId)) })}</div>`
        : st.alreadyHired ? `<div class="mgr2-card__state idle">${i18n.t('mgr2_status_idle')}</div>`
          : `<div class="mgr2-card__state new">${i18n.t('mgr2_status_new')} · ${fmt('mgr2_hire_cost_fmt', { cost: money(st.hireCost) })}</div>`
      const bonus = `<div class="mgr2-card__meta">${i18n.t('ref_mgr_gross_daily')}: ${formatSignedMoneyPerDay(st.grossDailyDelta)} · ${i18n.t('ref_mgr_daily_salary')}: ${perDay(st.salaryPerDay)} · ${i18n.t('ref_mgr_net_daily')}: ${formatSignedMoneyPerDay(st.netDailyDelta)}</div>${paybackHtml(st.hireCost + st.reassignFee, st.netDailyDelta)}`
      let lbl: string
      let enabled: boolean
      let why = ''
      if (st.assignedFirmId && st.assignedFirmId !== firmId) {
        // Başka firmada çalışıyor → taşıma önerilir (motor taşıma önizlemesiyle doğrular).
        const mv = s.previewManagerChange(m.id, firmId)
        enabled = mv.ok || mv.reason === 'insufficient'
        lbl = i18n.t('mgr2_act_move_here')
        if (!enabled) why = reasonText(mv.reason)
      } else {
        enabled = st.canAssign
        lbl = st.alreadyHired ? i18n.t('mgr2_act_here') : i18n.t('mgr2_act_hire_here')
        if (!enabled) why = reasonText(st.reason)
      }
      return `<div class="mgr2-card" data-mid="${m.id}" data-status="${st.assignedFirmId ? 'working' : st.alreadyHired ? 'idle' : 'available'}">
        <div class="mgr2-card__head">${avatar(m)}${idCell(m, hereLine(st))}</div>
        ${where}${bonus}
        ${why ? `<div class="mgr2-firm__why">${why}</div>` : ''}
        <div class="mgr2-card__actions"><button class="mgr2-btn primary" type="button" data-pick-mgr="${m.id}" ${enabled ? '' : 'disabled'}>${lbl}</button></div>
      </div>`
    }
    const hint = curDef ? `<div class="mgr2-note">${i18n.t('mgr2_pick_replace_hint')}</div>` : ''
    return head(fmt('mgr2_pick_mgr_title_fmt', { firm: escapeHtml(producerName(p)) }), false)
      + curHtml + hint
      + `<section class="mgr2-sec" data-sec="candidates">
          <div class="mgr2-sec__title" role="heading" aria-level="3">${i18n.t('mgr2_detail_candidates')}</div>
          ${cands.length ? cands.map((c) => cardOf(c.m, c.st)).join('') : `<div class="mgr2-empty">${i18n.t('mgr2_pick_no_mgr')}</div>`}
        </section>
        <div class="mgr2-footer"><button class="mgr2-btn" type="button" data-all>${i18n.t('mgr2_detail_all')}</button></div>`
  }

  const reasonText = (reason: string): string => {
    switch (reason) {
      case 'insufficient': return i18n.t('ref_mgr_reason_insufficient')
      case 'not_owned': return i18n.t('ref_mgr_reason_not_owned')
      case 'not_eligible': return i18n.t('ref_mgr_reason_not_eligible')
      case 'firm_level_required': return i18n.t('ref_mgr_reason_firm_level')
      case 'firm_has_manager': return i18n.t('mgr2_reason_firm_has')
      case 'locked': return i18n.t('mgr2_reason_locked')
      case 'same_firm': case 'already_here': return i18n.t('mgr2_reason_same')
      default: return i18n.t('mgr2_toast_fail')
    }
  }

  /** İki değer çifti: önce → sonra (ham değerler data-n ile). */
  const pair = (k: string, before: number, after: number, unit: boolean): string => {
    const f = (n: number): string => (unit ? perDay(n) : money(n))
    return `<b><span data-k="${k}-b" data-n="${before}">${f(before)}</span> → <span data-k="${k}-a" data-n="${after}">${f(after)}</span></b>`
  }
  const row = (label: string, inner: string, strong = false): string =>
    `<div class="ref-trade-row${strong ? ' strong' : ''}"><span>${label}</span>${inner}</div>`

  const confirmHtml = (c: Extract<View, { v: 'confirm' }>): string => {
    const m = namedManagerDef(c.mid)
    if (!m) return head('', true)
    const pv = s.previewManagerChange(c.mid, c.act === 'move' || c.act === 'assign' ? c.to : null)
    const to = c.to
    const title = c.act === 'takeback' ? fmt('mgr2_title_takeback_fmt', { name: mname(m) })
      : c.act === 'fire' ? fmt('mgr2_title_fire_fmt', { name: mname(m) })
        : c.act === 'move' ? fmt('mgr2_title_move_fmt', { name: mname(m), firm: escapeHtml(firmName(to ?? '')) })
          : pv.hireCost > 0 ? fmt('mgr2_title_hire_fmt', { name: mname(m), firm: escapeHtml(firmName(to ?? '')) })
            : fmt('mgr2_title_assign_fmt', { name: mname(m), firm: escapeHtml(firmName(to ?? '')) })
    const rows: string[] = []
    if (pv.from) rows.push(row(fmt('mgr2_row_firm_income_fmt', { firm: escapeHtml(firmName(pv.fromFirmId!)) }), pair('from', pv.from.before, pv.from.after, true)))
    if (pv.to) rows.push(row(fmt('mgr2_row_firm_income_fmt', { firm: escapeHtml(firmName(pv.toFirmId!)) }), pair('to', pv.to.before, pv.to.after, true)))
    rows.push(row(i18n.t('mgr2_row_total_income'), pair('total', pv.totalIncomeBefore, pv.totalIncomeAfter, true)))
    rows.push(row(i18n.t('mgr2_row_salary'), pair('salary', pv.salaryBefore, pv.salaryAfter, true)))
    rows.push(row(i18n.t('mgr2_row_net'), pair('net', pv.netBefore, pv.netAfter, true)))
    const dNet = pv.netAfter - pv.netBefore
    rows.push(row(i18n.t('mgr2_row_delta'), `<b data-k="delta" data-n="${dNet}">${formatSignedMoneyPerDay(dNet)}</b>`, true))
    if (pv.hireCost > 0) rows.push(row(i18n.t('mgr2_row_hire'), `<b data-k="hire" data-n="${pv.hireCost}">${money(pv.hireCost)}</b>`))
    if (pv.fee > 0) rows.push(row(i18n.t('mgr2_row_fee'), `<b data-k="fee" data-n="${pv.fee}">${money(pv.fee)}</b>`))
    if (pv.hireCost + pv.fee > 0) {
      const after = Math.max(0, Math.floor(s.money) - pv.hireCost - pv.fee)
      rows.push(row(i18n.t('firmx_cash_after'), `<b data-k="cash" data-n="${after}">${money(after)}</b>`))
    }
    const idleBench = pv.kind === 'bench' && !pv.from
    if (idleBench) rows.length = 0
    const bench = (): string => fmt('mgr2_note_bench_fmt', { fee: money(s.managerReassignFee(c.mid)) })
    const notes: string[] = []
    if (c.act === 'takeback') notes.push(bench())
    else if (c.act === 'fire') notes.push(fmt('mgr2_note_fire_fmt', { cost: money(s.namedManagerHireCost(c.mid)) }))
    else if (c.act === 'move') notes.push(fmt('mgr2_note_move_fmt', { fee: money(pv.fee) }))
    else if (pv.hireCost > 0) notes.push(i18n.t('mgr2_note_hire_once'))
    else notes.push(fmt('mgr2_note_assign_fmt', { fee: money(pv.fee) }))
    if (pv.autoBuyOffFirmId) notes.push(fmt('mgr2_note_autobuy_fmt', { firm: escapeHtml(firmName(pv.autoBuyOffFirmId)) }))
    const okLabel = c.act === 'takeback' ? i18n.t('mgr2_btn_takeback')
      : c.act === 'fire' ? i18n.t('mgr2_btn_fire')
        : c.act === 'move' ? fmt('mgr2_btn_move_fmt', { fee: money(pv.fee) })
          : pv.hireCost > 0 ? fmt('mgr2_btn_hire_fmt', { cost: money(pv.hireCost + pv.fee) })
            : fmt('mgr2_btn_assign_fmt', { fee: money(pv.fee) })
    const blocked = c.act !== 'fire' && !pv.ok
    return head(title, true)
      + `<div class="mgr2-pickhead">${avatar(m)}${idCell(m)}</div>`
      + (rows.length ? `<div class="ref-trade-preview mgr2-preview" data-testid="mgr-preview">${rows.join('')}</div>` : '')
      + notes.map((n) => `<div class="mgr2-note">${n}</div>`).join('')
      + (c.act === 'fire' ? `<div class="ref-sale-warn">⚠️ ${i18n.t('mgr2_warn_fire')}</div>` : '')
      + (blocked ? `<div class="ref-sale-warn">${reasonText(pv.reason)}</div>` : '')
      + `<div class="ref-confirm-actions">
          <button class="ref-confirm-cancel" type="button" data-back>${i18n.t('mgr2_cancel')}</button>
          <button class="ref-confirm-ok ${c.act === 'fire' ? 'danger' : 'buy'}" type="button" data-do ${blocked ? 'disabled' : ''}>${okLabel}</button>
        </div>`
  }

  const render = (force = false): void => {
    const html = view.v === 'list' ? listHtml() : view.v === 'pickFirm' ? pickFirmHtml(view.mid) : view.v === 'pickMgr' ? pickMgrHtml(view.firmId) : confirmHtml(view)
    if (!force && html === lastHtml) return
    lastHtml = html
    const top = sheet.scrollTop
    sheet.innerHTML = html
    sheet.scrollTop = top
  }
  const go = (v: View): void => { view = v; sheet.scrollTop = 0; render(true) }

  // ── Eylemler ─────────────────────────────────────────────────────────
  const perform = (c: Extract<View, { v: 'confirm' }>): void => {
    const m = namedManagerDef(c.mid)
    if (!m || busy) return
    busy = true
    window.setTimeout(() => { busy = false }, 600)
    let ok = false
    let toast = ''
    if (c.act === 'takeback') {
      ok = s.takeBackNamedManager(c.mid)
      toast = fmt('mgr2_toast_takeback_fmt', { name: managerDisplayName(m) })
    } else if (c.act === 'fire') {
      ok = s.fireNamedManager(c.mid)
      toast = fmt('mgr2_toast_fire_fmt', { name: managerDisplayName(m) })
    } else if (c.act === 'move' && c.to) {
      ok = s.moveNamedManager(c.mid, c.to).ok
      toast = fmt('mgr2_toast_move_fmt', { name: managerDisplayName(m), firm: firmName(c.to) })
    } else if (c.act === 'assign' && c.to) {
      const hired = s.isNamedManagerHired(c.mid)
      ok = s.assignFirmManager(c.to, c.mid).ok
      toast = fmt(hired ? 'mgr2_toast_assign_fmt' : 'mgr2_toast_hire_fmt', { name: managerDisplayName(m), firm: firmName(c.to) })
    }
    if (!ok) { refToast(i18n.t('mgr2_toast_fail'), 'err'); view = c.back; render(true); return }
    opts.onPersist?.()
    refToast(toast, 'ok')
    // Başlangıç görünümüne dön (firma merkezli modda ayrıntı sayfası zaten güncellenir; sheet kapanır).
    if (opts.forFirmId && root.v === 'pickMgr' && c.act !== 'fire') { close(); return }
    view = root
    sheet.scrollTop = 0
    render(true)
  }

  overlay.addEventListener('pointerdown', () => { pointerDown = true })
  const up = (): void => { pointerDown = false }
  overlay.addEventListener('pointerup', up)
  overlay.addEventListener('pointercancel', up)

  overlay.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement
    if (t === overlay || t.closest('[data-close]')) { close(); return }
    if (t.closest('[data-back]')) {
      if (view.v === 'confirm') go(view.back)
      else go(root)
      return
    }
    const open = t.closest<HTMLElement>('[data-open-firm]')
    if (open) { const id = open.dataset.openFirm!; close(); opts.openFirm?.(id); return }
    if (t.closest('[data-all]')) { go({ v: 'list' }); return }
    const actBtn = t.closest<HTMLButtonElement>('[data-act]')
    if (actBtn && !actBtn.disabled) {
      const mid = actBtn.dataset.mid!
      const act = actBtn.dataset.act as 'move' | 'takeback' | 'assign' | 'fire'
      const back = view
      if (act === 'takeback' || act === 'fire') go({ v: 'confirm', mid, act, to: null, back })
      else go({ v: 'pickFirm', mid })
      return
    }
    const pf = t.closest<HTMLButtonElement>('[data-pick-firm]')
    if (pf && !pf.disabled && view.v === 'pickFirm') {
      const mid = view.mid
      const act: Act = s.namedManagerAssignedFirm(mid) ? 'move' : 'assign'
      go({ v: 'confirm', mid, act, to: pf.dataset.pickFirm!, back: view })
      return
    }
    const pm = t.closest<HTMLButtonElement>('[data-pick-mgr]')
    if (pm && !pm.disabled && view.v === 'pickMgr') {
      const mid = pm.dataset.pickMgr!
      const act: Act = s.namedManagerAssignedFirm(mid) ? 'move' : 'assign'
      go({ v: 'confirm', mid, act, to: view.firmId, back: view })
      return
    }
    if (t.closest('[data-do]') && view.v === 'confirm') perform(view)
  })

  // Canlı güncelleme: yalnız liste/seçim görünümleri (onay ekranı donuk kalır → gösterilen = uygulanan).
  unsub = s.subscribe((ev) => {
    if (ev.type !== 'money_changed' && ev.type !== 'purchase') return
    if (timer !== null || view.v === 'confirm') return
    timer = window.setTimeout(() => {
      timer = null
      if (!pointerDown && view.v !== 'confirm') render()
    }, 400)
  })

  document.body.appendChild(overlay)
  render(true)
}
