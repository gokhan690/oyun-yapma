import { RefKpiStrip, type KpiItem } from './RefKpiStrip'
import { RefSubTabs } from './RefSubTabs'
import { sectionTitle, fmtMoney, fmtMoneyTrim, gaugeSvg, demoBanner, refToast, registerSheetDismiss } from './refShared'
import { i18n, fmt } from '../../i18n'
import type { RefPage } from './RefApp'
import type { GameState } from '../../game/GameState'
import {
  portfolioValue, type StockTicker, stockTickerName,
  portfolioSummary, fearLabel,
  previewStockBuy, previewStockSell, profitLoss,
  STOCK_TICK_MS, STOCK_COMMISSION, isBankruptTicker,
} from '../../game/StockMarket'
import {
  interestTickCountdownMs,
  depositRate, bondRate, loanRate,
  perTickDepositRate, perTickBondRate, perTickLoanRate,
} from '../../game/FinanceBank'
import { insuranceDailyCost, type InsuranceState } from '../../game/Insurance'
import { reputationLoanBlocked } from '../../game/Reputation'
import { PRODUCERS } from '../../game/Economy'

/* ── Mock (state yokken saf önizleme) ──────────────────────────────────── */
function buildMockKpi(): KpiItem[] {
  return [
    { icon: '💼', label: i18n.t('ref_market_mock_portfolio'), value: '₺58,4M', sub: '3,2%', subDir: 'up' as const },
    { icon: '📊', label: i18n.t('ref_market_mock_daily_pnl'), value: '+₺1,2M', sub: i18n.t('ref_market_mock_today'), subDir: 'up' as const },
    { icon: '🏦', label: i18n.t('ref_market_mock_cash'),      value: '₺42,6M', sub: i18n.t('ref_market_kpi_liquid_sub'), subDir: 'muted' as const },
    { icon: '⚖️', label: i18n.t('ref_market_mock_risk'),      value: i18n.t('ref_market_mock_medium'), sub: i18n.t('ref_market_mock_balanced'), subDir: 'muted' as const },
  ]
}
interface MockStock { nameKey: 'ref_market_mock_tech' | 'ref_market_mock_energy' | 'ref_market_mock_real_estate' | 'ref_market_mock_banking'; ticker: string; price: number; change: number }
const MOCK_STOCKS: MockStock[] = [
  { nameKey: 'ref_market_mock_tech',        ticker: 'TECH', price: 128, change: 4.2 },
  { nameKey: 'ref_market_mock_energy',      ticker: 'ENRJ', price: 64,  change: 1.8 },
  { nameKey: 'ref_market_mock_real_estate', ticker: 'GYO',  price: 118, change: -2.3 },
  { nameKey: 'ref_market_mock_banking',     ticker: 'BANK', price: 96,  change: 0.7 },
]

/** Son iki gözlemden yüzde değişim; geçmiş yoksa null (henüz güncelleme olmadı). */
function tickerChangePct(t: StockTicker): number | null {
  const h = t.history
  if (!h || h.length < 2) return null
  const prev = h[h.length - 2]!
  if (prev === 0) return null
  return ((t.price - prev) / prev) * 100
}

/** Mock sparkline (yalnız demo). */
function spark(up: boolean): string {
  const pts = up ? '0,18 8,12 16,14 24,6 32,8 40,2' : '0,4 8,8 16,6 24,12 32,10 40,16'
  const col = up ? 'var(--r-success)' : 'var(--r-danger)'
  return `<svg viewBox="0 0 40 20" class="ref-spark"><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
}

/** Gerçek sparkline: motorun tuttuğu `ticker.history` (en çok HISTORY_LEN gözlem). */
function sparkSvg(history: number[], w: number, h: number, cls: string): string {
  const title = fmt('ref_mk_spark_title_fmt', { n: String(history.length) })
  if (history.length < 2) {
    const y = h / 2
    return `<svg viewBox="0 0 ${w} ${h}" class="${cls}" role="img" aria-label="${title}"><title>${i18n.t('ref_mk_no_change_title')}</title><line x1="2" y1="${y}" x2="${w - 2}" y2="${y}" stroke="var(--r-muted-lt)" stroke-width="2" stroke-dasharray="3 4" stroke-linecap="round"/></svg>`
  }
  const min = Math.min(...history)
  const max = Math.max(...history)
  const range = max - min || 1
  const pad = 2
  const step = (w - pad * 2) / (history.length - 1)
  const pts = history.map((v, i) => `${(pad + i * step).toFixed(1)},${(pad + (h - pad * 2) - ((v - min) / range) * (h - pad * 2)).toFixed(1)}`).join(' ')
  const up = history[history.length - 1]! >= history[0]!
  const col = up ? 'var(--r-success)' : 'var(--r-danger)'
  return `<svg viewBox="0 0 ${w} ${h}" class="${cls}" role="img" aria-label="${title}"><title>${title}</title><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`
}

const m = (n: number): string => fmtMoneyTrim(Math.round(n))
const signed = (n: number): string => `${n > 0 ? '+' : ''}${m(n)}`
const plDir = (n: number): string => (n > 0 ? 'up' : n < 0 ? 'down' : 'muted')

type BankCard = 'save' | 'bond' | 'loan'
type BankMode = 'in' | 'out' | 'buy' | 'sell' | 'borrow' | 'repay'
const BANK_MODES: Record<BankCard, [BankMode, BankMode]> = { save: ['in', 'out'], bond: ['buy', 'sell'], loan: ['borrow', 'repay'] }
const BANK_DATA_KEY: Record<BankMode, string> = { in: 'deposit', out: 'withdraw', buy: 'bond_buy', sell: 'bond_sell', borrow: 'loan_take', repay: 'loan_repay' }
const MIN_LOAN = 1_000

export class RefMarketPage implements RefPage {
  readonly el: HTMLElement
  get title() { return i18n.t('ref_market_title') }

  private state?: GameState
  private kpiStrip?: RefKpiStrip
  private tabs?: RefSubTabs
  private pulseEl?: HTMLElement
  private newsEl?: HTMLElement
  private countEl?: HTMLElement
  private portfolioCard?: HTMLElement
  private stockList?: HTMLElement
  private bankGrid?: HTMLElement
  private insGrid?: HTMLElement
  private ipoCard?: HTMLElement
  private rows = new Map<string, HTMLElement>()
  private lastPulseSig = ''
  private lastPortfolioSig = ''
  private lastBankSig = ''
  private lastInsSig = ''
  private lastIpoSig = ''
  private ipoConfirming = false
  private bkMode: Record<BankCard, BankMode> = { save: 'in', bond: 'buy', loan: 'borrow' }
  private bkPct: Record<BankMode, number> = { in: 25, out: 100, buy: 25, sell: 100, borrow: 50, repay: 100 }
  private pressing = false
  private deferredRefresh: number | null = null
  private timer: number | null = null
  private unsub: (() => void) | null = null
  private readonly onPointerDown = () => { this.pressing = true }
  private readonly onPointerUp = () => {
    this.pressing = false
    if (this.deferredRefresh !== null) window.clearTimeout(this.deferredRefresh)
    // click, pointerup'tan SONRA gelir: yeniden kurmayı geciktir ki dokunuş yutulmasın.
    this.deferredRefresh = window.setTimeout(() => { this.deferredRefresh = null; if (this.state) this.refresh(this.state) }, 90)
  }

  constructor(state?: GameState) {
    this.state = state
    this.el = document.createElement('div')
    this.el.className = 'ref-page ref-market-page'
    if (state) this.buildReal(state)
    else this.buildMock()
    this.el.addEventListener('click', (e) => this.handleClick(e))
    if (state) {
      document.addEventListener('pointerdown', this.onPointerDown, true)
      document.addEventListener('pointerup', this.onPointerUp, true)
      document.addEventListener('pointercancel', this.onPointerUp, true)
      // Borsa/makro tikleri RefApp aboneliğinde yok → kendi aboneliğimiz.
      this.unsub = state.subscribe((ev) => {
        if (ev.type === 'stock_tick' || ev.type === 'macro_event') this.refresh(state)
      })
      // Canlı sayaç + banka/sigorta rakamları (saniyede bir, yalnız sayfa DOM'dayken).
      this.timer = window.setInterval(() => {
        if (this.el.isConnected && this.state) this.refresh(this.state)
      }, 1000)
    }
  }

  destroy(): void {
    if (this.timer !== null) { window.clearInterval(this.timer); this.timer = null }
    if (this.deferredRefresh !== null) { window.clearTimeout(this.deferredRefresh); this.deferredRefresh = null }
    this.unsub?.(); this.unsub = null
    document.removeEventListener('pointerdown', this.onPointerDown, true)
    document.removeEventListener('pointerup', this.onPointerUp, true)
    document.removeEventListener('pointercancel', this.onPointerUp, true)
    this.closeTradePanel()
  }

  /** Kabuk `ref-nav` {sub} ile çağırır: 'stocks' | 'bank' | 'insurance'. Bilinmeyeni yok say. */
  openSub(sub: string): void {
    const id = sub === 'insurance' ? 'ins' : sub
    if (!this.tabs || (id !== 'stocks' && id !== 'bank' && id !== 'ins')) return
    this.tabs.setActive(id)
    this.el.closest<HTMLElement>('.ref-body')?.scrollTo?.(0, 0)
    if (this.state) this.refresh(this.state)
  }

  onShow(): void { if (this.state) this.refresh(this.state) }

  // ── Gerçek veri (GameState borsa/banka/IPO sistemleri) ───────────────
  // Alt sekmeler: 📈 Borsa | 🏦 Banka | 🛡️ Sigorta & IPO.
  private buildReal(s: GameState): void {
    this.kpiStrip = new RefKpiStrip(this.buildKpis(s))
    this.el.appendChild(this.kpiStrip.el)
    if (s.bank.loan > 0) this.bkMode.loan = 'repay'   // borçlu oyuncu doğrudan geri ödeme görür

    this.tabs = new RefSubTabs([
      { id: 'stocks', label: i18n.t('ref_market_tab_stocks'),    icon: '📈' },
      { id: 'bank',   label: i18n.t('ref_market_tab_bank'),      icon: '🏦' },
      { id: 'ins',    label: i18n.t('ref_market_tab_insurance'), icon: '🛡️' },
    ])
    this.el.appendChild(this.tabs.tabsEl)
    const secStocks = this.tabs.section('stocks')
    const secBank = this.tabs.section('bank')
    const secIns = this.tabs.section('ins')
    this.el.appendChild(secStocks)
    this.el.appendChild(secBank)
    this.el.appendChild(secIns)

    // ── 📈 Borsa: tek kompakt durum kartı (nabız + sayaç + haber) → portföy/boş durum → satırlar ──
    const status = document.createElement('div')
    status.className = 'mk-status'
    this.pulseEl = document.createElement('div')
    this.pulseEl.className = 'mk-status__row'
    this.newsEl = document.createElement('div')
    this.newsEl.className = 'mk-news'
    status.appendChild(this.pulseEl)
    status.appendChild(this.newsEl)
    secStocks.appendChild(status)
    this.renderPulse(s)

    this.portfolioCard = document.createElement('div')
    this.portfolioCard.className = 'mk-pf'
    this.portfolioCard.innerHTML = this.portfolioHtml(s)
    secStocks.appendChild(this.portfolioCard)

    this.stockList = document.createElement('div')
    this.stockList.className = 'mk-list'
    for (const t of Object.values(s.stock.tickers)) {
      const row = this.buildRow(t)
      this.rows.set(t.id, row)
      this.stockList.appendChild(row)
      this.updateRow(row, t, s, false)
    }
    secStocks.appendChild(this.stockList)

    // ── 🏦 Banka ──
    this.bankGrid = document.createElement('div')
    this.bankGrid.className = 'mk-bank'
    this.bankGrid.innerHTML = this.bankHtml(s)
    secBank.appendChild(this.bankGrid)

    // ── 🛡️ Sigorta & IPO ──
    secIns.appendChild(sectionTitle(i18n.t('ref_market_insurance_title')))
    this.insGrid = document.createElement('div')
    this.insGrid.className = 'mk-ins'
    this.insGrid.innerHTML = this.insHtml(s)
    secIns.appendChild(this.insGrid)

    secIns.appendChild(sectionTitle(i18n.t('ref_market_ipo_title'), `${s.ipoCount} IPO`))
    this.ipoCard = document.createElement('div')
    this.ipoCard.className = 'mk-ipo'
    this.ipoCard.innerHTML = this.ipoHtml(s)
    secIns.appendChild(this.ipoCard)

    this.lastPulseSig = this.pulseSig(s)
    this.lastPortfolioSig = this.portfolioSig(s)
    this.lastBankSig = this.bankSig(s)
    this.lastInsSig = this.insSig(s)
    this.lastIpoSig = this.ipoSig(s)
  }

  /* ── KPI: nakit · portföy · net değer (borç varsa altında) ── */
  private buildKpis(s: GameState): KpiItem[] {
    const portfolio = Math.round(portfolioValue(s.stock))
    const loan = Math.round(s.bank.loan)
    return [
      { icon: '💼', label: i18n.t('ref_market_kpi_portfolio'), value: fmtMoney(portfolio), sub: i18n.t('ref_market_kpi_shares_sub'), subDir: portfolio > 0 ? 'up' : 'muted' },
      { icon: '💎', label: i18n.t('ref_market_kpi_net_worth'), value: fmtMoney(Math.round(s.financeNetWorth())), sub: i18n.t('ref_market_kpi_total_sub'), subDir: 'muted' },
      { icon: '🏦', label: i18n.t('ref_market_kpi_loan'),      value: loan > 0 ? fmtMoney(loan) : i18n.t('ref_market_kpi_no_loan'), sub: i18n.t('ref_market_kpi_credit_sub'), subDir: loan > 0 ? 'down' : 'muted' },
    ]
  }

  /* ── Borsa: durum şeridi ── */
  private secondsToNextTick(s: GameState): number {
    const since = Date.now() - s.stock.lastTick
    // Motor son tiki epoch olarak yazar; sayfa tik görmeden açıldıysa performance.now() ile tahmin et.
    const elapsed = since >= 0 && since < STOCK_TICK_MS + 2_000 ? since : performance.now()
    return Math.max(0, Math.ceil((STOCK_TICK_MS - elapsed) / 1000))
  }

  private pulseSig(s: GameState): string {
    return `${Math.round(s.stock.marketFear)}|${(s.stock.centralBankRate * 100).toFixed(1)}|${s.stock.macroHeadline}|${s.stock.trendDirection}`
  }

  private renderPulse(s: GameState): void {
    if (!this.pulseEl || !this.newsEl) return
    const fear = Math.round(s.stock.marketFear)
    const optimism = Math.max(0, Math.min(100, 100 - fear))
    const tone = optimism >= 60 ? 'up' : optimism >= 40 ? 'mid' : 'down'
    const lbl = optimism >= 60 ? i18n.t('ref_market_sentiment_optimistic') : optimism >= 40 ? i18n.t('ref_market_sentiment_neutral') : i18n.t('ref_market_sentiment_fearful')
    const arrow = s.stock.trendDirection === 'up' ? '▲' : s.stock.trendDirection === 'down' ? '▼' : '◆'
    const detail = `${fmt('ref_market_pulse_fear_fmt', { label: fearLabel(s.stock.marketFear), value: String(fear) })} · ${fmt('ref_mk_cb_rate_fmt', { rate: (s.stock.centralBankRate * 100).toFixed(1) })}`
    this.pulseEl.innerHTML = `
      <span class="mk-mood ${tone}" title="${detail}"><i class="mk-mood__dot"></i>${arrow} ${lbl}</span>
      <span class="mk-count" aria-live="off"></span>`
    this.countEl = this.pulseEl.querySelector<HTMLElement>('.mk-count')!
    this.newsEl.textContent = `📰 ${s.stock.macroHeadline}`
    this.newsEl.title = s.stock.macroHeadline
    this.renderCountdown(s)
  }

  private intCountText(s: GameState): string {
    return `⏱ ${fmt('ref_mk_next_interest_fmt', { sec: String(Math.ceil(interestTickCountdownMs(s.bank, performance.now()) / 1000)) })}`
  }

  private renderCountdown(s: GameState): void {
    const ic = this.bankGrid?.querySelector<HTMLElement>('.mk-int-count')
    if (ic) { const t = this.intCountText(s); if (ic.textContent !== t) ic.textContent = t }
    if (!this.countEl) return
    const sec = this.secondsToNextTick(s)
    const txt = sec > 0 ? `⏱ ${fmt('ref_mk_next_update_fmt', { sec: String(sec) })}` : `⏱ ${i18n.t('ref_mk_updating')}`
    if (this.countEl.textContent !== txt) this.countEl.textContent = txt
  }

  /* ── Borsa: portföy özeti / boş durum ── */
  private portfolioSig(s: GameState): string {
    const sum = portfolioSummary(s.stock)
    const cheapest = Math.ceil(Math.min(...Object.values(s.stock.tickers).map((t) => t.price)) * (1 + STOCK_COMMISSION))
    return `${Math.round(sum.totalValue)}|${Math.round(sum.totalCost)}|${sum.holdings}|${s.money >= cheapest}`
  }

  private portfolioHtml(s: GameState): string {
    const sum = portfolioSummary(s.stock)
    if (sum.holdings <= 0) {
      const cheapest = Math.ceil(Math.min(...Object.values(s.stock.tickers).map((t) => t.price)) * (1 + STOCK_COMMISSION))
      if (s.money >= cheapest) return `<div class="mk-pf__empty">${i18n.t('ref_mk_empty_portfolio')}</div>`
      return `<div class="mk-pf__empty">${fmt('ref_mk_empty_poor_fmt', { price: m(cheapest) })}
        <button class="mk-pf__go" type="button" data-nav="career">${i18n.t('ref_mk_go_career')}</button></div>`
    }
    const pct = sum.totalCost > 0 ? (sum.totalPl / sum.totalCost) * 100 : 0
    const dir = plDir(sum.totalPl)
    return `
      <div class="mk-pf__cell"><span>${i18n.t('ref_market_portfolio_title')} · ${fmt('ref_market_portfolio_assets_fmt', { count: String(sum.holdings) })}</span><b>${m(sum.totalValue)}</b></div>
      <div class="mk-pf__cell end"><span>${i18n.t('ref_market_portfolio_unrealized')}</span><b class="ref-pl-${dir}">${signed(sum.totalPl)} (${sum.totalPl > 0 ? '+' : ''}${pct.toFixed(1)}%)</b></div>`
  }

  /* ── Borsa: satırlar (bir kez kurulur, yerinde güncellenir) ── */
  private buildRow(t: StockTicker): HTMLElement {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'mk-row'
    row.dataset.stockTrade = t.id
    row.innerHTML = `
      <span class="mk-row__id"><b class="mk-row__name">${t.emoji} ${stockTickerName(t.id)}<em class="mk-row__tag"></em></b><span class="mk-row__sub"></span></span>
      <span class="mk-row__spark"></span>
      <span class="mk-row__num"><b class="mk-row__price"></b><span class="mk-chg"></span></span>`
    return row
  }

  private updateRow(row: HTMLElement, t: StockTicker, s: GameState, flash: boolean): void {
    const chg = tickerChangePct(t)
    const crashing = isBankruptTicker(s.stock, t.id)
    const buyCost = Math.ceil(t.price * (1 + STOCK_COMMISSION))
    const pl = profitLoss(t)
    const plPct = t.shares > 0 && t.avgBuyPrice > 0 ? (pl / (t.avgBuyPrice * t.shares)) * 100 : 0
    const sub = t.shares > 0
      ? `${fmt('ref_market_shares_owned_fmt', { count: String(t.shares) })} · <span class="ref-pl-${plDir(pl)}">${signed(pl)} (${pl > 0 ? '+' : ''}${plPct.toFixed(1)}%)</span>`
      : s.money >= buyCost
        ? fmt('ref_mk_buy_from_fmt', { amount: m(buyCost) })
        : `<span class="mk-need">${fmt('ref_mk_need_fmt', { amount: m(buyCost) })}</span>`
    const chgHtml = chg === null
      ? `<span class="mk-chg flat" title="${i18n.t('ref_mk_no_change_title')}">—</span>`
      : `<span class="mk-chg ${chg >= 0 ? 'up' : 'down'}">${chg >= 0 ? '▲' : '▼'} ${Math.abs(chg).toFixed(1)}%</span>`
    const sig = `${Math.round(t.price)}|${t.shares}|${Math.round(pl)}|${t.history.length}|${t.history[t.history.length - 1]}|${crashing}|${sub}|${chg === null ? 'n' : chg.toFixed(1)}`
    if (row.dataset.sig === sig) return
    row.dataset.sig = sig
    const q = <T extends HTMLElement>(sel: string) => row.querySelector<T>(sel)!
    q('.mk-row__tag').textContent = crashing ? i18n.t('ref_mk_crashing') : ''
    q('.mk-row__sub').innerHTML = sub
    q('.mk-row__spark').innerHTML = sparkSvg(t.history, 56, 26, 'mk-spark')
    q('.mk-row__price').textContent = m(t.price)
    q('.mk-row__num').lastElementChild!.outerHTML = chgHtml
    if (flash) {
      row.classList.remove('mk-flash')
      void row.offsetWidth
      row.classList.add('mk-flash')
    }
  }

  /* ── Banka ── */
  private bankSig(s: GameState): string {
    return [
      Math.round(s.bank.deposit), Math.round(s.bank.bonds), Math.round(s.bank.loan), Math.round(s.bank.creditScore),
      Math.round(s.maxAvailableLoan()), Math.floor(s.money), (s.stock.centralBankRate * 1000).toFixed(0),
      JSON.stringify(this.bkMode), JSON.stringify(this.bkPct),
    ].join('|')
  }

  /** Bir bankacılık kartı için tek kaynak: tutar, önizleme satırları, pasif neden. */
  private bankPlan(s: GameState, mode: BankMode) {
    const central = s.stock.centralBankRate
    const pct = this.bkPct[mode]
    const loan = s.bank.loan
    const maxAvail = Math.floor(s.maxAvailableLoan())
    const cash = Math.floor(s.money)
    const rows: { label: string; value: string; strong?: boolean }[] = []
    let amount = 0
    let why = ''
    let label = ''
    const perMin = (bal: number, perTick: number) => Math.floor(bal * perTick)
    const dep = Math.floor(s.bank.deposit)
    const bnd = Math.floor(s.bank.bonds)
    switch (mode) {
      case 'in': {
        amount = Math.floor(cash * pct / 100)
        if (cash <= 0 || amount <= 0) why = i18n.t('ref_mk_why_no_cash')
        const after = dep + amount
        rows.push({ label: i18n.t('ref_mk_pv_amount'), value: m(amount), strong: true },
          { label: i18n.t('ref_mk_pv_balance_after'), value: m(after) },
          { label: i18n.t('ref_mk_pv_earn'), value: fmt('ref_mk_pv_per_min_fmt', { amount: m(perMin(after, perTickDepositRate(central))) }) },
          { label: i18n.t('ref_trade_after_cash'), value: m(cash - amount) })
        label = i18n.t('ref_market_deposit_button'); break
      }
      case 'out': {
        amount = Math.floor(dep * pct / 100)
        if (dep <= 0 || amount <= 0) why = i18n.t('ref_mk_why_no_balance')
        const after = dep - amount
        rows.push({ label: i18n.t('ref_mk_pv_amount'), value: m(amount), strong: true },
          { label: i18n.t('ref_mk_pv_balance_after'), value: m(after) },
          { label: i18n.t('ref_mk_pv_earn'), value: fmt('ref_mk_pv_per_min_fmt', { amount: m(perMin(after, perTickDepositRate(central))) }) },
          { label: i18n.t('ref_trade_after_cash'), value: m(cash + amount) })
        label = i18n.t('ref_market_withdraw_button'); break
      }
      case 'buy': {
        amount = Math.floor(cash * pct / 100)
        if (cash <= 0 || amount <= 0) why = i18n.t('ref_mk_why_no_cash')
        const after = bnd + amount
        rows.push({ label: i18n.t('ref_mk_pv_amount'), value: m(amount), strong: true },
          { label: i18n.t('ref_mk_pv_balance_after'), value: m(after) },
          { label: i18n.t('ref_mk_pv_earn'), value: fmt('ref_mk_pv_per_min_fmt', { amount: m(perMin(after, perTickBondRate(central))) }) },
          { label: i18n.t('ref_trade_after_cash'), value: m(cash - amount) })
        label = i18n.t('ref_trade_buy'); break
      }
      case 'sell': {
        amount = Math.floor(bnd * pct / 100)
        if (bnd <= 0 || amount <= 0) why = i18n.t('ref_mk_why_no_balance')
        const after = bnd - amount
        rows.push({ label: i18n.t('ref_mk_pv_amount'), value: m(amount), strong: true },
          { label: i18n.t('ref_mk_pv_balance_after'), value: m(after) },
          { label: i18n.t('ref_mk_pv_earn'), value: fmt('ref_mk_pv_per_min_fmt', { amount: m(perMin(after, perTickBondRate(central))) }) },
          { label: i18n.t('ref_trade_after_cash'), value: m(cash + amount) })
        label = i18n.t('ref_trade_sell'); break
      }
      case 'borrow': {
        // Eski mantık korunur: varsayılan = kullanılabilir limitin yarısı; gösterilen tutar == çekilen tutar.
        amount = Math.floor(maxAvail * pct / 100)
        if (reputationLoanBlocked(s.reputation) && maxAvail <= 0) why = i18n.t('ref_mk_why_rep')
        else if (amount < MIN_LOAN) why = fmt('ref_mk_why_limit_fmt', { max: m(maxAvail), min: m(MIN_LOAN) })
        const after = loan + amount
        rows.push({ label: i18n.t('ref_mk_pv_amount'), value: m(amount), strong: true },
          { label: i18n.t('ref_mk_pv_debt_after'), value: m(after) },
          { label: i18n.t('ref_mk_pv_cost'), value: fmt('ref_mk_pv_per_min_fmt', { amount: m(perMin(after, perTickLoanRate(central, s.bank.creditScore))) }) },
          { label: i18n.t('ref_trade_after_cash'), value: m(cash + amount) })
        label = i18n.t('ref_market_take_loan_button'); break
      }
      case 'repay': {
        const payable = Math.min(Math.floor(loan), cash)
        amount = Math.floor(payable * pct / 100)
        if (loan <= 0) why = i18n.t('ref_mk_why_no_loan')
        else if (amount <= 0) why = i18n.t('ref_market_toast_no_repay_cash')
        const after = Math.max(0, Math.floor(loan) - amount)
        rows.push({ label: i18n.t('ref_mk_pv_amount'), value: m(amount), strong: true },
          { label: i18n.t('ref_mk_pv_debt_after'), value: m(after) },
          { label: i18n.t('ref_mk_pv_cost'), value: fmt('ref_mk_pv_per_min_fmt', { amount: m(perMin(after, perTickLoanRate(central, s.bank.creditScore))) }) },
          { label: i18n.t('ref_trade_after_cash'), value: m(cash - amount) })
        label = i18n.t('ref_market_repay_loan_button'); break
      }
    }
    return { amount, rows, why, label }
  }

  private bankCardHtml(s: GameState, card: BankCard): string {
    const central = s.stock.centralBankRate
    const mode = this.bkMode[card]
    const [m1, m2] = BANK_MODES[card]
    const plan = this.bankPlan(s, mode)
    const icon = card === 'save' ? '💰' : card === 'bond' ? '📜' : '🏦'
    const title = card === 'save' ? i18n.t('ref_mk_save_title') : card === 'bond' ? i18n.t('ref_market_bonds_label') : i18n.t('ref_market_kpi_loan')
    const modeLbl = (id: BankMode) => id === 'in' ? i18n.t('ref_market_deposit_button') : id === 'out' ? i18n.t('ref_market_withdraw_button')
      : id === 'buy' ? i18n.t('ref_trade_buy') : id === 'sell' ? i18n.t('ref_trade_sell')
      : id === 'borrow' ? i18n.t('ref_market_take_loan_button') : i18n.t('ref_market_repay_loan_button')
    let bal = 0
    let rateLine = ''
    let extra = ''
    if (card === 'save') {
      bal = Math.floor(s.bank.deposit)
      rateLine = fmt('ref_mk_rate_earn_fmt', { rate: (depositRate(central) * 100).toFixed(1), amount: m(Math.floor(bal * perTickDepositRate(central))) })
    } else if (card === 'bond') {
      bal = Math.floor(s.bank.bonds)
      rateLine = fmt('ref_mk_rate_earn_fmt', { rate: (bondRate(central) * 100).toFixed(1), amount: m(Math.floor(bal * perTickBondRate(central))) })
    } else {
      bal = Math.floor(s.bank.loan)
      rateLine = fmt('ref_mk_rate_cost_fmt', { rate: (loanRate(central, s.bank.creditScore) * 100).toFixed(1), amount: m(Math.floor(bal * perTickLoanRate(central, s.bank.creditScore))) })
      const avail = Math.floor(s.maxAvailableLoan())
      extra = `<div class="mk-card__limit">${fmt('ref_mk_loan_limit_fmt', { max: m(avail), cap: m(avail + bal), debt: m(bal) })}</div>`
    }
    const chips = [25, 50, 100].map((p) =>
      `<button class="mk-chip${this.bkPct[mode] === p ? ' on' : ''}" type="button" data-bk-pct="${p}" data-bk-card="${card}">${p === 100 ? i18n.t('ref_trade_max') : `${p}%`}</button>`).join('')
    const pv = plan.rows.map((r) => `<div class="mk-pv__row${r.strong ? ' strong' : ''}"><span>${r.label}</span><b>${r.value}</b></div>`).join('')
    const disabled = plan.why !== ''
    return `
      <section class="mk-card" data-card="${card}">
        <div class="mk-card__head">
          <span class="mk-card__title">${icon} ${title}</span>
          <b class="mk-card__bal${card === 'loan' && bal > 0 ? ' debt' : ''}">${m(bal)}</b>
        </div>
        <div class="mk-card__rate">${rateLine}</div>
        ${extra}
        <div class="mk-seg" role="tablist">
          <button class="mk-seg__btn${mode === m1 ? ' on' : ''}" type="button" data-bk-mode="${m1}" data-bk-card="${card}">${modeLbl(m1)}</button>
          <button class="mk-seg__btn${mode === m2 ? ' on' : ''}" type="button" data-bk-mode="${m2}" data-bk-card="${card}">${modeLbl(m2)}</button>
        </div>
        <div class="mk-chips">${chips}</div>
        <div class="mk-pv">${pv}</div>
        <button class="mk-act ${mode}" type="button" data-bank="${BANK_DATA_KEY[mode]}" data-amount="${plan.amount}"${mode === 'borrow' ? ` data-loan-amount="${plan.amount}"` : ''} ${disabled ? 'disabled' : ''}>${plan.label} · ${m(plan.amount)}</button>
        ${disabled ? `<div class="mk-why" role="note">${plan.why}</div>` : ''}
      </section>`
  }

  private bankHtml(s: GameState): string {
    const loan = Math.floor(s.bank.loan)
    const central = s.stock.centralBankRate
    let banner = ''
    if (loan > 0) {
      const cost = Math.floor(loan * perTickLoanRate(central, s.bank.creditScore))
      const risk = s.bank.deposit + s.bank.bonds < loan * 0.08
      banner = `<div class="mk-debt${risk ? ' risk' : ''}">
        <b>${fmt('ref_mk_debt_banner_fmt', { debt: m(loan), cost: m(cost) })}</b>
        ${risk ? `<span>${i18n.t('ref_mk_debt_risk')}</span>` : ''}</div>`
    }
    const order: BankCard[] = loan > 0 ? ['loan', 'save', 'bond'] : ['save', 'bond', 'loan']
    return `
      ${banner}
      <div class="mk-bank__top">
        <span>${i18n.t('ref_market_kpi_cash')}: <b>${m(s.money)}</b></span>
        <span>${i18n.t('ref_market_credit_score_label')}: <b>${Math.round(s.bank.creditScore)}</b></span>
        <span class="mk-int-count">${this.intCountText(s)}</span>
      </div>
      ${order.map((c) => this.bankCardHtml(s, c)).join('')}
      <div class="mk-note">${i18n.t('ref_mk_interest_note')}</div>`
  }

  /* ── Sigorta ── */
  private insCostFor(s: GameState, kind: keyof InsuranceState): number {
    const only: InsuranceState = { business: false, illegal: false, dynasty: false }
    only[kind] = true
    const totalBiz = Object.values(s.producers).reduce((a, b) => a + (b ?? 0), 0)
    return insuranceDailyCost(only, totalBiz, s.ipoCount, s.incomePerDay())
  }

  private insSig(s: GameState): string {
    return `${s.insurance.business}|${s.insurance.illegal}|${s.insurance.dynasty}|${this.insCostFor(s, 'business')}|${this.insCostFor(s, 'illegal')}|${this.insCostFor(s, 'dynasty')}|${Math.floor(s.money)}|${s.heirlessDeathPenalty()}`
  }

  private insHtml(s: GameState): string {
    const totalBiz = Object.values(s.producers).reduce((a, b) => a + (b ?? 0), 0)
    const illegalOwned = PRODUCERS.some((p) => p.illegal && (s.producers[p.id] ?? 0) > 0)
    // Motorun kendi hesabı: sigortalı / sigortasız mirasçısız ölüm cezası (anlık geri alınır, olay yok).
    const flag = s.insurance.dynasty
    s.insurance.dynasty = true; const insured = s.heirlessDeathPenalty()
    s.insurance.dynasty = false; const uninsured = s.heirlessDeathPenalty()
    s.insurance.dynasty = flag
    const dyn = { insured, uninsured }
    const defs: { kind: keyof InsuranceState; ico: string; name: string; prot: string }[] = [
      { kind: 'business', ico: '🏢', name: i18n.t('ref_market_insurance_business'), prot: i18n.t('ref_mk_ins_protects_business') },
      { kind: 'illegal',  ico: '🕶️', name: i18n.t('ref_market_insurance_illegal'),  prot: i18n.t('ref_mk_ins_protects_illegal') },
      { kind: 'dynasty',  ico: '👨‍👩‍👧', name: i18n.t('ref_market_insurance_dynasty'),  prot: fmt('ref_mk_ins_protects_dynasty', { insured: m(dyn.insured), uninsured: m(dyn.uninsured) }) },
    ]
    return defs.map((d) => {
      const on = s.insurance[d.kind]
      const cost = this.insCostFor(s, d.kind)
      const ratio = s.money > 0 ? cost / s.money : Infinity
      const pct = Number.isFinite(ratio) ? (ratio > 9.99 ? '>999%' : ratio < 0.01 ? '<1%' : `${Math.round(ratio * 100)}%`) : '—'
      let verdict: string
      let tone: 'good' | 'warn' | 'muted'
      if (d.kind === 'dynasty' && dyn.uninsured <= 0) { verdict = i18n.t('ref_mk_ins_v_none'); tone = 'muted' }
      else if (d.kind === 'business' && totalBiz === 0) { verdict = i18n.t('ref_mk_ins_v_no_firms'); tone = 'muted' }
      else if (d.kind === 'illegal' && !illegalOwned) { verdict = i18n.t('ref_mk_ins_v_no_illegal'); tone = 'muted' }
      else if (ratio > 0.5) { verdict = i18n.t('ref_mk_ins_v_pricey'); tone = 'warn' }
      else { verdict = i18n.t('ref_mk_ins_v_worth'); tone = 'good' }
      return `
        <div class="mk-ins__card${on ? ' on' : ''}">
          <div class="mk-ins__head">
            <span class="mk-ins__name">${d.ico} ${d.name}</span>
            <span class="mk-ins__state${on ? ' on' : ''}">${on ? i18n.t('ref_market_ins_active_label') : i18n.t('ref_market_ins_inactive_label')}</span>
          </div>
          <div class="mk-ins__prot">${d.prot}</div>
          <div class="mk-ins__cost">${fmt('ref_mk_ins_cost_fmt', { cost: m(cost), pct })}</div>
          <div class="mk-ins__verdict ${tone}">${verdict}</div>
          <button class="mk-ins__btn${on ? ' off' : ''}" type="button" data-ins-toggle="${d.kind}">${on ? i18n.t('ref_market_ins_toggle_off') : i18n.t('ref_market_ins_toggle_on')}</button>
        </div>`
    }).join('')
  }

  /* ── IPO ── */
  private ipoSig(s: GameState): string {
    const ipo = s.ipoProgress()
    return `${s.prestigePoints}|${s.ipoCount}|${Math.round(ipo.pct)}|${ipo.ready}|${this.ipoConfirming}|${ipo.ready ? Math.round(s.money) : 0}`
  }

  private ipoHtml(s: GameState): string {
    const ipo = s.ipoProgress()
    const pending = s.pendingPrestigePoints()
    let body = ''
    if (!ipo.ready) {
      const left = Math.max(0, ipo.target - ipo.current)
      body = `<div class="mk-why" role="note">${fmt('ref_mk_ipo_need_fmt', { amount: m(left), pct: String(Math.round(ipo.pct)) })}</div>
        <button class="ref-ipo-confirm-btn" type="button" data-ipo-action="confirm1" disabled>${i18n.t('ref_market_ipo_start_btn')}</button>`
    } else {
      const pv = s.ipoPreview()
      const summary = `
        <div class="mk-ipo__list">
          <div class="lose"><b>−</b><span>${fmt('ref_mk_ipo_lose_fmt', { firms: String(pv.businessesOwned), upgrades: String(pv.upgradesOwned), managers: String(pv.managersOwned) })}</span></div>
          <div class="gain"><b>+</b><span>${fmt('ref_mk_ipo_gain_fmt', { pts: String(pv.pointsToEarn), mult: pv.newMultiplier.toFixed(2), cash: m(pv.startingCash) })}</span></div>
          <div class="keep"><b>=</b><span>${i18n.t('ref_mk_ipo_keep')}</span></div>
        </div>`
      body = this.ipoConfirming
        ? `${summary}
           <div class="mk-ipo__btns">
             <button class="mk-ipo__cancel" type="button" data-ipo-action="cancel">${i18n.t('ref_mk_ipo_cancel')}</button>
             <button class="ref-ipo-confirm-btn confirming" type="button" data-ipo-action="confirm2">⚠️ ${i18n.t('ref_mk_ipo_final_btn')}</button>
           </div>`
        : `${summary}
           <button class="ref-ipo-confirm-btn" type="button" data-ipo-action="confirm1">${i18n.t('ref_market_ipo_start_btn')}</button>`
    }
    return `
      <div class="ref-ipo-card__row"><span>${i18n.t('ref_market_prestige_points_label')}</span><b>${s.prestigePoints}</b></div>
      <div class="ref-ipo-card__row"><span>${i18n.t('ref_market_ipo_gain_label')}</span><b>${fmt('ref_market_ipo_pending_pts_fmt', { count: String(pending) })}</b></div>
      <div class="ref-ipo-card__row"><span>${i18n.t('ref_market_ipo_next_threshold')}</span><b class="${ipo.ready ? 'ready' : ''}">${ipo.ready ? i18n.t('ref_market_ipo_ready_badge') : `${Math.round(ipo.pct)}%`}</b></div>
      <div class="ref-perf-track"><div class="ref-perf-fill ${ipo.ready ? 'high' : 'medium'}" style="width:${Math.round(ipo.pct)}%"></div></div>
      <div class="ref-ipo-card__meta">${fmt('ref_market_ipo_total_earnings_fmt', { current: fmtMoney(Math.round(ipo.current)), target: fmtMoney(Math.round(ipo.target)) })}</div>
      ${body}`
  }

  /* ── Canlı tazeleme: yerinde güncelleme; yalnız imzası değişen blok yeniden kurulur ── */
  refresh(state: GameState): void {
    this.state = state
    if (!this.kpiStrip) return  // mock modda canlı veri yok
    this.kpiStrip.update(this.buildKpis(state))
    this.renderCountdown(state)

    // Parmak basılıyken DOM'u yeniden kurma (dokunuş yutulmasın) — bırakılınca tazelenir.
    if (this.pressing) return

    const pSig = this.pulseSig(state)
    if (pSig !== this.lastPulseSig) { this.lastPulseSig = pSig; this.renderPulse(state) }

    const pfSig = this.portfolioSig(state)
    if (pfSig !== this.lastPortfolioSig && this.portfolioCard) {
      this.lastPortfolioSig = pfSig
      this.portfolioCard.innerHTML = this.portfolioHtml(state)
    }
    for (const t of Object.values(state.stock.tickers)) {
      const row = this.rows.get(t.id)
      if (row) this.updateRow(row, t, state, true)
    }
    this.syncTradePanel(state)

    // Ağır sekmeler yalnız görünürken kurulur
    const active = this.tabs?.active
    const bSig = this.bankSig(state)
    if (active === 'bank' && bSig !== this.lastBankSig && this.bankGrid) {
      this.lastBankSig = bSig
      this.bankGrid.innerHTML = this.bankHtml(state)
    }
    if (active === 'ins') {
      const insSig = this.insSig(state)
      if (insSig !== this.lastInsSig && this.insGrid) { this.lastInsSig = insSig; this.insGrid.innerHTML = this.insHtml(state) }
      const iSig = this.ipoSig(state)
      if (iSig !== this.lastIpoSig && this.ipoCard) { this.lastIpoSig = iSig; this.ipoCard.innerHTML = this.ipoHtml(state) }
    }
  }

  private rerenderBank(s: GameState): void {
    if (!this.bankGrid) return
    this.lastBankSig = this.bankSig(s)
    this.bankGrid.innerHTML = this.bankHtml(s)
  }

  /* ── Tıklamalar (GameState public API — ekonomi mantığına dokunmaz) ── */
  private handleClick(e: MouseEvent): void {
    const s = this.state
    if (!s) return
    const el = e.target as HTMLElement

    // ── Boş durum: sonraki adıma git ──
    const navBtn = el.closest<HTMLElement>('[data-nav]')
    if (navBtn) {
      navBtn.dispatchEvent(new CustomEvent('ref-nav', { bubbles: true, detail: { tab: navBtn.dataset.nav } }))
      return
    }

    // ── Borsa: hisse satırı → alım/satım paneli ──
    const tradeBtn = el.closest<HTMLElement>('[data-stock-trade]')
    if (tradeBtn) {
      this.openTradePanel(s, tradeBtn.dataset.stockTrade!)
      return
    }

    // ── Sigorta toggle ──
    const insBtn = el.closest<HTMLButtonElement>('[data-ins-toggle]')
    if (insBtn && !insBtn.disabled) {
      const kind = insBtn.dataset.insToggle as keyof InsuranceState
      s.toggleInsurance(kind)
      refToast(s.insurance[kind] ? i18n.t('ref_market_insurance_activated') : i18n.t('ref_market_insurance_deactivated'), 'ok')
      if (this.insGrid) { this.lastInsSig = this.insSig(s); this.insGrid.innerHTML = this.insHtml(s) }
      return
    }

    // ── IPO: özet + açık onay (vazgeç / evet) ──
    const ipoBtn = el.closest<HTMLButtonElement>('[data-ipo-action]')
    if (ipoBtn && !ipoBtn.disabled) {
      const a = ipoBtn.dataset.ipoAction
      if (a === 'confirm1') this.ipoConfirming = true
      else if (a === 'cancel') this.ipoConfirming = false
      else if (a === 'confirm2') {
        this.ipoConfirming = false
        const pts = s.doPrestige()
        refToast(pts > 0 ? fmt('ref_market_toast_ipo_done_fmt', { pts: String(pts) }) : i18n.t('ref_market_toast_ipo_failed'), pts > 0 ? 'ok' : 'err')
      }
      if (this.ipoCard) { this.lastIpoSig = this.ipoSig(s); this.ipoCard.innerHTML = this.ipoHtml(s) }
      if (a === 'confirm2') this.refresh(s)
      return
    }

    // ── Banka: mod / yüzde seçimi ──
    const modeBtn = el.closest<HTMLElement>('[data-bk-mode]')
    if (modeBtn) {
      this.bkMode[modeBtn.dataset.bkCard as BankCard] = modeBtn.dataset.bkMode as BankMode
      this.rerenderBank(s)
      return
    }
    const pctBtn = el.closest<HTMLElement>('[data-bk-pct]')
    if (pctBtn) {
      const card = pctBtn.dataset.bkCard as BankCard
      this.bkPct[this.bkMode[card]] = Number(pctBtn.dataset.bkPct)
      this.rerenderBank(s)
      return
    }

    // ── Banka: işlem (butonda yazan tutar == işlenen tutar) ──
    const bankBtn = el.closest<HTMLButtonElement>('[data-bank]')
    if (!bankBtn || bankBtn.disabled) return
    const amount = Number(bankBtn.dataset.amount ?? bankBtn.dataset.loanAmount ?? '')
    if (!Number.isFinite(amount) || amount <= 0) return
    const fail = i18n.t('ref_market_toast_action_failed')
    let ok = false
    let msg = fail
    switch (bankBtn.dataset.bank) {
      case 'deposit': ok = s.bankDeposit(amount); msg = ok ? fmt('ref_market_toast_deposited_fmt', { amount: m(amount) }) : fail; break
      case 'withdraw': ok = s.bankWithdraw(amount); msg = ok ? fmt('ref_market_toast_withdrew_fmt', { amount: m(amount) }) : fail; break
      case 'bond_buy': ok = s.bankBuyBonds(amount); msg = ok ? fmt('ref_mk_toast_bond_buy_fmt', { amount: m(amount) }) : fail; break
      case 'bond_sell': ok = s.bankSellBonds(amount); msg = ok ? fmt('ref_mk_toast_bond_sell_fmt', { amount: m(amount) }) : fail; break
      case 'loan_take':
        if (amount < MIN_LOAN) { refToast(i18n.t('ref_market_toast_no_credit'), 'err'); return }
        ok = s.bankTakeLoan(amount); msg = ok ? fmt('ref_market_toast_loan_taken_fmt', { amount: m(amount) }) : i18n.t('ref_market_toast_bank_rejected'); break
      case 'loan_repay': ok = s.bankRepayLoan(amount); msg = ok ? fmt('ref_market_toast_repaid_fmt', { amount: m(amount) }) : fail; break
      default: return
    }
    refToast(msg, ok ? 'ok' : 'err')
    if (ok && bankBtn.dataset.bank === 'loan_repay' && s.bank.loan <= 0) this.bkMode.loan = 'borrow'
    this.refresh(s)
    this.rerenderBank(s)
  }

  /* ── Alım/satım paneli (bottom sheet) ── */
  private tradeOverlay: HTMLElement | null = null
  private tradeDismiss: (() => void) | null = null
  private tradeBusy = false
  private tradeSyncFn: ((s: GameState) => void) | null = null

  private closeTradePanel(): void {
    if (this.tradeOverlay) {
      this.tradeOverlay.remove()
      this.tradeOverlay = null
    }
    this.tradeDismiss?.(); this.tradeDismiss = null
    this.tradeSyncFn = null
    this.tradeBusy = false
  }

  /** Fiyat/pozisyon/nakit değiştiyse açık paneli (seçimi koruyarak) tazele. */
  private syncTradePanel(s: GameState): void { this.tradeSyncFn?.(s) }

  private resolveTradeQty(s: GameState, tickerId: string, mode: 'buy' | 'sell', key: string): number {
    const t = s.stock.tickers[tickerId]
    if (!t) return 0
    const base = mode === 'buy' ? Math.floor(s.money / (t.price * (1 + STOCK_COMMISSION))) : t.shares
    if (key === 'max') return base
    if (key === '50') return Math.floor(base * 0.5)
    const n = Number(key)
    return Number.isFinite(n) ? Math.min(n, base) : 0
  }

  private openTradePanel(s: GameState, tickerId: string): void {
    this.closeTradePanel()
    const ticker = s.stock.tickers[tickerId]
    if (!ticker) return
    const canBuy = Math.floor(s.money / (ticker.price * (1 + STOCK_COMMISSION))) >= 1
    let mode: 'buy' | 'sell' = canBuy || ticker.shares <= 0 ? 'buy' : 'sell'
    let preset = mode === 'buy' ? '1' : 'max'
    let updatedNote = false

    const overlay = document.createElement('div')
    overlay.className = 'ref-trade-overlay'
    const sheet = document.createElement('div')
    sheet.className = 'ref-trade-sheet'
    overlay.appendChild(sheet)
    this.tradeOverlay = overlay
    this.tradeDismiss = registerSheetDismiss(() => this.closeTradePanel())

    // Panelin gösterdiği durum imzası: fiyat, pozisyon, nakit.
    let renderedPrice = ticker.price
    let renderedSig = ''
    const sigOf = () => { const t = s.stock.tickers[tickerId]!; return `${t.price}|${t.shares}|${Math.floor(s.money)}|${t.history.length}` }
    const render = () => {
      renderedPrice = s.stock.tickers[tickerId]?.price ?? renderedPrice
      renderedSig = sigOf()
      sheet.innerHTML = this.tradePanelHtml(s, tickerId, mode, preset, updatedNote)
    }
    this.tradeSyncFn = (st) => {
      if (this.pressing) return
      const t = st.stock.tickers[tickerId]
      if (!t) return
      if (sigOf() === renderedSig) return
      updatedNote = t.price !== renderedPrice
      render()
    }

    overlay.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement
      if (target === overlay || target.closest('[data-trade-close]')) { this.closeTradePanel(); return }
      const qBtn = target.closest<HTMLButtonElement>('[data-trade-qty]')
      if (qBtn && !qBtn.disabled) {
        mode = qBtn.dataset.tradeMode as 'buy' | 'sell'
        preset = qBtn.dataset.tradeQty!
        updatedNote = false
        render(); return
      }
      const confirmBtn = target.closest<HTMLButtonElement>('[data-trade-confirm]')
      if (confirmBtn && !confirmBtn.disabled) {
        if (this.tradeBusy) return                 // çift tıklama/çift işlem koruması
        // Fiyat değiştiyse: yeniden doğrula + yeni tutarı göster, sessiz işlem YOK.
        const livePrice = s.stock.tickers[tickerId]?.price ?? renderedPrice
        if (livePrice !== renderedPrice) {
          refToast(i18n.t('ref_trade_price_changed'), 'err')
          updatedNote = true
          render(); return
        }
        this.tradeBusy = true
        const qty = this.resolveTradeQty(s, tickerId, mode, preset)
        let ok = false
        let toast = ''
        if (mode === 'buy') {
          const pv = previewStockBuy(s.stock, tickerId, qty, s.money)
          ok = pv.qty > 0 && s.stockBuy(tickerId, pv.qty)
          toast = ok ? fmt('ref_mk_toast_bought_fmt', { qty: String(pv.qty), total: m(pv.total) }) : i18n.t('ref_market_insufficient_cash')
        } else {
          const pv = previewStockSell(s.stock, tickerId, qty, s.money)
          ok = pv.qty > 0 && s.stockSell(tickerId, pv.qty)
          toast = ok ? fmt('ref_mk_toast_sold_fmt', { qty: String(pv.qty), total: m(pv.net) }) : i18n.t('ref_market_stock_not_found')
        }
        refToast(toast, ok ? 'ok' : 'err')
        this.closeTradePanel()
        this.refresh(s)
      }
    })
    document.body.appendChild(overlay)
    render()
  }

  /** Panel içeriği — previewStockBuy/Sell TEK KAYNAK; önizleme == gerçek işlem. */
  private tradePanelHtml(s: GameState, tickerId: string, mode: 'buy' | 'sell', preset: string, updated: boolean): string {
    const t = s.stock.tickers[tickerId]!
    const chg = tickerChangePct(t)
    const buyMode = mode === 'buy'
    const pos = profitLoss(t)
    const maxAff = Math.floor(s.money / (t.price * (1 + STOCK_COMMISSION)))
    const qty = this.resolveTradeQty(s, tickerId, mode, preset)
    const chip = (md: 'buy' | 'sell', key: string, label: string, avail: number): string => {
      const need = key === 'max' ? 1 : key === '50' ? 2 : Number(key)
      const off = avail < need
      const on = md === mode && key === preset
      return `<button class="ref-trade-qty-btn${on ? ' on' : ''}" type="button" data-trade-mode="${md}" data-trade-qty="${key}" ${off ? 'disabled' : ''}>${label}</button>`
    }
    const buyChips = [chip('buy', '1', '1', maxAff), chip('buy', '10', '10', maxAff), chip('buy', '50', '50%', maxAff), chip('buy', 'max', i18n.t('ref_trade_max'), maxAff)].join('')
    const sellChips = [chip('sell', '1', '1', t.shares), chip('sell', '10', '10', t.shares), chip('sell', '50', '50%', t.shares), chip('sell', 'max', i18n.t('ref_mk_all'), t.shares)].join('')

    let previewRows = ''
    let confirmLabel = ''
    let why = ''
    let confirmDisabled = true
    if (buyMode) {
      const pv = previewStockBuy(s.stock, tickerId, qty, s.money)
      confirmDisabled = pv.qty <= 0 || !pv.affordable
      confirmLabel = fmt('ref_mk_confirm_buy_fmt', { qty: String(pv.qty), total: m(pv.total) })
      if (maxAff < 1) why = fmt('ref_mk_why_short_fmt', { need: m(Math.ceil(t.price * (1 + STOCK_COMMISSION))), cash: m(s.money), short: m(Math.ceil(t.price * (1 + STOCK_COMMISSION)) - s.money) })
      else if (pv.qty <= 0) why = i18n.t('ref_mk_why_pick_qty')
      previewRows = `
        ${this.tradeRow(i18n.t('ref_trade_qty'), String(pv.qty))}
        ${this.tradeRow(i18n.t('ref_trade_unit_price'), m(pv.unitPrice))}
        ${this.tradeRow(i18n.t('ref_trade_commission'), m(pv.commission))}
        ${this.tradeRow(i18n.t('ref_trade_total'), m(pv.total), 'strong')}
        ${this.tradeRow(i18n.t('ref_trade_after_cash'), m(pv.afterCash), 'strong')}
        ${this.tradeRow(i18n.t('ref_trade_after_shares'), String(pv.afterShares))}`
    } else {
      const pv = previewStockSell(s.stock, tickerId, qty, s.money)
      confirmDisabled = pv.qty <= 0
      confirmLabel = fmt('ref_mk_confirm_sell_fmt', { qty: String(pv.qty), total: m(pv.net) })
      if (t.shares <= 0) why = i18n.t('ref_mk_why_no_shares')
      else if (pv.qty <= 0) why = i18n.t('ref_mk_why_pick_qty')
      previewRows = `
        ${this.tradeRow(i18n.t('ref_trade_qty'), String(pv.qty))}
        ${this.tradeRow(i18n.t('ref_trade_unit_price'), m(pv.unitPrice))}
        ${this.tradeRow(i18n.t('ref_trade_commission'), m(pv.commission))}
        ${this.tradeRow(i18n.t('ref_trade_net'), m(pv.net), 'strong')}
        ${this.tradeRow(i18n.t('ref_trade_realized'), `<span class="ref-pl-${plDir(pv.realizedPl)}">${signed(pv.realizedPl)}</span>`)}
        ${this.tradeRow(i18n.t('ref_trade_after_cash'), m(pv.afterCash), 'strong')}
        ${this.tradeRow(i18n.t('ref_trade_after_shares'), String(pv.afterShares))}`
    }
    const holdLine = t.shares > 0
      ? fmt('ref_mk_tr_hold_fmt', { count: String(t.shares), value: m(t.shares * t.price), pl: `<span class="ref-pl-${plDir(pos)}">${signed(pos)}</span>` })
      : i18n.t('ref_mk_tr_hold_none')

    return `
      <div class="ref-trade-handle"></div>
      <div class="ref-trade-head">
        <div class="ref-trade-title">${t.emoji} ${stockTickerName(t.id)}</div>
        <button class="ref-trade-close" type="button" data-trade-close aria-label="✕">✕</button>
      </div>
      <div class="mk-tr-price">
        <div class="mk-tr-price__main">
          <span class="ref-trade-price">${m(t.price)}</span>
          ${chg === null ? `<span class="mk-chg flat" title="${i18n.t('ref_mk_no_change_title')}">—</span>` : `<span class="mk-chg ${chg >= 0 ? 'up' : 'down'}">${chg >= 0 ? '▲' : '▼'} ${Math.abs(chg).toFixed(1)}%</span>`}
          ${updated ? `<em class="mk-tr-updated">${i18n.t('ref_mk_price_updated')}</em>` : ''}
        </div>
        ${sparkSvg(t.history, 110, 34, 'mk-spark mk-spark--lg')}
      </div>
      <div class="mk-tr-meta"><span>${holdLine}</span><span>${fmt('ref_mk_tr_cash_fmt', { cash: m(s.money) })}</span></div>
      <div class="mk-tr-lbl buy">${i18n.t('ref_trade_buy')}<small>${fmt('ref_mk_tr_cover_fmt', { count: String(maxAff) })}</small></div>
      <div class="ref-trade-qtyrow">${buyChips}</div>
      <div class="mk-tr-lbl sell">${i18n.t('ref_trade_sell')}</div>
      <div class="ref-trade-qtyrow">${sellChips}</div>
      <div class="ref-trade-preview">${previewRows}</div>
      ${confirmDisabled && why ? `<div class="mk-why" role="note">${why}</div>` : ''}
      <button class="ref-trade-confirm ${buyMode ? 'buy' : 'sell'}" type="button" data-trade-confirm ${confirmDisabled ? 'disabled' : ''}>${confirmLabel}</button>`
  }

  private tradeRow(label: string, value: string, mod = ''): string {
    return `<div class="ref-trade-row ${mod}"><span>${label}</span><b>${value}</b></div>`
  }

  // ── Mock (state yok) ─────────────────────────────────────────────────
  private buildMock(): void {
    this.el.appendChild(demoBanner(i18n.t('ref_market_demo_banner')))
    this.el.appendChild(new RefKpiStrip(buildMockKpi()).el)

    const sent = document.createElement('div')
    sent.className = 'ref-card-soft ref-detail-gauge'
    sent.style.margin = '8px 14px 0'
    sent.innerHTML = `
      <div class="ref-card-soft__title">${i18n.t('ref_market_sentiment_title')}</div>
      ${gaugeSvg(68, '#28C76F')}
      <div class="ref-sentiment-lbl">${i18n.t('ref_market_demo_sent_subtitle')}</div>`
    this.el.appendChild(sent)

    this.el.appendChild(sectionTitle(i18n.t('ref_market_stock_exchange_title'), i18n.t('ref_market_demo_stocks_subtitle')))
    const list = document.createElement('div')
    list.className = 'ref-stock-list'
    list.innerHTML = MOCK_STOCKS.map(s => {
      const up = s.change >= 0
      return `
        <div class="ref-stock-row">
          <div class="ref-stock-id">
            <span class="ref-stock-ticker">${s.ticker}</span>
            <span class="ref-stock-name">${i18n.t(s.nameKey)}</span>
          </div>
          ${spark(up)}
          <div class="ref-stock-num">
            <span class="ref-stock-price">${fmtMoney(s.price)}</span>
            <span class="ref-stock-chg ${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${Math.abs(s.change).toFixed(1)}%</span>
          </div>
        </div>`
    }).join('')
    this.el.appendChild(list)

    const note = document.createElement('div')
    note.className = 'ref-preview-note'
    note.textContent = i18n.t('ref_detail_preview_note')
    this.el.appendChild(note)
  }
}
