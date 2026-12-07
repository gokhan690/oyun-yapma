import './ref-ui.css'
import { type FirmData, type FirmStatus, firmHeroSrc } from './RefCard'
import { areaChartSvg, gaugeSvg, donutSvg, refToast, registerSheetDismiss, formatSignedMoneyPerDay, fmtMoney, fmtMoneyTrim } from './refShared'
import { i18n } from '../../i18n'
import type { GameState } from '../../game/GameState'
import { PRODUCERS, producerName, type ProducerDef } from '../../game/Economy'
import { fmt } from '../../i18n'
import { FIRM_MAX_LEVEL, firmLevelIncomeMult } from '../../game/FirmLevels'
import { hasManager } from '../../game/Managers'
import { firmUpgradesForProducer } from '../../game/FirmUpgrades'
import { modernizeCost } from '../../game/TechObsolescence'
import { FRANCHISE_CITIES, FRANCHISE_COST, FRANCHISE_UNLOCK_COUNT, type FranchiseCity } from '../../game/Franchise'
import {
  NAMED_MANAGERS, namedManagerDef, namedManagerFirmBonus,
  managerDisplayName, managerSpecialty, type NamedManagerId,
} from '../../game/NamedManagers'

/** Detay sayfasını gerçek GameState'e bağlayan opsiyonel bağlam. */
export interface FirmDetailLiveCtx {
  state: GameState
  producerId: string
  initialPanel?: 'manager' | 'franchise'
  /** Canlı aksiyon (level-up/manager/modernize) sonrası FirmData'yı güncel
   *  state'ten yeniden üretir → açık detay ekranı stale snapshot göstermez. */
  rebuild?: () => FirmData
  onPersist?: () => void
}

/*
 * Firma Detay sayfası.
 * KURAL: Tüm metin (name / slogan / level) firm verisinden DİNAMİK gelir.
 *
 * CANLI MOD (state var): gösterilen HER sayı motorun kendi fonksiyonlarından gelir
 * (producerIncome, firmLevelUpStatus, companyEconomySnapshot, managerHireStatus,
 * managerDailySalaryFor ...). Uydurma/tahmini istatistik yoktur. Sayfa açıkken state
 * olaylarına abone olur ve parmağın altından yeniden kurulmadan kendini tazeler.
 *
 * ÖNİZLEME MODU (state yok — yalnız mock): eski tahmini bölümler 'tahmini' etiketiyle kalır.
 */

// Tipik sektör gider dağılımı (yalnız ÖNİZLEME modu — gerçek gider kalemleri yok)
const EXPENSE_SPLIT = [
  { labelKey: 'ref_detail_expense_staff',  value: 42, color: 'var(--r-blue)' },
  { labelKey: 'ref_detail_expense_supply', value: 31, color: 'var(--r-gold)' },
  { labelKey: 'ref_detail_expense_rent',   value: 18, color: 'var(--r-teal)' },
  { labelKey: 'ref_detail_expense_other',  value: 9,  color: 'var(--r-muted-lt)' },
]

function firmStatusLabel(status: FirmStatus): string {
  if (status === 'karli')   return i18n.t('ref_firm_status_karli')
  if (status === 'buyuyor') return i18n.t('ref_firm_status_buyuyor')
  return i18n.t('ref_firm_status_riskli')
}

function stars(count: number, max = 5): string {
  return Array.from({ length: max }, (_, i) =>
    `<span class="${i < count ? 'on' : 'off'}">★</span>`
  ).join('')
}

function perfClass(pct: number): string {
  if (pct >= 70) return 'high'
  if (pct >= 45) return 'medium'
  return 'low'
}

// Deterministik hash (firma id → sayı) — yalnız önizleme modundaki tahmini eğri için
function hash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h
}

function firmTrend(id: string, growth: number): number[] {
  let s = hash(id) || 1
  const rnd = (): number => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >>> 8) / (1 << 23) }
  const slope = 0.6 + Math.min(1.6, growth / 11)
  const out: number[] = []
  let base = 38 + (hash(id) % 14)
  for (let i = 0; i < 14; i++) {
    base += slope + (rnd() - 0.42) * 5
    out.push(+Math.max(10, base).toFixed(1))
  }
  return out
}

function firmBranches(f: FirmData): { name: string; perf: number; income: number }[] {
  const n = Math.min(3, Math.max(1, Math.ceil(f.level / 3)))
  const weights = [0.5, 0.3, 0.2].slice(0, n)
  const wsum = weights.reduce((a, b) => a + b, 0)
  const nameKeys = ['ref_detail_branch_main', 'ref_detail_branch_2nd', 'ref_detail_branch_3rd']
  return weights.map((w, i) => ({
    name: i18n.t(nameKeys[i] as Parameters<typeof i18n.t>[0]),
    income: Math.round((f.income * w) / wsum),
    perf: Math.max(40, Math.min(96, f.performance - i * 9)),
  }))
}

/* ───────────────────────── Ortak: onay sayfası ─────────────────────────
 * Pahalı / geri alınamaz eylemler için (Max alım, yönetici işe alma, franchise,
 * erken açma). İkinci dokunuşu yutar; Vazgeç ile Onayla arasında ≥ 8px boşluk. */
export interface ConfirmRow { label: string; value: string; strong?: boolean }
export function openConfirmSheet(opts: {
  title: string
  rows: ConfirmRow[]
  note?: string
  warn?: string
  confirmLabel: string
  tone?: 'buy' | 'danger'
  onConfirm: () => void
}): void {
  const overlay = document.createElement('div')
  overlay.className = 'ref-trade-overlay ref-firm-overlay'
  const sheet = document.createElement('div')
  sheet.className = 'ref-trade-sheet ref-firm-sheet ref-confirm-sheet'
  overlay.appendChild(sheet)
  let done = false
  let cleanup: (() => void) | null = null
  const close = () => { overlay.remove(); cleanup?.(); cleanup = null }
  cleanup = registerSheetDismiss(close)
  sheet.innerHTML = `
    <div class="ref-trade-handle"></div>
    <div class="ref-trade-head">
      <div class="ref-trade-title">${opts.title}</div>
      <button class="ref-trade-close" type="button" data-cf-cancel aria-label="${i18n.t('firmx_confirm_cancel')}">✕</button>
    </div>
    <div class="ref-trade-preview">
      ${opts.rows.map((r) => `<div class="ref-trade-row${r.strong ? ' strong' : ''}"><span>${r.label}</span><b>${r.value}</b></div>`).join('')}
    </div>
    ${opts.note ? `<div class="ref-confirm-note">${opts.note}</div>` : ''}
    ${opts.warn ? `<div class="ref-sale-warn">⚠️ ${opts.warn}</div>` : ''}
    <div class="ref-confirm-actions">
      <button class="ref-confirm-cancel" type="button" data-cf-cancel>${i18n.t('firmx_confirm_cancel')}</button>
      <button class="ref-confirm-ok ${opts.tone === 'danger' ? 'danger' : 'buy'}" type="button" data-cf-ok>${opts.confirmLabel}</button>
    </div>`
  overlay.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement
    if (t === overlay || t.closest('[data-cf-cancel]')) { close(); return }
    if (t.closest('[data-cf-ok]')) {
      if (done) return            // çift dokunuş koruması
      done = true
      close()
      opts.onConfirm()
    }
  })
  document.body.appendChild(overlay)
}

type MgrStatus = ReturnType<GameState['managerHireStatus']>

/**
 * Otomatik alım anahtarı motor tarafından kabul edilir mi? Motorun kendi `toggleManagerAutoBuy` kuralı, yan etkileri
 * (emit/görev/gazete) susturulmuş ve `managerAutoBuy` kopyası üzerinde kuru çalıştırılır: oyun durumu DEĞİŞMEZ.
 * Böylece motor kuralı arayüzde kopyalanmaz; motor düzelince (isimli yönetici) kontrol kendiliğinden açılır.
 */
function autoBuyAccepted(s: GameState, producerId: string): boolean {
  try {
    const fn = (Object.getPrototypeOf(s) as { toggleManagerAutoBuy?: (id: string) => void }).toggleManagerAutoBuy
    if (typeof fn !== 'function') return true
    const probe = Object.create(s) as GameState
    const noop = (): void => {}
    for (const k of ['emit', 'updateMissionProgress', 'recordDailyEvent', 'addGazette', 'ensureDailyPlan']) {
      Object.defineProperty(probe, k, { value: noop, writable: true })
    }
    Object.defineProperty(probe, 'managerAutoBuy', { value: { ...s.managerAutoBuy }, writable: true })
    const before = !!probe.managerAutoBuy[producerId]
    fn.call(probe, producerId)
    return !!probe.managerAutoBuy[producerId] !== before
  } catch { return true }
}

/** Modernize sonrası günlük gelir (motorun producerIncome'u; bayrak geçici açılır). */
function modernizedIncome(s: GameState, def: ProducerDef): number {
  const prev = s.producerModernized[def.id]
  s.producerModernized[def.id] = true
  try { return Math.round(s.producerIncome(def)) } finally { if (prev) s.producerModernized[def.id] = prev; else delete s.producerModernized[def.id] }
}

export class RefFirmDetailPage {
  readonly el: HTMLElement
  private firm: FirmData | null = null
  /** Gerçek veriye bağlıysa (canlı oyun) — aksiyon butonları işlevsel olur. */
  private live?: FirmDetailLiveCtx

  /** Geri butonuna basılınca tetiklenir. */
  onBack?: () => void

  private liveEl: HTMLElement | null = null
  private liveSig = ''
  private unsub: (() => void) | null = null
  private refreshTimer: number | null = null
  private touching = false
  private lastTouchEnd = 0
  private gates = new Map<string, number>()

  constructor() {
    this.el = document.createElement('div')
    this.el.className = 'ref-shell ref-detail'
    this.el.hidden = true
    // Tek, delege edilmiş tıklama: iç HTML yeniden kurulsa bile bağlama kaybolmaz.
    this.el.addEventListener('click', (e) => this.onClick(e))
  }

  show(firm: FirmData, live?: FirmDetailLiveCtx): void {
    this.detach()
    this.firm = firm
    this.live = live
    this.render()
    this.el.hidden = false
    this.el.scrollTop = 0
    if (live) this.attach(live.state)
    if (live?.initialPanel === 'manager') {
      const def = this.liveDef()
      if (def) this.openManagerPanel(live.state, def)
    } else if (live?.initialPanel === 'franchise') {
      this.el.querySelector<HTMLElement>('[data-franchise-section]')?.scrollIntoView({ block: 'start' })
    }
  }

  private liveDef(): ProducerDef | undefined {
    if (!this.live) return undefined
    return PRODUCERS.find((p) => p.id === this.live!.producerId)
  }

  /** Aynı eylemin art arda iki dokunuşta iki kez işlenmesini engeller. */
  private gate(key: string, ms = 450): boolean {
    const now = performance.now()
    if ((this.gates.get(key) ?? 0) > now) return false
    this.gates.set(key, now + ms)
    return true
  }

  // ── Canlılık: state olayları + dokunma takibi ───────────────────────────
  private onPointerDown = (): void => { this.touching = true }
  private onPointerUp = (): void => { this.touching = false; this.lastTouchEnd = performance.now() }

  private attach(state: GameState): void {
    document.addEventListener('pointerdown', this.onPointerDown, true)
    document.addEventListener('pointerup', this.onPointerUp, true)
    document.addEventListener('pointercancel', this.onPointerUp, true)
    this.unsub = state.subscribe(() => this.scheduleRefresh(500))
  }

  private detach(): void {
    document.removeEventListener('pointerdown', this.onPointerDown, true)
    document.removeEventListener('pointerup', this.onPointerUp, true)
    document.removeEventListener('pointercancel', this.onPointerUp, true)
    this.touching = false
    this.unsub?.(); this.unsub = null
    if (this.refreshTimer !== null) { window.clearTimeout(this.refreshTimer); this.refreshTimer = null }
  }

  private scheduleRefresh(ms: number): void {
    if (this.refreshTimer !== null) return
    this.refreshTimer = window.setTimeout(() => { this.refreshTimer = null; this.softRefresh() }, ms)
  }

  /** Yalnız görünen değer değiştiyse yeniden kurar; parmak basılıyken ertelenir. */
  private softRefresh(): void {
    if (this.el.hidden || !this.live || !this.liveEl) return
    if (this.touching || performance.now() - this.lastTouchEnd < 350) { this.scheduleRefresh(250); return }
    const s = this.live.state
    const def = this.liveDef()
    if (!def) return
    if ((s.producers[def.id] ?? 0) <= 0) { this.onBack?.(); return }
    const html = this.liveBodyHtml()
    const sig = html.replace(/(data-missing-cost="[^"]*"[^>]*>)[^<]*/g, '$1')
    if (sig !== this.liveSig) {
      this.liveSig = sig
      const h = this.liveEl.offsetHeight
      const top = this.el.scrollTop
      this.liveEl.style.minHeight = `${h}px`
      this.liveEl.innerHTML = html
      this.el.scrollTop = top
      this.liveEl.style.minHeight = ''
    } else {
      // Yalnız "eksik ₺X" metinleri değişir → düğümleri yerinde güncelle.
      this.liveEl.querySelectorAll<HTMLElement>('[data-missing-cost]').forEach((n) => {
        const txt = fmt('firms_missing_fmt', { amount: fmtMoney(Math.max(0, Number(n.dataset.missingCost) - s.money)) })
        if (n.textContent !== txt) n.textContent = txt
      })
    }
    this.mgrRerender?.()
  }

  /** Canlı aksiyon sonrası: baştan kur (hero dahil). */
  private refreshLive(): void {
    if (this.live?.rebuild) this.firm = this.live.rebuild()
    const top = this.el.scrollTop
    this.render()
    this.el.scrollTop = top
  }

  hide(): void {
    this.el.hidden = true
    this.detach()
    this.closeManagerPanel()
    this.closeSalePanel()
  }

  mount(target: HTMLElement): void { target.appendChild(this.el) }

  private render(): void {
    const f = this.firm
    if (!f) return
    if (this.live) { this.renderLive(f); return }
    this.renderPreview(f)
  }

  /** CANLI: yalnız motor sayıları. */
  private renderLive(f: FirmData): void {
    this.el.innerHTML = `
      <div class="ref-detail-hero">
        <div class="ref-detail-hero__emoji" aria-hidden="true">${f.emoji}</div>
        <div class="ref-detail-hero__scrim"></div>
        <button class="ref-detail-back" type="button" aria-label="${i18n.t('ref_detail_back_button')}">‹</button>
        <div class="ref-detail-hero__title">
          <div class="ref-detail-name">${f.name}</div>
          ${f.slogan ? `<div class="ref-detail-slogan">${f.slogan}</div>` : ''}
        </div>
      </div>
      <div class="ref-body ref-detail-body">
        <div class="ref-detail-live"></div>
      </div>`
    this.liveEl = this.el.querySelector<HTMLElement>('.ref-detail-live')
    const html = this.liveBodyHtml()
    this.liveSig = html.replace(/(data-missing-cost="[^"]*"[^>]*>)[^<]*/g, '$1')
    if (this.liveEl) this.liveEl.innerHTML = html
  }

  private liveBodyHtml(): string {
    const def = this.liveDef()
    const s = this.live?.state
    if (!def || !s) return ''
    return this.liveHeaderHtml(s, def) + this.liveManageHtml(s, def) + this.liveUpgradeHtml(s, def)
      + this.liveAutoBuyHtml(s, def) + this.liveFranchiseHtml(s, def) + this.liveSellHtml(s, def)
  }

  /** Seviye + net günlük: motorun şirket ekonomisi anlık görüntüsünden. */
  private liveHeaderHtml(s: GameState, def: ProducerDef): string {
    const owned = s.producers[def.id] ?? 0
    const lv = s.producerLevel(def.id)
    const bd = s.companyEconomySnapshot().firmBreakdowns.find((b) => b.producerId === def.id)
    const gross = Math.round(bd?.grossIncome ?? s.producerIncome(def))
    const salary = Math.round(bd?.managerSalary ?? 0)
    const net = Math.round(bd?.netProfit ?? (gross - salary))
    const netCls = net < 0 ? ' neg' : ''
    return `
      <div class="ref-detail-id">
        <span class="ref-detail-lvl">${i18n.t('ref_detail_level_prefix')} ${lv}/${FIRM_MAX_LEVEL}</span>
        <span class="ref-detail-owned">×${owned}</span>
      </div>
      <div class="ref-detail-net${netCls}">
        <span class="ref-detail-net__lbl">${i18n.t('ref_detail_net_daily')}</span>
        <span class="ref-detail-net__val">${fmtMoney(net)}</span>
        <span class="ref-detail-net__sub">${salary > 0
          ? fmt('firmx_gross_minus_salary', { gross: fmtMoney(gross), salary: fmtMoney(salary) })
          : `${i18n.t('ref_detail_daily_income')}: ${fmtMoney(gross)}`}</span>
      </div>`
  }

  private upgradeStatusText(st: ReturnType<GameState['firmUpgradeStatus']>): string {
    if (st.purchased) return i18n.t('ref_detail_upgrade_owned')
    if (st.code === 'not_owned') return i18n.t('ref_detail_upgrade_not_owned')
    if (st.code === 'insufficient_money') {
      return `${i18n.t('ref_detail_upgrade_insufficient')} · <span data-missing-cost="${st.cost}">${fmt('firms_missing_fmt', { amount: fmtMoney(st.missingMoney) })}</span>`
    }
    if (st.code === 'already_purchased') return i18n.t('ref_detail_upgrade_already_owned')
    if (!st.canBuy) return i18n.t('ref_detail_upgrade_failed')
    return i18n.t('ref_detail_upgrade_buy')
  }

  private upgradeToastText(st: ReturnType<GameState['firmUpgradeStatus']>): string {
    return this.upgradeStatusText(st).replace(/<[^>]+>/g, '')
  }

  private liveUpgradeHtml(s: GameState, def: ProducerDef): string {
    const upgrades = firmUpgradesForProducer(def)
    if (upgrades.length === 0) return ''
    return `
      <div class="ref-detail-section-title">${i18n.t('ref_detail_upgrades_section')}</div>
      <div class="ref-detail-upgrades live">
        ${upgrades.map((u) => {
          const st = s.firmUpgradeStatus(def.id, u.id)
          const statusText = this.upgradeStatusText(st)
          const payback = st.paybackDays == null
            ? i18n.t('ref_detail_upgrade_payback_never')
            : `${st.paybackDays} ${i18n.t('time_days')}`
          return `
            <div class="ref-detail-upg live ${st.purchased ? 'owned' : ''}" data-upgrade-id="${u.id}">
              <div class="ref-detail-upg__head">
                <span class="ref-detail-upg__emoji">${u.emoji}</span>
                <div>
                  <div class="ref-detail-upg__lbl">${u.name}</div>
                  <div class="ref-detail-upg__desc">${u.description}</div>
                </div>
              </div>
              <div class="ref-detail-upg__metrics">
                <div><span>${i18n.t('ref_detail_upgrade_current_income')}</span><b>${fmtMoney(st.incomeBefore)}/${i18n.t('time_day')}</b></div>
                <div><span>${i18n.t('ref_detail_upgrade_after_income')}</span><b>${fmtMoney(st.incomeAfter)}/${i18n.t('time_day')}</b></div>
                <div><span>${i18n.t('ref_detail_upgrade_daily_delta')}</span><b class="inc">+${fmtMoney(st.dailyIncomeDelta)}/${i18n.t('time_day')}</b></div>
                <div><span>${i18n.t('ref_detail_upgrade_payback')}</span><b>${payback}</b></div>
              </div>
              <div class="ref-detail-upg__foot">
                <span class="ref-detail-upg__price">${fmtMoney(st.cost)}</span>
                <button class="ref-btn develop ref-detail-upg__buy" type="button" data-upgrade-buy="${u.id}" ${st.canBuy ? '' : 'disabled'}>${statusText}</button>
              </div>
            </div>
          `
        }).join('')}
      </div>`
  }

  /** Yönetim: seviye + modernize + yönetici + gelir özeti. */
  private liveManageHtml(s: GameState, def: ProducerDef): string {
    const lvStatus = s.firmLevelUpStatus(def)
    const lv = lvStatus.level
    const maxed = lvStatus.atMax
    const canLevel = lvStatus.canLevelUp
    const owned = s.producers[def.id] ?? 0

    const assignedId = s.firmAssignedManager(def.id)
    const assignedDef = assignedId ? namedManagerDef(assignedId) : undefined
    const genericManager = hasManager(s.managers, def.id)

    const pips = Array.from({ length: FIRM_MAX_LEVEL }, (_, i) =>
      `<span class="ref-prod-lvl-pip${i < lv ? ' on' : ''}"></span>`).join('')

    const lvDisabledReason = (!maxed && !canLevel && lvStatus.reason === 'insufficient')
      ? `<span class="ref-detail-develop-reason">${i18n.t('firms_insufficient')} · <span data-missing-cost="${lvStatus.cost}">${fmt('firms_missing_fmt', { amount: fmtMoney(Math.max(0, lvStatus.cost - s.money)) })}</span></span>` : ''
    const lvBtn = maxed
      ? `<div class="ref-detail-develop-wrap"><button class="ref-btn develop" type="button" disabled>${i18n.t('ref_detail_max_level_button')}</button></div>`
      : `<div class="ref-detail-develop-wrap"><button class="ref-btn develop" type="button" data-act="level" ${canLevel ? '' : 'disabled'}>
          <span class="ref-detail-develop-main">${fmt('ref_detail_develop_level_fmt', { lv: lvStatus.nextLevel, cost: fmtMoney(lvStatus.cost) })}</span>
          <span class="ref-detail-develop-preview">${fmt('firms_levelup_arrow_fmt', { from: String(lv), to: String(lvStatus.nextLevel) })} · ${fmtMoney(lvStatus.currentIncome)}→${fmtMoney(lvStatus.nextIncome)} · ${fmt('firms_levelup_income_pct_fmt', { pct: String(lvStatus.incomePct) })}</span>
        </button>${lvDisabledReason}</div>`

    // Modernize: bedel + etki + yetersiz bakiye nedeni (liste satırıyla aynı kaynak: modernizeCost)
    const isModern = !!s.producerModernized[def.id]
    let modBlock: string
    if (s.ipoCount <= 0) {
      modBlock = `<div class="ref-detail-develop-wrap"><button class="ref-btn modernize" type="button" disabled>${i18n.t('ref_detail_modernize_ipo_required')}</button></div>`
    } else if (isModern) {
      modBlock = `<div class="ref-detail-develop-wrap"><button class="ref-btn modernize" type="button" disabled>${i18n.t('ref_detail_modernized_done')}</button></div>`
    } else {
      const cost = modernizeCost(def, owned)
      const afford = s.money >= cost
      const nowInc = Math.round(s.producerIncome(def))
      const afterInc = modernizedIncome(s, def)
      modBlock = `<div class="ref-detail-develop-wrap"><button class="ref-btn modernize" type="button" data-act="modern" ${afford ? '' : 'disabled'}>
          <span class="ref-detail-develop-main">${fmt('firmx_mod_btn', { cost: fmtMoney(cost) })}</span>
          <span class="ref-detail-develop-preview">${fmt('firmx_mod_effect', { from: fmtMoney(nowInc), to: fmtMoney(afterInc) })}</span>
        </button>${afford ? '' : `<span class="ref-detail-develop-reason">${i18n.t('firms_insufficient')} · <span data-missing-cost="${cost}">${fmt('firms_missing_fmt', { amount: fmtMoney(Math.max(0, cost - s.money)) })}</span></span>`}</div>`
    }

    // Yönetici bloğu — motorun assignedManagerSummary'si (maaş, brüt/net katkı, gelir bonusu: tek kaynak)
    let manBlock: string
    const summary = assignedDef ? s.assignedManagerSummary(def.id) : null
    if (assignedDef && summary) {
      manBlock = `
        <div class="ref-mgr-current">
          <div class="ref-mgr-current__info">
            <span class="ref-mgr-current__emoji">${assignedDef.emoji}</span>
            <div>
              <div class="ref-mgr-current__name">${managerDisplayName(assignedDef)}</div>
              <div class="ref-mgr-current__bonus">${summary.grossDailyDelta > 0 ? `${i18n.t('ref_mgr_income_bonus')}: +%${summary.bonusPct} · ` : ''}${i18n.t('ref_mgr_gross_daily')}: ${formatSignedMoneyPerDay(summary.grossDailyDelta)}</div>
              <div class="ref-mgr-current__bonus ref-mgr-current__salary">${i18n.t('ref_mgr_daily_salary')}: −${fmtMoneyTrim(summary.salaryPerDay)}/${i18n.t('time_day')} · ${i18n.t('ref_mgr_net_daily')}: ${formatSignedMoneyPerDay(summary.netDailyDelta)}</div>
            </div>
          </div>
          <div class="ref-mgr-current__actions">
            <button class="ref-btn manager sm" type="button" data-act="manager-panel">${i18n.t('ref_mgr_change')}</button>
          </div>
        </div>`
    } else if (genericManager) {
      manBlock = `
        <div class="ref-mgr-current">
          <div class="ref-mgr-current__info">
            <span class="ref-mgr-current__emoji">🧑‍💼</span>
            <div>
              <div class="ref-mgr-current__name">${i18n.t('ref_mgr_generic_name')}</div>
            </div>
          </div>
          <button class="ref-btn manager sm" type="button" data-act="manager-panel">${i18n.t('ref_mgr_assign_named')}</button>
        </div>`
    } else {
      manBlock = `<button class="ref-btn manager" type="button" data-act="manager-panel">${i18n.t('ref_mgr_assign_button')}</button>`
    }

    const lvMult = firmLevelIncomeMult(lv)
    const actualIncome = Math.round(s.producerIncome(def))
    const unitIncome = Math.round(s.producerUnitIncome(def))
    const incomeBreakdown = owned > 0 ? `
      <div class="ref-detail-income-breakdown">
        <div class="ref-detail-ib-title">${i18n.t('ref_detail_income_summary')}</div>
        <div class="ref-detail-ib-row ref-detail-ib-row--total"><span>${i18n.t('firms_stat_total_income')}</span><b>${fmtMoney(actualIncome)}</b></div>
        <div class="ref-detail-ib-row"><span>${i18n.t('firms_stat_unit_income')}</span><b>${fmtMoney(unitIncome)}</b></div>
        <div class="ref-detail-ib-row"><span>${i18n.t('firms_stat_count')}</span><b>${owned}</b></div>
        <div class="ref-detail-ib-row"><span>${fmt('ref_detail_level_mult_fmt', { lv })}</span><b>×${lvMult.toFixed(2)}</b></div>
      </div>` : ''

    return `
      <div class="ref-detail-section-title">${fmt('ref_detail_management_fmt', { lv, max: FIRM_MAX_LEVEL })} ${lv > 1 ? `<span class="ref-detail-mult">×${lvMult.toFixed(2)} ${i18n.t('ref_detail_income_mult_suffix')}</span>` : ''}</div>
      <div class="ref-detail-lvl-pips">${pips}</div>
      <div class="ref-detail-actions live two">
        ${lvBtn}
        ${modBlock}
      </div>
      <div class="ref-mgr-block">${manBlock}</div>
      ${incomeBreakdown}`
  }

  /** Otomatik alım (yönetici atanmış firma). Motor reddediyorsa düğme kapalı ve neden yazılı. */
  private liveAutoBuyHtml(s: GameState, def: ProducerDef): string {
    if ((s.producers[def.id] ?? 0) <= 0) return ''
    const hasMgr = !!s.firmAssignedManager(def.id) || hasManager(s.managers, def.id)
    const on = !!s.managerAutoBuy[def.id]
    const engineOk = hasMgr && autoBuyAccepted(s, def.id)
    const price = fmtMoney(s.producerCostFor(def, s.producers[def.id] ?? 0, 1))
    const txt = !hasMgr
      ? i18n.t('firmx_autobuy_needs_mgr')
      : !engineOk ? i18n.t('firmx_autobuy_named_refused') : fmt('firmx_autobuy_desc', { price })
    return `
      <div class="ref-detail-section-title">${i18n.t('firmx_autobuy_title')}</div>
      <div class="ref-detail-card ref-autobuy" data-autobuy-section>
        <div class="ref-detail-card__txt">${txt}</div>
        <button class="ref-btn manager" type="button" data-act="autobuy" aria-pressed="${on}" ${engineOk ? '' : 'disabled'}>${on ? i18n.t('firmx_autobuy_turn_off') : i18n.t('firmx_autobuy_turn_on')}</button>
      </div>`
  }

  /** Franchise: şehir başına şube; motor kuralları (adet, itibar, bedel). */
  private liveFranchiseHtml(s: GameState, def: ProducerDef): string {
    const owned = s.producers[def.id] ?? 0
    if (owned <= 0) return ''
    const mine = s.franchises.filter((f) => f.producerId === def.id)
    const rows = FRANCHISE_CITIES.map((c) => {
      const open = mine.some((f) => f.city === c.id)
      let btn: string
      let reason = ''
      if (open) {
        btn = `<button class="ref-btn manager sm" type="button" disabled>✓ ${i18n.t('firmx_franchise_open_state')}</button>`
      } else if (!s.canOpenFranchise(def.id)) {
        btn = `<button class="ref-btn manager sm" type="button" disabled>${fmt('firmx_franchise_open', { cost: fmtMoney(FRANCHISE_COST) })}</button>`
        reason = fmt('firmx_franchise_need_units', { n: String(FRANCHISE_UNLOCK_COUNT), owned: String(owned) })
      } else if (s.reputation < c.repReq) {
        btn = `<button class="ref-btn manager sm" type="button" disabled>${fmt('firmx_franchise_open', { cost: fmtMoney(FRANCHISE_COST) })}</button>`
        reason = fmt('firmx_franchise_rep', { min: String(c.repReq), rep: String(Math.floor(s.reputation)) })
      } else if (!s.canAfford(FRANCHISE_COST)) {
        btn = `<button class="ref-btn manager sm" type="button" disabled>${fmt('firmx_franchise_open', { cost: fmtMoney(FRANCHISE_COST) })}</button>`
        reason = `${i18n.t('firms_insufficient')} · <span data-missing-cost="${FRANCHISE_COST}">${fmt('firms_missing_fmt', { amount: fmtMoney(Math.max(0, FRANCHISE_COST - s.money)) })}</span>`
      } else {
        btn = `<button class="ref-btn develop sm" type="button" data-franchise-open="${c.id}">${fmt('firmx_franchise_open', { cost: fmtMoney(FRANCHISE_COST) })}</button>`
      }
      return `<div class="ref-franchise-row">
          <div class="ref-franchise-row__info"><b>${c.label}</b>${reason ? `<span class="ref-franchise-row__reason">${reason}</span>` : ''}</div>
          ${btn}
        </div>`
    }).join('')
    return `
      <div class="ref-detail-section-title" data-franchise-section>${i18n.t('firmx_franchise_title')}${mine.length ? ` · ${fmt('firmx_franchise_count', { n: String(mine.length) })}` : ''}</div>
      <div class="ref-detail-card ref-franchise">
        <div class="ref-detail-card__txt">${fmt('firmx_franchise_desc', { n: String(FRANCHISE_UNLOCK_COUNT) })}</div>
        ${rows}
      </div>`
  }

  /** Satış — acil/sık eylemlerden ayrı, sayfanın en altında. */
  private liveSellHtml(s: GameState, def: ProducerDef): string {
    const owned = s.producers[def.id] ?? 0
    if (owned <= 0) return ''
    return `<div class="ref-detail-danger-zone"><button class="ref-btn sell-firm" type="button" data-act="sell">${fmt('ref_detail_sell_button_fmt', { count: String(owned) })}</button></div>`
  }

  /** Geliştir başarısızlığında gerçek nedeni döndürür (genel "başarısız" yerine). */
  private levelUpFailReason(s: GameState, def: ProducerDef): string {
    const st = s.firmLevelUpStatus(def)
    if (st.reason === 'insufficient') return i18n.t('firms_insufficient')
    if (st.reason === 'max') return i18n.t('ref_detail_max_level_button')
    if (st.reason === 'not_owned') return i18n.t('firms_levelup_reason_not_owned')
    return i18n.t('ref_detail_upgrade_failed')
  }

  private onClick(e: MouseEvent): void {
    const t = e.target as HTMLElement
    if (t.closest('.ref-detail-back')) { this.onBack?.(); return }
    if (!this.live) return
    const ctx = this.live
    const def = this.liveDef()
    if (!def) return
    const s = ctx.state
    const btn = t.closest<HTMLButtonElement>('button')
    if (!btn || btn.disabled) return

    const act = btn.dataset.act
    if (act === 'level') {
      if (!this.gate('level')) return
      const ok = s.levelUpFirm(def.id)
      if (ok) { refToast(fmt('ref_detail_level_up_toast', { name: producerName(def), lv: s.producerLevel(def.id) }), 'ok'); this.refreshLive(); ctx.onPersist?.() }
      else refToast(this.levelUpFailReason(s, def), 'err')
    } else if (act === 'modern') {
      if (!this.gate('modern')) return
      const ok = s.modernizeProducer(def.id)
      if (ok) { refToast(fmt('ref_detail_modernize_ok_toast', { name: producerName(def) }), 'ok'); this.refreshLive(); ctx.onPersist?.() }
      else refToast(i18n.t('firms_toast_modernize_failed'), 'err')
    } else if (act === 'manager-panel') {
      this.openManagerPanel(s, def)
    } else if (act === 'sell') {
      this.openSalePanel(s, def)
    } else if (act === 'autobuy') {
      if (!this.gate('autobuy')) return
      const before = !!s.managerAutoBuy[def.id]
      s.toggleManagerAutoBuy(def.id)
      const after = !!s.managerAutoBuy[def.id]
      if (after === before) { refToast(i18n.t('firmx_autobuy_failed'), 'err'); return }
      refToast(i18n.t(after ? 'firmx_autobuy_toast_on' : 'firmx_autobuy_toast_off'), 'ok')
      this.softRefresh(); ctx.onPersist?.()
    } else if (btn.dataset.franchiseOpen) {
      this.confirmFranchise(s, def, btn.dataset.franchiseOpen as FranchiseCity)
    } else if (btn.dataset.upgradeBuy) {
      const upgradeId = btn.dataset.upgradeBuy
      if (!this.gate(`upg:${upgradeId}`)) return
      const status = s.firmUpgradeStatus(def.id, upgradeId)
      if (!status.canBuy) { refToast(this.upgradeToastText(status), 'err'); return }
      const ok = s.buyFirmUpgrade(def.id, upgradeId)
      if (ok) {
        this.refreshLive()
        ctx.onPersist?.()
        refToast(i18n.t('ref_detail_upgrade_bought_toast'), 'ok')
      } else {
        refToast(i18n.t('ref_detail_upgrade_failed'), 'err')
      }
    }
  }

  private confirmFranchise(s: GameState, def: ProducerDef, city: FranchiseCity): void {
    const cityDef = FRANCHISE_CITIES.find((c) => c.id === city)
    if (!cityDef) return
    openConfirmSheet({
      title: fmt('firmx_franchise_confirm_title', { city: cityDef.label, name: producerName(def) }),
      rows: [
        { label: i18n.t('firmx_franchise_cost'), value: fmtMoney(FRANCHISE_COST), strong: true },
        { label: i18n.t('firmx_cash_after'), value: fmtMoney(Math.max(0, s.money - FRANCHISE_COST)) },
      ],
      note: i18n.t('firmx_franchise_effect'),
      confirmLabel: fmt('firmx_franchise_open', { cost: fmtMoney(FRANCHISE_COST) }),
      onConfirm: () => {
        if (!this.gate(`franchise:${city}`, 800)) return
        const before = Math.round(s.incomePerDay())
        const ok = s.openFranchise(def.id, city)
        if (ok) {
          const delta = Math.round(s.incomePerDay()) - before
          refToast(fmt('firmx_franchise_done_toast', { city: cityDef.label, delta: formatSignedMoneyPerDay(delta).replace(/<[^>]+>/g, '') }), 'ok')
          this.softRefresh(); this.live?.onPersist?.()
        } else refToast(i18n.t('firmx_franchise_failed'), 'err')
      },
    })
  }

  /* ── İsimli menajer seçim paneli ── */
  private mgrOverlay: HTMLElement | null = null
  private mgrDismiss: (() => void) | null = null
  private mgrRerender: (() => void) | null = null

  private closeManagerPanel(): void {
    if (this.mgrOverlay) { this.mgrOverlay.remove(); this.mgrOverlay = null }
    this.mgrDismiss?.(); this.mgrDismiss = null
    this.mgrRerender = null
  }

  private openManagerPanel(s: GameState, def: ProducerDef): void {
    this.closeManagerPanel()
    const overlay = document.createElement('div')
    overlay.className = 'ref-trade-overlay ref-firm-overlay'
    const sheet = document.createElement('div')
    sheet.className = 'ref-trade-sheet ref-mgr-sheet ref-firm-sheet'
    overlay.appendChild(sheet)
    this.mgrOverlay = overlay
    this.mgrDismiss = registerSheetDismiss(() => this.closeManagerPanel())
    let confirmingDismiss = false
    let confirmingHire: NamedManagerId | null = null
    let lastHtml = ''
    const render = () => {
      const html = this.managerPanelHtml(s, def, confirmingDismiss, confirmingHire)
      if (html === lastHtml) return
      lastHtml = html
      const top = sheet.scrollTop
      sheet.innerHTML = html
      sheet.scrollTop = top
    }
    // Para/durum değişince panel de güncel kalsın (parmak basılıyken ertelenir).
    this.mgrRerender = () => { if (!this.touching) render() }
    overlay.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement
      if (target === overlay || target.closest('[data-mgr-close]')) { this.closeManagerPanel(); return }
      if (target.closest('[data-mgr-back]')) { confirmingHire = null; confirmingDismiss = false; render(); return }
      const dismissBtn = target.closest<HTMLButtonElement>('[data-mgr-dismiss]')
      if (dismissBtn && !dismissBtn.disabled) {
        if (!confirmingDismiss) { confirmingDismiss = true; render(); return }
        if (!this.gate('mgr-dismiss')) return
        if (s.unassignFirmManager(def.id)) {
          confirmingDismiss = false
          this.refreshLive()
          this.live?.onPersist?.()
          render()
          refToast(i18n.t('ref_mgr_dismissed_toast'), 'ok')
        }
        return
      }
      const assignBtn = target.closest<HTMLButtonElement>('[data-mgr-assign]')
      if (assignBtn && !assignBtn.disabled) {
        const mid = assignBtn.dataset.mgrAssign as NamedManagerId
        const pv = s.managerHireStatus(def.id, mid)
        // Ücretli işe alım → önce gerçek günlük etkiyle onay.
        if (pv.hireCost > 0 && confirmingHire !== mid) { confirmingHire = mid; render(); return }
        if (!this.gate(`mgr-assign:${mid}`, 700)) return
        const r = s.assignFirmManager(def.id, mid)
        if (r.ok) {
          confirmingHire = null
          this.closeManagerPanel()
          this.refreshLive()
          this.live?.onPersist?.()
          refToast(i18n.t('ref_mgr_assigned_toast'), 'ok')
        } else {
          confirmingHire = null
          refToast(this.managerReasonText(r.reason), 'err')
          render()
        }
      }
    })
    document.body.appendChild(overlay)
    render()
  }

  private managerReasonText(reason: string): string {
    if (reason === 'insufficient') return i18n.t('ref_mgr_reason_insufficient')
    if (reason === 'not_owned') return i18n.t('ref_mgr_reason_not_owned')
    if (reason === 'already_here') return i18n.t('ref_mgr_reason_already_here')
    if (reason === 'not_eligible') return i18n.t('ref_mgr_reason_not_eligible')
    if (reason === 'firm_level_required') return i18n.t('ref_mgr_reason_firm_level')
    if (reason === 'firm_has_manager') return i18n.t('ref_mgr_reason_firm_has_manager')
    if (reason === 'assigned_elsewhere') return i18n.t('ref_mgr_reason_assigned_elsewhere')
    return i18n.t('ref_detail_manager_failed')
  }

  /** Tek bir menajer kartı. `pv` = motorun managerHireStatus'ı (taban: firmada yönetici YOKMUŞ gibi). */
  private managerCardHtml(def: ProducerDef, m: typeof NAMED_MANAGERS[number], pv: MgrStatus, isCurrent = false): string {
    let statusLbl: string, statusCls: string
    if (isCurrent) { statusLbl = i18n.t('ref_mgr_status_here'); statusCls = 'here' }
    else if (pv.assignedFirmId) { statusLbl = i18n.t('ref_mgr_status_other'); statusCls = 'other' }
    else if (pv.alreadyHired) { statusLbl = i18n.t('ref_mgr_status_idle'); statusCls = 'idle' }
    else { statusLbl = i18n.t('ref_mgr_status_new'); statusCls = 'new' }

    const applLbl = pv.applicabilityType === 'specific' ? i18n.t('ref_mgr_appl_specific') : i18n.t('ref_mgr_appl_general')
    const firmBonus = namedManagerFirmBonus(m, def.id)
    const bonusLine = firmBonus > 0
      ? fmt('ref_mgr_firm_income_fmt', { from: fmtMoneyTrim(pv.incomeBefore), to: fmtMoneyTrim(pv.incomeAfter) })
      : `<span class="ref-mgr-nobonus">${i18n.t('ref_mgr_no_firm_bonus')}</span>`
    const netCls = pv.netDailyDelta > 0 ? 'up' : pv.netDailyDelta < 0 ? 'down' : 'muted'
    const hireLine = pv.alreadyHired
      ? i18n.t('ref_mgr_already_hired')
      : fmt('ref_mgr_hire_cost_fmt', { cost: fmtMoneyTrim(pv.hireCost) })
    const paybackLine = pv.paybackDays == null
      ? i18n.t(pv.netDailyDelta <= 0 ? 'ref_mgr_inefficient' : 'ref_mgr_payback_none')
      : fmt('ref_mgr_payback_fmt', { days: String(pv.paybackDays) })
    const lossWarn = pv.netDailyDelta < 0
      ? `<div class="ref-mgr-card__loss">${fmt('ref_mgr_loss_warn', { amount: fmtMoneyTrim(Math.abs(pv.netDailyDelta)) })}</div>` : ''
    const reasonNote = (!isCurrent && !pv.canAssign && pv.reason !== 'already_here')
      ? `<div class="ref-mgr-card__reason">${this.managerReasonText(pv.reason)}</div>` : ''
    const btnLbl = i18n.t('ref_mgr_assign_here')
    return `
      <div class="ref-mgr-card">
        <div class="ref-mgr-card__head">
          <span class="ref-mgr-card__emoji">${m.emoji}</span>
          <div class="ref-mgr-card__id">
            <div class="ref-mgr-card__name">${managerDisplayName(m)}</div>
            <div class="ref-mgr-card__spec">${managerSpecialty(m)} · <span class="ref-mgr-appl ${pv.applicabilityType}">${applLbl}</span></div>
          </div>
          <span class="ref-mgr-card__status ${statusCls}">${statusLbl}</span>
        </div>
        <div class="ref-mgr-card__rows">
          <div class="ref-mgr-row"><span>${isCurrent ? '' : hireLine}</span><span>${i18n.t('ref_mgr_daily_salary')}: ${fmtMoneyTrim(pv.salaryPerDay)}</span></div>
          <div class="ref-mgr-row firm">${bonusLine}</div>
          <div class="ref-mgr-row gross"><span>${i18n.t('ref_mgr_gross_daily')}</span><b>${formatSignedMoneyPerDay(pv.grossDailyDelta)}</b></div>
          <div class="ref-mgr-row net"><span>${i18n.t('ref_mgr_net_daily')}</span><b class="ref-pl-${netCls}">${formatSignedMoneyPerDay(pv.netDailyDelta)}</b></div>
          ${isCurrent ? '' : `<div class="ref-mgr-row payback"><span>${i18n.t('ref_mgr_payback_label')}</span><span>${paybackLine}</span></div>`}
        </div>
        ${lossWarn}
        ${reasonNote}
        ${isCurrent ? '' : `<button class="ref-btn manager mgr-assign" type="button" data-mgr-assign="${m.id}" ${pv.canAssign ? '' : 'disabled'}>${btnLbl}${!pv.alreadyHired && pv.hireCost > 0 ? ` · ${fmtMoneyTrim(pv.hireCost)}` : ''}</button>`}
      </div>`
  }

  private currentManagerHtml(s: GameState, def: ProducerDef, confirmingDismiss: boolean): string {
    const assignedId = s.firmAssignedManager(def.id)
    const m = assignedId ? namedManagerDef(assignedId) : undefined
    if (!m) return ''
    const sum = s.assignedManagerSummary(def.id)
    if (!sum) return ''
    const pv = s.managerHireStatus(def.id, m.id)
    const dismissLabel = confirmingDismiss ? i18n.t('ref_mgr_dismiss_confirm') : i18n.t('ref_mgr_dismiss')
    // Görevden almanın gerçek günlük sonucu: gelir düşer, maaş kesilmez → net değişim = −pv.netDailyDelta.
    const effect = `<div class="ref-mgr-dismiss-effect${confirmingDismiss ? ' strong' : ''}">${fmt('firmx_mgr_dismiss_effect', {
      gross: fmtMoneyTrim(Math.max(0, sum.grossDailyDelta)),
      salary: fmtMoneyTrim(sum.salaryPerDay),
      net: formatSignedMoneyPerDay(-sum.netDailyDelta),
    })}</div>`
    return `
      <div class="ref-mgr-current-section" data-testid="manager-current-section">
        <div class="ref-mgr-group-title">${i18n.t('ref_mgr_current_section')}</div>
        ${this.managerCardHtml(def, m, pv, true)}
        ${effect}
        <button class="ref-btn manager mgr-dismiss" type="button" data-mgr-dismiss>${dismissLabel}</button>
      </div>`
  }

  /** Ücretli işe alım onayı: gerçek günlük etki + tek seferlik bedel + kalan nakit. */
  private hireConfirmHtml(s: GameState, def: ProducerDef, mid: NamedManagerId): string {
    const m = namedManagerDef(mid)
    if (!m) return ''
    const pv = s.managerHireStatus(def.id, mid)
    const netCls = pv.netDailyDelta > 0 ? 'up' : pv.netDailyDelta < 0 ? 'down' : 'muted'
    return `
      <div class="ref-mgr-confirm">
        <div class="ref-mgr-group-title">${fmt('firmx_mgr_hire_title', { name: managerDisplayName(m) })}</div>
        <div class="ref-trade-preview">
          <div class="ref-trade-row"><span>${i18n.t('firmx_mgr_hire_once')}</span><b>${fmtMoney(pv.hireCost)}</b></div>
          <div class="ref-trade-row"><span>${i18n.t('ref_mgr_gross_daily')}</span><b>${formatSignedMoneyPerDay(pv.grossDailyDelta)}</b></div>
          <div class="ref-trade-row"><span>${i18n.t('ref_mgr_daily_salary')}</span><b>−${fmtMoneyTrim(pv.salaryPerDay)}/${i18n.t('time_day')}</b></div>
          <div class="ref-trade-row strong"><span>${i18n.t('ref_mgr_net_daily')}</span><b class="ref-pl-${netCls}">${formatSignedMoneyPerDay(pv.netDailyDelta)}</b></div>
          <div class="ref-trade-row"><span>${i18n.t('firmx_cash_after')}</span><b>${fmtMoney(Math.max(0, s.money - pv.hireCost))}</b></div>
        </div>
        ${pv.netDailyDelta < 0 ? `<div class="ref-sale-warn">⚠️ ${fmt('ref_mgr_loss_warn', { amount: fmtMoneyTrim(Math.abs(pv.netDailyDelta)) })}</div>` : ''}
        <div class="ref-confirm-actions">
          <button class="ref-confirm-cancel" type="button" data-mgr-back>${i18n.t('firmx_confirm_cancel')}</button>
          <button class="ref-confirm-ok buy" type="button" data-mgr-assign="${mid}" ${pv.canAssign ? '' : 'disabled'}>${fmt('firmx_mgr_hire_confirm', { cost: fmtMoneyTrim(pv.hireCost) })}</button>
        </div>
      </div>`
  }

  private managerPanelHtml(s: GameState, def: ProducerDef, confirmingDismiss = false, confirmingHire: NamedManagerId | null = null): string {
    const assignedId = s.firmAssignedManager(def.id)
    const head = `
      <div class="ref-trade-handle"></div>
      <div class="ref-trade-head">
        <div class="ref-trade-title">👔 ${i18n.t('ref_mgr_panel_title')} — ${producerName(def)}</div>
        <button class="ref-trade-close" type="button" data-mgr-close>✕</button>
      </div>`
    if (confirmingHire) return head + `<div class="ref-mgr-list">${this.hireConfirmHtml(s, def, confirmingHire)}</div>`

    const entries = NAMED_MANAGERS
      .map((m) => ({ m, pv: s.managerHireStatus(def.id, m.id) }))
      .filter((e) => e.pv.appliesToFirm)
      .filter((e) => e.m.id !== assignedId)
    const specific = entries.filter((e) => e.pv.applicabilityType === 'specific')
    const general = entries.filter((e) => e.pv.applicabilityType === 'general')
    // Küçük firma uyarısı: yalnız atanmış yönetici YOKKEN ve tüm seçenekler net-negatifken.
    const allNegative = !assignedId && entries.length > 0 && entries.every((e) => e.pv.netDailyDelta < 0)
    const smallWarn = allNegative ? `<div class="ref-mgr-toosmall">⚠️ ${i18n.t('ref_mgr_firm_too_small')}</div>` : ''
    const group = (title: string, testId: string, list: typeof entries) => list.length === 0 ? '' : `
      <div class="ref-mgr-group" data-testid="${testId}">
      <div class="ref-mgr-group-title">${title}</div>
      ${list.map((e) => this.managerCardHtml(def, e.m, e.pv)).join('')}`
      + '</div>'
    const cur = this.currentManagerHtml(s, def, confirmingDismiss)
    const body = (entries.length === 0 && !cur)
      ? `<div class="ref-mgr-empty">${i18n.t('ref_mgr_none_applicable')}</div>`
      : cur
        + group(i18n.t('ref_mgr_group_specific'), 'manager-group-specific', specific)
        + group(i18n.t('ref_mgr_group_general'), 'manager-group-general', general)
    return `${head}${smallWarn}<div class="ref-mgr-list">${body}</div>`
  }

  /* ── Firma satış paneli (1 / 10 / Tümü) ── */
  private saleOverlay: HTMLElement | null = null
  private saleDismiss: (() => void) | null = null
  private saleBusy = false

  private closeSalePanel(): void {
    if (this.saleOverlay) { this.saleOverlay.remove(); this.saleOverlay = null }
    this.saleDismiss?.(); this.saleDismiss = null
    this.saleBusy = false
  }

  private resolveSaleQty(s: GameState, def: ProducerDef, key: string): number {
    const owned = s.producers[def.id] ?? 0
    if (key === '1') return Math.min(1, owned)
    if (key === '10') return Math.min(10, owned)
    if (key === 'all') return owned
    return Math.min(1, owned)
  }

  private openSalePanel(s: GameState, def: ProducerDef): void {
    this.closeSalePanel()
    let qty = Math.min(1, s.producers[def.id] ?? 0)
    let confirmingLast = false

    const overlay = document.createElement('div')
    overlay.className = 'ref-trade-overlay ref-firm-overlay'
    const sheet = document.createElement('div')
    sheet.className = 'ref-trade-sheet ref-firm-sheet ref-sale-sheet'
    overlay.appendChild(sheet)
    this.saleOverlay = overlay
    this.saleDismiss = registerSheetDismiss(() => this.closeSalePanel())

    const render = () => { sheet.innerHTML = this.salePanelHtml(s, def, qty, confirmingLast) }

    overlay.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement
      if (target === overlay || target.closest('[data-sale-close]')) { this.closeSalePanel(); return }
      const qBtn = target.closest<HTMLElement>('[data-sale-qty]')
      if (qBtn) { qty = this.resolveSaleQty(s, def, qBtn.dataset.saleQty!); confirmingLast = false; render(); return }
      const confirmBtn = target.closest<HTMLButtonElement>('[data-sale-confirm]')
      if (confirmBtn && !confirmBtn.disabled) {
        if (this.saleBusy) return                  // çift işlem koruması
        const owned = s.producers[def.id] ?? 0
        // Son birimi satıyorsa ikinci onay iste (firma tamamen kapanır).
        if (qty >= owned && !confirmingLast) { confirmingLast = true; render(); return }
        this.saleBusy = true
        const ok = s.sellProducer(def.id, qty)
        this.closeSalePanel()
        if (ok) {
          refToast(fmt('ref_detail_sell_ok_toast', { name: producerName(def), count: String(qty) }), 'ok')
          this.live?.onPersist?.()
          // Firma tamamen kapandıysa stale detay ekranı bırakma — listeye dön.
          if ((s.producers[def.id] ?? 0) <= 0) this.onBack?.()
          else this.refreshLive()
        } else refToast(i18n.t('ref_detail_sell_failed'), 'err')
      }
    })
    document.body.appendChild(overlay)
    render()
  }

  private salePanelHtml(s: GameState, def: ProducerDef, qty: number, confirmingLast: boolean): string {
    const owned = s.producers[def.id] ?? 0
    const pv = s.sellProducerPreview(def.id, qty)
    const presets: { key: string; label: string }[] = [
      { key: '1', label: '1' }, { key: '10', label: '10' },
      { key: 'all', label: i18n.t('ref_detail_sell_all') },
    ]
    const activeKey = presets.find((p) => this.resolveSaleQty(s, def, p.key) === qty)?.key
    const qtyBtns = presets.map((p) => `<button class="ref-trade-qty-btn${p.key === activeKey ? ' active' : ''}" type="button" data-sale-qty="${p.key}" aria-pressed="${p.key === activeKey}">${p.label}</button>`).join('')
    const confirmLabel = confirmingLast
      ? i18n.t('ref_detail_sell_confirm_last')
      : fmt('ref_detail_sell_confirm_fmt', { count: String(pv.count) })
    return `
      <div class="ref-trade-handle"></div>
      <div class="ref-trade-head">
        <div class="ref-trade-title">🏷️ ${producerName(def)}</div>
        <button class="ref-trade-close" type="button" data-sale-close>✕</button>
      </div>
      <div class="ref-trade-position">
        ${this.saleRow(i18n.t('ref_detail_sell_owned'), String(owned))}
      </div>
      <div class="ref-trade-qtyrow three">${qtyBtns}</div>
      <div class="ref-trade-preview">
        ${this.saleRow(i18n.t('ref_detail_sell_qty'), String(pv.count))}
        ${this.saleRow(i18n.t('ref_detail_sell_proceeds'), fmtMoney(pv.refund), 'strong')}
        ${this.saleRow(i18n.t('ref_detail_sell_income_drop'), `−${fmtMoney(pv.incomeDrop)}/${i18n.t('time_day')}`)}
        ${this.saleRow(i18n.t('ref_detail_sell_remaining'), String(pv.remaining))}
      </div>
      ${confirmingLast ? `<div class="ref-sale-warn">⚠️ ${i18n.t('ref_detail_sell_last_warn')}</div>` : ''}
      <button class="ref-trade-confirm sell" type="button" data-sale-confirm ${pv.count <= 0 ? 'disabled' : ''}>${confirmLabel}</button>`
  }

  private saleRow(label: string, value: string, mod = ''): string {
    return `<div class="ref-trade-row ${mod}"><span>${label}</span><b>${value}</b></div>`
  }

  /** ÖNİZLEME (state yok): yalnız mock firmalar için; tüm tahmini bölümler etiketli. */
  private renderPreview(f: FirmData): void {
    const badgeCls = f.status
    const statusLabel = firmStatusLabel(f.status)
    const perf = perfClass(f.performance)
    const net = f.income - f.expense
    const trend = firmTrend(f.id, f.growth)
    const branches = firmBranches(f)
    const satisfaction = Math.min(96, f.performance + 12)

    this.el.innerHTML = `
      <div class="ref-detail-hero">
        <img src="${firmHeroSrc(f)}" alt="" class="ref-detail-hero__img">
        <div class="ref-detail-hero__scrim"></div>
        <button class="ref-detail-back" type="button" aria-label="${i18n.t('ref_detail_back_button')}">‹</button>
        <span class="ref-firm-badge ${badgeCls} ref-detail-hero__badge">${statusLabel}</span>
        <div class="ref-detail-hero__title">
          <div class="ref-detail-name">${f.name}</div>
          ${f.slogan ? `<div class="ref-detail-slogan">${f.slogan}</div>` : ''}
        </div>
      </div>
      <div class="ref-body ref-detail-body">
        <div class="ref-detail-id">
          <div class="ref-detail-id__left">
            <span class="ref-detail-lvl">${i18n.t('ref_detail_level_prefix')} ${f.level}</span>
            <div class="ref-stars ref-detail-stars">${stars(f.stars, f.maxStars ?? 5)}</div>
          </div>
          <div class="ref-detail-id__city"><span>📍</span> ${f.city}</div>
        </div>
        <div class="ref-detail-net">
          <span class="ref-detail-net__lbl">${i18n.t('ref_detail_net_daily')}</span>
          <span class="ref-detail-net__val">${fmtMoney(net)}</span>
          <span class="ref-detail-net__growth">▲ ${f.growth.toFixed(1)}%</span>
        </div>
        <div class="ref-detail-stats">
          <div class="ref-detail-stat">
            <span class="ref-stat-lbl">${i18n.t('ref_detail_daily_income')}</span>
            <span class="ref-stat-val income">${fmtMoney(f.income)}</span>
          </div>
          <div class="ref-detail-stat">
            <span class="ref-stat-lbl">${i18n.t('ref_detail_daily_expense')} <span class="ref-est-tag">${i18n.t('ref_detail_est_tag')}</span></span>
            <span class="ref-stat-val expense">${fmtMoney(f.expense)}</span>
          </div>
        </div>
        <div class="ref-perf ref-detail-perf">
          <div class="ref-perf-row">
            <span class="ref-perf-lbl">${i18n.t('ref_detail_operational_performance')}</span>
            <span class="ref-perf-pct">${f.performance}%</span>
          </div>
          <div class="ref-perf-track"><div class="ref-perf-fill ${perf}" style="width:${f.performance}%"></div></div>
        </div>
        <div class="ref-card-soft ref-detail-chart">
          <div class="ref-card-soft__title-row">
            <span class="ref-card-soft__title">${i18n.t('ref_detail_income_trend_title')} <span class="ref-est-tag">${i18n.t('ref_detail_est_tag')}</span></span>
          </div>
          ${areaChartSvg(trend, 'var(--r-teal)', 320, 80)}
        </div>
        <div class="ref-detail-2col">
          <div class="ref-card-soft ref-detail-gauge">
            <div class="ref-card-soft__title">${i18n.t('ref_detail_customer_satisfaction_title')} <span class="ref-est-tag">${i18n.t('ref_detail_est_tag')}</span></div>
            ${gaugeSvg(satisfaction, 'var(--r-success)')}
          </div>
          <div class="ref-card-soft ref-detail-expense">
            <div class="ref-card-soft__title">${i18n.t('ref_detail_expense_distribution_title')} <span class="ref-est-tag">${i18n.t('ref_detail_est_tag')}</span></div>
            <div class="ref-mini-donut">
              ${donutSvg(EXPENSE_SPLIT, 72, 13)}
              <div class="ref-donut-legend sm">
                ${EXPENSE_SPLIT.map(sp => `
                  <div class="ref-legend-row">
                    <span class="ref-legend-dot" style="background:${sp.color}"></span>
                    <span class="ref-legend-lbl">${i18n.t(sp.labelKey as Parameters<typeof i18n.t>[0])}</span>
                    <span class="ref-legend-val">%${sp.value}</span>
                  </div>`).join('')}
              </div>
            </div>
          </div>
        </div>
        <div class="ref-detail-section-title">${i18n.t('ref_detail_branches_section')} <span class="ref-est-tag">${i18n.t('ref_detail_est_tag')}</span></div>
        <div class="ref-branch-list">
          ${branches.map(b => `
            <div class="ref-branch-row">
              <span class="ref-branch-ico">🏬</span>
              <div class="ref-branch-main">
                <div class="ref-branch-name">${b.name}</div>
                <div class="ref-perf-track sm"><div class="ref-perf-fill ${perfClass(b.perf)}" style="width:${b.perf}%"></div></div>
              </div>
              <span class="ref-branch-income">${fmtMoney(b.income)}/${i18n.t('time_day')}</span>
            </div>
          `).join('')}
        </div>
        <div class="ref-detail-actions">
          <button class="ref-btn develop" type="button" disabled>${i18n.t('ref_detail_develop_button')}</button>
          <button class="ref-btn modernize" type="button" disabled>${i18n.t('ref_detail_modernize_button')}</button>
          <button class="ref-btn manager" type="button" disabled>${i18n.t('ref_detail_manager_button')}</button>
        </div>
        <div class="ref-preview-note">${i18n.t('ref_detail_preview_note')}</div>
      </div>
    `
    const heroImg = this.el.querySelector<HTMLImageElement>('.ref-detail-hero__img')
    if (heroImg) {
      if (heroImg.complete && heroImg.naturalWidth > 0) heroImg.classList.add('loaded')
      else heroImg.addEventListener('load', () => heroImg.classList.add('loaded'))
    }
  }
}
