import { RefKpiStrip, type KpiItem } from './RefKpiStrip'
import { RefSubTabs } from './RefSubTabs'
import { sectionTitle, fmtMoney, fmtMoneyTrim, gaugeSvg, demoBanner, refToast, registerSheetDismiss } from './refShared'
import { i18n, fmt } from '../../i18n'
import { artImg } from './refArt'
import type { RefPage } from './RefApp'
import type { GameState, AttentionItem } from '../../game/GameState'
import {
  portfolioValue, type StockTicker, stockTickerName,
  fearLabel,
  previewStockBuy, previewStockSell,
  STOCK_TICK_MS, STOCK_COMMISSION, isBankruptTicker, macroHeadlineText,
} from '../../game/StockMarket'
import {
  interestTickCountdownMs, tickBankInterest, INTEREST_TICK_MS,
  depositRate, bondRate, loanRate,
  perTickDepositRate, perTickBondRate, perTickLoanRate,
  type BankState,
} from '../../game/FinanceBank'
import { BANKRUPTCY_LOAN_NETWORTH_RATIO } from '../../game/Bankruptcy'
import { insuranceDailyCost, type InsuranceState } from '../../game/Insurance'
import { reputationLoanBlocked } from '../../game/Reputation'
import { researchDepositInterestMult } from '../../game/Research'
import { PRODUCERS } from '../../game/Economy'
import * as PrestigeShopMod from '../../game/PrestigeShop'
import * as PrestigeTreeMod from '../../game/PrestigeTree'
import { COMMODITIES, createCommodityMarket, tickCommodityPrices, commodityChangePct, type CommodityId } from '../../game/Commodities'
import * as StockMod from '../../game/StockMarket'
const { PRESTIGE_SHOP_ITEMS } = PrestigeShopMod
const { PRESTIGE_TREE_NODES, hasNode } = PrestigeTreeMod
import type { IpoUnlock } from '../../game/IpoRounds'

/* ── Kredi güvenliği: motorun KENDİ iflas kuralı, saf fonksiyon olarak sorgulanır ──
 * tickBankInterest(bank, rate, now, otherLiquid) iflas kararını verir; motor artık nakdi ve hisse
 * portföyünü de borcu karşılayan likit varlık sayar. Aynı fonksiyonu kopya bir bankayla çağırıp
 * "bu bakiyeyle faiz gününde iflas var mı?" diye soruyoruz; motor kuralı (oran, kapsam) değişince
 * arayüz kendiliğinden doğru kalır, sayı kopyalamayız. (Eski "güvenlik mevduatı" yan çözümü kaldırıldı.) */
type TickProbe = (b: BankState, central: number, now: number, otherLiquid?: number) => { bankrupt: boolean } | null
const probeTick = tickBankInterest as unknown as TickProbe
function wouldBankrupt(loan: number, deposit: number, bonds: number, other: number, central: number, score: number): boolean {
  const b: BankState = { deposit, bonds, loan, creditScore: score, lastInterestTick: 1000, bankruptcyCooldownUntil: 0 }
  return probeTick(b, central, 1000 + INTEREST_TICK_MS, other)?.bankrupt === true
}
/** Bu borçla faiz gününde iflas olmaması için gereken asgari likit tutar (nakit + mevduat + tahvil + hisse; ikili arama). */
function reserveNeeded(loan: number, central: number, score: number): number {
  if (loan <= 0) return 0
  const safe = (x: number) => !wouldBankrupt(loan, 0, 0, x, central, score)
  if (safe(0)) return 0
  let lo = 0
  let hi = Math.ceil(loan)
  for (let i = 0; i < 40 && hi - lo > 1; i++) {
    const mid = Math.floor((lo + hi) / 2)
    if (safe(mid)) hi = mid; else lo = mid
  }
  return hi
}
/** Borcu karşılayan likit varlık: nakit + mevduat + tahvil + hisse portföyü (motorun iflas kontrolüyle aynı kapsam). */
function liquidCover(s: GameState, extraCash = 0): number {
  return s.money + extraCash + s.bank.deposit + s.bank.bonds + portfolioValue(s.stock)
}

/* ── Hisse maliyet tabanı: alış komisyonu dahil ──
 * Motor `stockCostBasis(ticker, qty)` sağlıyorsa (komisyonlu ortalama) o kullanılır; yoksa ortalama alış fiyatına
 * %1 alış komisyonu eklenir. Satırdaki K/Z, GERÇEKLEŞECEK değerdir: satış komisyonu düşülmüş net − maliyet. */
type CostBasisFn = (t: StockTicker, qty: number) => number
function stockBasis(t: StockTicker, qty: number): number {
  const fn = (StockMod as unknown as { stockCostBasis?: CostBasisFn }).stockCostBasis
  if (typeof fn === 'function') return fn(t, qty)
  return (Number.isFinite(t.avgBuyPrice) ? t.avgBuyPrice : 0) * qty * (1 + STOCK_COMMISSION)
}
/** Pozisyonu şimdi satsan eline geçecek net − ödediğin toplam. */
function realisablePl(t: StockTicker): number {
  if (t.shares <= 0) return 0
  const net = t.shares * t.price - Math.ceil(t.shares * t.price * STOCK_COMMISSION)
  return net - stockBasis(t, t.shares)
}
function portfolioRealisable(s: GameState): { value: number; cost: number; pl: number; holdings: number } {
  let value = 0, cost = 0, pl = 0, holdings = 0
  for (const t of Object.values(s.stock.tickers)) {
    if (t.shares <= 0) continue
    holdings++
    value += t.shares * t.price
    cost += stockBasis(t, t.shares)
    pl += realisablePl(t)
  }
  return { value, cost, pl, holdings }
}
interface LoanSafety { reserve: number; cover: number; risk: boolean; pct: number; nw: number; nwNeed: number; nwRisk: boolean; nwPct: number }
function loanSafety(s: GameState, amount: number): LoanSafety {
  const central = s.stock.centralBankRate
  const score = s.bank.creditScore
  const loanAfter = s.bank.loan + amount
  // Faiz borca eklenir: gereken likit, borcun bir saatlik (60 faiz ucu) büyümesini de karşılasın.
  const grown = Math.ceil(loanAfter * Math.pow(1 + perTickLoanRate(central, score), 60))
  const reserve = reserveNeeded(grown, central, score)
  const cover = liquidCover(s, amount)
  // İkinci iflas kuralı (motor sabiti): net servet (firmalar dahil) borcun %35'inin altına inerse iflas.
  const nw = s.empireNetWorth()
  const nwNeed = Math.ceil(loanAfter * BANKRUPTCY_LOAN_NETWORTH_RATIO)
  const nwRisk = loanAfter > 0 && nw < nwNeed
  return { reserve, cover, risk: (reserve > 0 && cover < reserve) || nwRisk, pct: grown > 0 ? Math.round((reserve / grown) * 100) : 0,
    nw, nwNeed, nwRisk, nwPct: Math.round(BANKRUPTCY_LOAN_NETWORTH_RATIO * 100) }
}


/**
 * Emtia (altın/petrol/buğday/kahve) tek özellik bayrağı. Motor "güvenli" demeden görünmez.
 * Saf motor işleviyle (tickCommodityPrices) sıfır-kâr testi: bir tikte ortalama fiyat değişimi
 *    sıfır ya da negatif olmalı (pozitif sürüklenme = beklenen kâr = bedava para; alış/satış farkı yok).
 *    Geçmezse emtia gizli kalır.
 */
/** Paket ikonu (madalyon); görsel yoksa / yüklenemezse emoji yedeği. Dekoratif: alt boş. */
function ico(group: string, id: string, size: number, fallback: string, cls = ''): string {
  return artImg({ group, id, kind: 'icon', size, fallback, cls })
}

let commodityProbe: boolean | null = null
function commoditiesSafe(_s: GameState): boolean {
  if (commodityProbe !== null) return commodityProbe
  const mk = createCommodityMarket()
  let sum = 0
  let n = 0
  for (let i = 0; i < 4000; i++) {
    for (const c of COMMODITIES) mk.prices[c.id] = c.basePrice
    tickCommodityPrices(mk)
    for (const c of COMMODITIES) { sum += (mk.prices[c.id] - c.basePrice) / c.basePrice; n++ }
  }
  commodityProbe = sum / n <= 0.0001
  return commodityProbe
}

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
/** Azaltılmış hareket: oyun içi ayar (html.reduced-motion) veya işletim sistemi tercihi. */
function reducedMotion(): boolean {
  return document.documentElement.classList.contains('reduced-motion')
    || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
}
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
  private ipoSheet: HTMLElement | null = null
  private ipoSheetDismiss: (() => void) | null = null
  private ipoBusy = false
  /** Son tamamlanan turun kısa kutlama durumu (kart içi; reduced-motion'da animasyonsuz). */
  private ipoJustDone: { round: number; pts: number; until: number } | null = null
  private bkMode: Record<BankCard, BankMode> = { save: 'in', bond: 'buy', loan: 'borrow' }
  // Güvenli varsayılanlar: tek dokunuşla büyük tutar hareket etmez (COMFORT-17).
  private bkPct: Record<BankMode, number> = { in: 10, out: 100, buy: 10, sell: 100, borrow: 10, repay: 100 }
  private bkConfirm: { card: BankCard; mode: BankMode; pct: number } | null = null
  private bkConfirmTimer: number | null = null
  /** Aynı düğmenin art arda dokunuşu için tek kayıt (grup → anahtar + zaman); farklı işlem asla yutulmaz. */
  private guardMap = new Map<string, { key: string; at: number }>()
  private ipoBlock: HTMLElement | null = null
  private insTitleEl: HTMLElement | null = null
  private presTitleEl: HTMLElement | null = null
  private secIns: HTMLElement | null = null
  private ipoTop: boolean | null = null
  private popPres: string | null = null
  private popPresTimer: number | null = null
  private ipoCountEl: HTMLElement | null = null
  /** Ödenemediği için iptal olan poliçeler (motorun insurance_lapsed olayı): tür → günlük prim. */
  private lapsed = new Map<string, number>()
  private comGrid?: HTMLElement
  private lastComSig = ''
  private presGrid?: HTMLElement
  private lastPresSig = ''
  private presOpen: Record<'shop' | 'tree', boolean | null> = { shop: null, tree: null }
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
        if (ev.type === 'insurance_lapsed') {
          for (const k of ev.kinds) this.lapsed.set(k, ev.cost)
          this.lastInsSig = ''
        }
        if (ev.type === 'stock_tick' || ev.type === 'macro_event' || ev.type === 'insurance_lapsed') this.refresh(state)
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
    if (this.bkConfirmTimer !== null) { window.clearTimeout(this.bkConfirmTimer); this.bkConfirmTimer = null }
    if (this.popPresTimer !== null) { window.clearTimeout(this.popPresTimer); this.popPresTimer = null }
    document.removeEventListener('pointerdown', this.onPointerDown, true)
    document.removeEventListener('pointerup', this.onPointerUp, true)
    document.removeEventListener('pointercancel', this.onPointerUp, true)
    this.closeTradePanel()
    this.closeIpoSheet()
  }

  /** Kabuk `ref-nav` {sub} ile çağırır: 'stocks' | 'bank' | 'insurance'. Bilinmeyeni yok say. */
  openSub(sub: string): void {
    const id = sub === 'insurance' ? 'ins' : sub
    if (!this.tabs || (id !== 'stocks' && id !== 'bank' && id !== 'ins')) return
    this.tabs.setActive(id)
    this.el.closest<HTMLElement>('.ref-body')?.scrollTo?.(0, 0)
    if (this.state) this.refresh(this.state)
    if (id === 'stocks') requestAnimationFrame(() => this.focusTradable())
  }

  /** "Piyasada işlem yap": ilk alınabilir (ya da elinde olan) hisse satırına kaydırır; yoksa üstte kalır. */
  private focusTradable(): void {
    const s = this.state
    if (!s) return
    const first = Object.values(s.stock.tickers).find((t) => t.shares > 0 || s.money >= Math.ceil(t.price * (1 + STOCK_COMMISSION)))
    const row = first ? this.rows.get(first.id) : undefined
    if (!row) return
    row.scrollIntoView({ block: 'center', behavior: 'smooth' })
    row.classList.add('mk-focus')
    window.setTimeout(() => row.classList.remove('mk-focus'), 1400)
  }

  /** Aynı grupta aynı anahtarın ardışık dokunuşunu (≤ ms) yutar. Farklı anahtar her zaman geçer. */
  private guardSame(group: string, key: string, ms: number): boolean {
    const now = Date.now()
    const g = this.guardMap.get(group)
    const hit = !!g && g.key === key && now - g.at < ms
    this.guardMap.set(group, { key, at: now })
    return hit
  }

  /** Dikkat rozeti (IPO) — motorun attentionItems() öğeleriyle aynı kaynak. */
  private setSubBadge(id: string, n: number): void {
    const btn = this.tabs?.tabsEl.querySelector<HTMLElement>(`[data-tab="${id}"]`)
    if (!btn) return
    let el = btn.querySelector<HTMLElement>('.ref-mk-badge')
    if (n > 0) {
      if (!el) { el = document.createElement('span'); el.className = 'ref-mk-badge'; btn.appendChild(el) }
      el.textContent = String(n)
    } else el?.remove()
  }

  /**
   * Halka arz kartı (ilerleme çubuğu ve sonraki eşik) bu sekmede HER ZAMAN en üsttedir; hemen altında prestij
   * mağazası (puanlar orada harcanır), sonra sigorta. Tur yapılınca kart yer değiştirmez.
   */
  private placeIpo(_s: GameState): void {
    if (!this.secIns || !this.ipoBlock || this.ipoTop === true) return
    this.ipoTop = true
    const parts = [this.ipoBlock, this.presTitleEl, this.presGrid, this.insTitleEl, this.insGrid]
    for (const el of parts) if (el) this.secIns.appendChild(el)
  }

  /** Dikkat öğelerini okuyup IPO kancasını (data-att) ve sekme rozetini günceller. */
  private syncAttention(s: GameState): void {
    const items: AttentionItem[] = s.attentionItems()
    const ipo = items.some((i) => i.kind === 'ipo_ready')
    if (this.ipoBlock) {
      if (ipo) { this.ipoBlock.setAttribute('data-att', 'ipo_ready') } else { this.ipoBlock.removeAttribute('data-att') }
    }
    this.setSubBadge('ins', items.filter((i) => i.kind === 'ipo_ready').length)
  }

  onShow(): void { if (this.state) this.refresh(this.state) }

  // ── Gerçek veri (GameState borsa/banka/IPO sistemleri) ───────────────
  // Alt sekmeler: 📈 Borsa | 🏦 Banka | 🛡️ Sigorta & IPO.
  private buildReal(s: GameState): void {
    this.kpiStrip = new RefKpiStrip(this.buildKpis(s))
    this.el.appendChild(this.kpiStrip.el)
    if (s.bank.loan > 0) this.bkMode.loan = 'repay'   // borçlu oyuncu doğrudan geri ödeme görür

    this.tabs = new RefSubTabs([
      { id: 'stocks', label: i18n.t('ref_market_tab_stocks'),    icon: ico('piyasa-sekmeleri', 'stock', 24, '📈', 'mk-tabico') },
      { id: 'bank',   label: i18n.t('ref_market_tab_bank'),      icon: ico('piyasa-sekmeleri', 'bank', 24, '🏦', 'mk-tabico') },
      { id: 'ins',    label: i18n.t('ref_market_tab_insurance'), icon: ico('piyasa-sekmeleri', 'insurance', 24, '🛡️', 'mk-tabico') },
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

    // Emtia: tek özellik bayrağı (commoditiesSafe) — motor güvenli demeden hiç görünmez.
    this.comGrid = document.createElement('div')
    this.comGrid.className = 'mk-com'
    this.comGrid.hidden = true
    secStocks.appendChild(this.comGrid)

    // ── 🏦 Banka ──
    this.bankGrid = document.createElement('div')
    this.bankGrid.className = 'mk-bank'
    this.bankGrid.innerHTML = this.bankHtml(s)
    secBank.appendChild(this.bankGrid)

    // ── 🛡️ Sigorta & IPO ──
    this.secIns = secIns
    this.insTitleEl = sectionTitle(i18n.t('ref_market_insurance_title'))
    secIns.appendChild(this.insTitleEl)
    this.insGrid = document.createElement('div')
    this.insGrid.className = 'mk-ins'
    this.insGrid.innerHTML = this.insHtml(s)
    secIns.appendChild(this.insGrid)

    this.ipoBlock = document.createElement('div')
    this.ipoBlock.className = 'mk-ipo-block'
    const ipoTitle = sectionTitle(i18n.t('ref_market_ipo_title'), fmt('ipo2_rounds_done_fmt', { n: String(s.ipoCount) }))
    this.ipoCountEl = ipoTitle.querySelector<HTMLElement>('.ref-sec-action')
    ipoTitle.firstElementChild?.insertAdjacentHTML('afterbegin', ico('piyasa-sekmeleri', 'ipo', 28, '', 'mk-inl'))
    this.ipoBlock.appendChild(ipoTitle)
    this.ipoCard = document.createElement('div')
    this.ipoCard.className = 'mk-ipo'
    this.ipoCard.innerHTML = this.ipoHtml(s)
    this.ipoBlock.appendChild(this.ipoCard)
    secIns.appendChild(this.ipoBlock)

    this.presTitleEl = sectionTitle(i18n.t('ref_mkx_pp_title'))
    secIns.appendChild(this.presTitleEl)
    this.presGrid = document.createElement('div')
    this.presGrid.className = 'mk-pres'
    this.presGrid.innerHTML = this.presHtml(s)
    secIns.appendChild(this.presGrid)
    this.lastPresSig = this.presSig(s)
    this.placeIpo(s)
    this.syncAttention(s)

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
      { icon: '💼', label: i18n.t('ref_market_kpi_portfolio'), value: m(portfolio), sub: i18n.t('ref_market_kpi_shares_sub'), subDir: portfolio > 0 ? 'up' : 'muted' },
      { icon: '💎', label: i18n.t('ref_dash_wealth_lbl'), value: m(s.empireNetWorth()), sub: i18n.t('ref_dash_net_worth_sub'), subDir: 'muted' },
      { icon: '🏦', label: i18n.t('ref_market_kpi_loan'),      value: loan > 0 ? m(loan) : i18n.t('ref_market_kpi_no_loan'), sub: i18n.t('ref_market_kpi_credit_sub'), subDir: loan > 0 ? 'down' : 'muted' },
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
    return `${Math.round(s.stock.marketFear)}|${(s.stock.centralBankRate * 100).toFixed(1)}|${macroHeadlineText(s.stock)}|${s.stock.trendDirection}`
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
    this.newsEl.textContent = `📰 ${macroHeadlineText(s.stock)}`
    this.newsEl.title = macroHeadlineText(s.stock)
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
    const sum = portfolioRealisable(s)
    const cheapest = Math.ceil(Math.min(...Object.values(s.stock.tickers).map((t) => t.price)) * (1 + STOCK_COMMISSION))
    return `${Math.round(sum.value)}|${Math.round(sum.cost)}|${Math.round(sum.pl)}|${sum.holdings}|${s.money >= cheapest}`
  }

  private portfolioHtml(s: GameState): string {
    const sum = portfolioRealisable(s)
    if (sum.holdings <= 0) {
      const cheapest = Math.ceil(Math.min(...Object.values(s.stock.tickers).map((t) => t.price)) * (1 + STOCK_COMMISSION))
      if (s.money >= cheapest) return `<div class="mk-pf__empty">${i18n.t('ref_mk_empty_portfolio')}</div>`
      return `<div class="mk-pf__empty">${fmt('ref_mk_empty_poor_fmt', { price: m(cheapest) })}
        <button class="mk-pf__go" type="button" data-nav="career">${i18n.t('ref_mk_go_career')}</button></div>`
    }
    const pct = sum.cost > 0 ? (sum.pl / sum.cost) * 100 : 0
    const dir = plDir(sum.pl)
    return `
      <div class="mk-pf__cell"><span>${i18n.t('ref_market_portfolio_title')} · ${fmt('ref_market_portfolio_assets_fmt', { count: String(sum.holdings) })}</span><b>${m(sum.value)}</b></div>
      <div class="mk-pf__cell end"><span>${i18n.t('hp_mk_pl_net')}</span><b class="ref-pl-${dir}">${signed(sum.pl)} (${sum.pl > 0 ? '+' : ''}${pct.toFixed(1)}%)</b></div>`
  }

  /* ── Borsa: satırlar (bir kez kurulur, yerinde güncellenir) ── */
  private buildRow(t: StockTicker): HTMLElement {
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'mk-row'
    row.dataset.stockTrade = t.id
    row.innerHTML = `
      <span class="mk-row__ico" aria-hidden="true">${ico('borsa', t.id, 40, t.emoji)}</span>
      <span class="mk-row__id"><b class="mk-row__name">${stockTickerName(t.id)}<em class="mk-row__tag"></em></b><span class="mk-row__sub"></span></span>
      <span class="mk-row__spark"></span>
      <span class="mk-row__num"><b class="mk-row__price"></b><span class="mk-chg"></span></span>`
    return row
  }

  private updateRow(row: HTMLElement, t: StockTicker, s: GameState, flash: boolean): void {
    const chg = tickerChangePct(t)
    const crashing = isBankruptTicker(s.stock, t.id)
    const buyCost = Math.ceil(t.price * (1 + STOCK_COMMISSION))
    const pl = realisablePl(t)
    const basis = stockBasis(t, t.shares)
    const plPct = t.shares > 0 && basis > 0 ? (pl / basis) * 100 : 0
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
      JSON.stringify(this.bkMode), JSON.stringify(this.bkPct), JSON.stringify(this.bkConfirm),
      Math.round(s.stock.centralBankRate * 1000), Math.round(portfolioValue(s.stock)),
    ].join('|')
  }

  /** Bir bankacılık kartı için tek kaynak: tutar, önizleme satırları, pasif neden. */
  private bankPlan(s: GameState, mode: BankMode) {
    const central = s.stock.centralBankRate
    const dm = researchDepositInterestMult(s.research)   // motorun faiz tikinin uyguladığı çarpan (mevduat + tahvil)
    const pct = this.bkPct[mode]
    const loan = s.bank.loan
    const maxAvail = Math.floor(s.maxAvailableLoan())
    const cash = Math.floor(s.money)
    const rows: { label: string; value: string; strong?: boolean }[] = []
    let amount = 0
    let why = ''
    let label = ''
    let safety: LoanSafety | null = null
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
          { label: i18n.t('ref_mk_pv_earn'), value: fmt('ref_mk_pv_per_min_fmt', { amount: m(perMin(after, perTickDepositRate(central) * dm)) }) },
          { label: i18n.t('ref_trade_after_cash'), value: m(cash - amount) })
        label = i18n.t('ref_market_deposit_button'); break
      }
      case 'out': {
        amount = Math.floor(dep * pct / 100)
        if (dep <= 0 || amount <= 0) why = i18n.t('ref_mk_why_no_balance')
        const after = dep - amount
        rows.push({ label: i18n.t('ref_mk_pv_amount'), value: m(amount), strong: true },
          { label: i18n.t('ref_mk_pv_balance_after'), value: m(after) },
          { label: i18n.t('ref_mk_pv_earn'), value: fmt('ref_mk_pv_per_min_fmt', { amount: m(perMin(after, perTickDepositRate(central) * dm)) }) },
          { label: i18n.t('ref_trade_after_cash'), value: m(cash + amount) })
        label = i18n.t('ref_market_withdraw_button'); break
      }
      case 'buy': {
        amount = Math.floor(cash * pct / 100)
        if (cash <= 0 || amount <= 0) why = i18n.t('ref_mk_why_no_cash')
        const after = bnd + amount
        rows.push({ label: i18n.t('ref_mk_pv_amount'), value: m(amount), strong: true },
          { label: i18n.t('ref_mk_pv_balance_after'), value: m(after) },
          { label: i18n.t('ref_mk_pv_earn'), value: fmt('ref_mk_pv_per_min_fmt', { amount: m(perMin(after, perTickBondRate(central) * dm)) }) },
          { label: i18n.t('ref_trade_after_cash'), value: m(cash - amount) })
        label = i18n.t('ref_trade_buy'); break
      }
      case 'sell': {
        amount = Math.floor(bnd * pct / 100)
        if (bnd <= 0 || amount <= 0) why = i18n.t('ref_mk_why_no_balance')
        const after = bnd - amount
        rows.push({ label: i18n.t('ref_mk_pv_amount'), value: m(amount), strong: true },
          { label: i18n.t('ref_mk_pv_balance_after'), value: m(after) },
          { label: i18n.t('ref_mk_pv_earn'), value: fmt('ref_mk_pv_per_min_fmt', { amount: m(perMin(after, perTickBondRate(central) * dm)) }) },
          { label: i18n.t('ref_trade_after_cash'), value: m(cash + amount) })
        label = i18n.t('ref_trade_sell'); break
      }
      case 'borrow': {
        // Eski mantık korunur: varsayılan = kullanılabilir limitin yarısı; gösterilen tutar == çekilen tutar.
        // Yüzde seçimi alt sınırın altında kalırsa tutar alt sınıra çekilir (limit yetiyorsa): düğme yanlış nedenle pasif kalmaz.
        amount = Math.floor(maxAvail * pct / 100)
        if (amount < MIN_LOAN && maxAvail >= MIN_LOAN) amount = MIN_LOAN
        if (reputationLoanBlocked(s.reputation) && maxAvail <= 0) why = i18n.t('ref_mk_why_rep')
        else if (amount < MIN_LOAN) why = fmt('ref_mk_why_limit_fmt', { max: m(maxAvail), min: m(MIN_LOAN) })
        const after = loan + amount
        safety = loanSafety(s, Math.max(0, amount))
        const pt = perTickLoanRate(central, s.bank.creditScore)
        const reserveTxt = safety.reserve <= 0 ? m(0) : fmt('ref_mkx_reserve_keep_fmt', { amount: m(safety.reserve) })
        rows.push({ label: i18n.t('ref_mk_pv_amount'), value: m(amount), strong: true },
          { label: i18n.t('ref_mkx_pv_repay_total'), value: m(after) },
          { label: i18n.t('ref_mk_pv_cost'), value: fmt('ref_mk_pv_per_min_fmt', { amount: m(perMin(after, pt)) }) },
          { label: i18n.t('ref_mkx_pv_debt_10m'), value: m(Math.floor(after * Math.pow(1 + pt, 10))) },
          { label: i18n.t('ref_mkx_pv_reserve'), value: reserveTxt },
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
    return { amount, rows, why, label, safety }
  }

  /** Büyük/geri alınması zahmetli işlem: ikinci dokunuşla onay (COMFORT-17). */
  private needsConfirm(s: GameState, mode: BankMode, plan: { amount: number; safety: LoanSafety | null }): boolean {
    if (mode === 'borrow') {
      const avail = Math.floor(s.maxAvailableLoan())
      return plan.amount >= avail * 0.25 || !!plan.safety?.risk
    }
    if (mode === 'in' || mode === 'buy') return this.bkPct[mode] >= 50
    return false
  }

  private bankCardHtml(s: GameState, card: BankCard): string {
    const central = s.stock.centralBankRate
    const dm = researchDepositInterestMult(s.research)
    const mode = this.bkMode[card]
    const [m1, m2] = BANK_MODES[card]
    const plan = this.bankPlan(s, mode)
    const confirming = !!this.bkConfirm && this.bkConfirm.card === card && this.bkConfirm.mode === mode && this.bkConfirm.pct === this.bkPct[mode]
    const needConfirm = !confirming && plan.why === '' && this.needsConfirm(s, mode, plan)
    const icon = card === 'save' ? ico('banka-islemleri', 'deposit', 32, '💰', 'mk-inl') : card === 'bond' ? ico('banka-islemleri', 'bond_buy', 32, '📜', 'mk-inl') : ico('banka-islemleri', 'loan_take', 32, '🏦', 'mk-inl')
    const title = card === 'save' ? i18n.t('ref_mk_save_title') : card === 'bond' ? i18n.t('ref_market_bonds_label') : i18n.t('ref_market_kpi_loan')
    const modeLbl = (id: BankMode) => id === 'in' ? i18n.t('ref_market_deposit_button') : id === 'out' ? i18n.t('ref_market_withdraw_button')
      : id === 'buy' ? i18n.t('ref_trade_buy') : id === 'sell' ? i18n.t('ref_trade_sell')
      : id === 'borrow' ? i18n.t('ref_market_take_loan_button') : i18n.t('ref_market_repay_loan_button')
    let bal = 0
    let rateLine = ''
    let extra = ''
    if (card === 'save') {
      bal = Math.floor(s.bank.deposit)
      rateLine = fmt('v4_mkt_rate_earn_fmt', { rate: (depositRate(central) * 100).toFixed(1), amount: m(Math.floor(bal * perTickDepositRate(central) * dm)) })
    } else if (card === 'bond') {
      bal = Math.floor(s.bank.bonds)
      rateLine = fmt('v4_mkt_rate_earn_fmt', { rate: (bondRate(central) * 100).toFixed(1), amount: m(Math.floor(bal * perTickBondRate(central) * dm)) })
    } else {
      bal = Math.floor(s.bank.loan)
      rateLine = fmt('v4_mkt_rate_cost_fmt', { rate: (loanRate(central, s.bank.creditScore) * 100).toFixed(1), amount: m(Math.floor(bal * perTickLoanRate(central, s.bank.creditScore))) })
      const avail = Math.floor(s.maxAvailableLoan())
      // BANK-02: borç yoksa limit = çekilebilir tutar; aynı sayıyı iki kez yazma.
      extra = `<div class="mk-card__limit">${bal > 0
        ? fmt('ref_mk_loan_limit_fmt', { max: m(avail), cap: m(avail + bal), debt: m(bal) })
        : fmt('v4_fp_loan_max_fmt', { max: m(avail) })}</div>`
    }
    const chips = [10, 25, 50, 100].map((p) =>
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
        ${plan.safety && plan.why === '' ? (plan.safety.risk
          ? `<div class="mk-warn danger" role="alert">${plan.safety.nwRisk ? fmt('ref_mkx_risk_nw_fmt', { nw: m(plan.safety.nw), need: m(plan.safety.nwNeed), pct: String(plan.safety.nwPct) }) : fmt('ref_mkx_risk_fmt', { cover: m(plan.safety.cover), need: m(plan.safety.reserve) })}</div>`
          : `<div class="mk-warn">${fmt('v4_fp_loan_rule_short_fmt', { pct: String(plan.safety.pct) })} ${fmt('v4_fp_loan_nw_short_fmt', { pct: String(plan.safety.nwPct) })}</div>`) : ''}
        ${confirming ? `<div class="mk-warn confirm" role="note">${i18n.t('ref_mkx_confirm_hint')}</div>` : ''}
        <div class="mk-act-row${confirming ? ' two' : ''}">
          ${confirming ? `<button class="mk-cancel" type="button" data-bk-cancel>${i18n.t('ref_mk_ipo_cancel')}</button>` : ''}
          <button class="mk-act ${mode}${confirming ? ' confirming' : ''}" type="button" data-bank="${BANK_DATA_KEY[mode]}" data-card="${card}" data-amount="${plan.amount}" data-confirm="${needConfirm ? '1' : '0'}" ${disabled ? 'disabled' : ''}>${confirming ? fmt('ref_mkx_confirm_btn_fmt', { label: plan.label, amount: m(plan.amount) }) : `${plan.label} · ${m(plan.amount)}`}</button>
        </div>
        ${disabled ? `<div class="mk-why" role="note">${plan.why}</div>` : ''}
      </section>`
  }

  private bankHtml(s: GameState): string {
    const loan = Math.floor(s.bank.loan)
    const central = s.stock.centralBankRate
    let banner = ''
    if (loan > 0) {
      const cost = Math.floor(loan * perTickLoanRate(central, s.bank.creditScore))
      const liqRisk = wouldBankrupt(s.bank.loan, s.bank.deposit, s.bank.bonds, s.money + portfolioValue(s.stock), central, s.bank.creditScore)
      const need = reserveNeeded(s.bank.loan, central, s.bank.creditScore)
      const have = liquidCover(s)
      const nw = s.empireNetWorth()
      const nwNeed = Math.ceil(s.bank.loan * BANKRUPTCY_LOAN_NETWORTH_RATIO)
      const nwRisk = nw < nwNeed
      const risk = liqRisk || nwRisk
      banner = `<div class="mk-debt${risk ? ' risk' : ''}">
        <b>${fmt('ref_mk_debt_banner_fmt', { debt: m(loan), cost: m(cost) })}</b>
        ${liqRisk ? `<span>${fmt('ref_mkx_risk_fmt', { cover: m(have), need: m(need) })}</span>` : ''}
        ${nwRisk ? `<span>${fmt('ref_mkx_risk_nw_fmt', { nw: m(nw), need: m(nwNeed), pct: String(Math.round(BANKRUPTCY_LOAN_NETWORTH_RATIO * 100)) })}</span>` : ''}</div>`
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
    return `${s.insurance.business}|${s.insurance.illegal}|${s.insurance.dynasty}|${this.insCostFor(s, 'business')}|${this.insCostFor(s, 'illegal')}|${this.insCostFor(s, 'dynasty')}|${Math.floor(s.money)}|${Math.round(s.incomePerDay())}|${s.heirlessDeathPenalty()}|${[...this.lapsed.keys()].join(',')}`
  }

  private insHtml(s: GameState): string {
    const totalBiz = Object.values(s.producers).reduce((a, b) => a + (b ?? 0), 0)
    const illegalOwned = PRODUCERS.some((p) => p.illegal && (s.producers[p.id] ?? 0) > 0)
    // Motorun kendi hesabı: sigortalı / sigortasız mirasçısız ölüm cezası (anlık geri alınır, olay yok).
    const flag = s.insurance.dynasty
    let insured = 0
    let uninsured = 0
    try {
      s.insurance.dynasty = true; insured = s.heirlessDeathPenalty()
      s.insurance.dynasty = false; uninsured = s.heirlessDeathPenalty()
    } finally {
      s.insurance.dynasty = flag
    }
    const dyn = { insured, uninsured }
    const defs: { kind: keyof InsuranceState; ico: string; name: string; prot: string }[] = [
      { kind: 'business', ico: '🏢', name: i18n.t('ref_market_insurance_business'), prot: i18n.t('ref_mk_ins_protects_business') },
      { kind: 'illegal',  ico: '🕶️', name: i18n.t('ref_market_insurance_illegal'),  prot: i18n.t('ref_mk_ins_protects_illegal') },
      { kind: 'dynasty',  ico: '👨‍👩‍👧', name: i18n.t('ref_market_insurance_dynasty'),  prot: fmt('ref_mk_ins_protects_dynasty', { insured: m(dyn.insured), uninsured: m(dyn.uninsured) }) },
    ]
    const income = s.incomePerDay()
    const totalActive = insuranceDailyCost(s.insurance, totalBiz, s.ipoCount, income)
    const unpaid = totalActive > 0 && s.money < totalActive
    return defs.map((d) => {
      const on = s.insurance[d.kind]
      const cost = this.insCostFor(s, d.kind)
      const share = income > 0 ? cost / income : Infinity
      const pct = Number.isFinite(share) ? (share > 9.99 ? '>999' : share < 0.01 ? '<1' : String(Math.round(share * 100))) : '—'
      let verdict: string
      let tone: 'good' | 'warn' | 'muted'
      if (d.kind === 'dynasty' && dyn.uninsured <= 0) { verdict = i18n.t('ref_mk_ins_v_none'); tone = 'muted' }
      else if (d.kind === 'business' && totalBiz === 0) { verdict = i18n.t('ref_mk_ins_v_no_firms'); tone = 'muted' }
      else if (d.kind === 'illegal' && !illegalOwned) { verdict = i18n.t('ref_mk_ins_v_no_illegal'); tone = 'muted' }
      else if (share > 0.10) { verdict = i18n.t('ref_mkx_ins_v_notyet'); tone = 'warn' }
      else if (share > 0.05) { verdict = i18n.t('ref_mkx_ins_v_pricey'); tone = 'warn' }
      else { verdict = i18n.t('ref_mk_ins_v_worth'); tone = 'good' }
      const broke = !on && cost > s.money
      // Tavsiye "gereksiz / değmez" iken birincil (dolgun yeşil) eylem sunulmaz: düğme sönük ve etiketi dürüst.
      const advisedAgainst = !on && tone !== 'good'
      const wasLapsed = !on && this.lapsed.has(d.kind)
      const stateTxt = on ? (unpaid ? i18n.t('ref_mkx_ins_unpaid') : i18n.t('ref_market_ins_active_label'))
        : wasLapsed ? i18n.t('ref_mkx_ins_lapsed_state') : i18n.t('ref_market_ins_inactive_label')
      return `
        <div class="mk-ins__card${on ? ' on' : ''}${on && unpaid ? ' unpaid' : ''}">
          <div class="mk-ins__head">
            <span class="mk-ins__name">${d.ico} ${d.name}</span>
            <span class="mk-ins__state${on && !unpaid ? ' on' : ''}${(on && unpaid) || wasLapsed ? ' bad' : ''}">${stateTxt}</span>
          </div>
          <div class="mk-ins__prot">${d.prot}</div>
          <div class="mk-ins__cost">${fmt('ref_mkx_ins_cost_fmt', { cost: m(cost), pct })}</div>
          <div class="mk-ins__verdict ${tone}">${verdict}</div>
          ${wasLapsed ? `<div class="mk-why" role="note">${fmt('ref_mkx_ins_lapsed_fmt', { cost: m(this.lapsed.get(d.kind) ?? cost) })}</div>` : ''}
          ${broke ? `<div class="mk-why" role="note">${fmt('ref_mkx_ins_cant_afford_fmt', { cost: m(cost) })}</div>` : ''}
          <button class="mk-ins__btn${on ? ' off' : ''}${advisedAgainst ? ' weak' : ''}" type="button" data-ins-toggle="${d.kind}" ${broke ? 'disabled' : ''}>${on ? i18n.t('ref_market_ins_toggle_off') : advisedAgainst ? i18n.t('hp_ins_open_anyway') : i18n.t('ref_market_ins_toggle_on')}</button>
        </div>`
    }).join('')
  }

  /* ── IPO (hiçbir şeyi sıfırlamayan kilometre taşı) ── */
  private ipoSig(s: GameState): string {
    const ipo = s.ipoProgress()
    const done = this.ipoJustDone && this.ipoJustDone.until > Date.now() ? this.ipoJustDone.round : 0
    return `${s.prestigePoints}|${s.ipoCount}|${Math.round(ipo.pct * 10)}|${ipo.ready}|${s.ipoHistory.length}|${done}|${i18n.getLang()}`
  }

  private unlockListHtml(unlocks: IpoUnlock[]): string {
    if (unlocks.length === 0) return `<div class="mk-ipo__none">${i18n.t('ipo2_unlocks_none')}</div>`
    return `<ul class="mk-ipo__unlocks">${unlocks.map((u) => `<li><span aria-hidden="true">${u.emoji}</span><b>${u.name}</b><small>${i18n.t(`ipo2_kind_${u.kind}` as never)}</small></li>`).join('')}</ul>`
  }

  /** Ödül özeti: puan, çarpan, açılanlar. Hazır değilken de görünür (oyuncu ne için biriktirdiğini bilir). */
  private ipoRewardHtml(a: ReturnType<GameState['ipoAdvice']>): string {
    return `<div class="mk-ipo__reward">
      <div class="mk-ipo__rew-title">${i18n.t('ipo2_reward_title')}</div>
      <div class="mk-ipo__rew-pts">${fmt('ipo2_reward_pts_fmt', { pts: String(a.pointsToEarn) })}</div>
      <div class="mk-ipo__rew-line">${fmt('ipo2_reward_mult_fmt', { from: a.multiplierNow.toFixed(2), to: a.multiplierAfter.toFixed(2), pct: String(a.gainPct) })}</div>
      <div class="mk-ipo__rew-title">${i18n.t('ipo2_unlocks_title')}</div>
      ${this.unlockListHtml(a.unlocks)}
    </div>`
  }

  private ipoHistoryHtml(s: GameState): string {
    const rows = [...s.ipoHistory].reverse().slice(0, 8)
    if (rows.length === 0) return `<div class="mk-ipo__none">${i18n.t('ipo2_history_empty')}</div>`
    return `<ul class="mk-ipo__hist">${rows.map((r) => `<li><b>${fmt('ipo2_history_row_fmt', { n: String(r.round), pts: String(r.points) })}</b><span>${m(r.value)}</span></li>`).join('')}</ul>`
  }

  private ipoHtml(s: GameState): string {
    const a = s.ipoAdvice()
    const pct = Math.round(a.pct)
    const done = this.ipoJustDone && this.ipoJustDone.until > Date.now() ? this.ipoJustDone : null
    const celebrate = done
      ? `<div class="mk-ipo__done${reducedMotion() ? '' : ' is-pop'}" role="status">🎉 ${fmt('ipo2_celebrate_fmt', { n: String(done.round), pts: String(done.pts) })}</div>`
      : ''
    const status = a.ready
      ? `<span class="mk-ipo__badge ready">✓ ${i18n.t('ipo2_status_ready')}</span>`
      : `<span class="mk-ipo__badge">${pct}%</span>`
    const need = a.ready
      ? `<div class="mk-ipo__need ready">${i18n.t('ipo2_ready_line')}</div>`
      : `<div class="mk-ipo__need">${fmt('ipo2_left_fmt', { amount: m(a.remaining) })}</div>`
    const btn = a.ready
      ? `<button class="ref-ipo-confirm-btn" type="button" data-ipo-action="open">${fmt('ipo2_btn_start_fmt', { n: String(a.round) })}</button>`
      : `<button class="ref-ipo-confirm-btn" type="button" data-ipo-action="open" disabled>${i18n.t('ipo2_btn_locked')}</button>`
    return `
      ${celebrate}
      <div class="mk-ipo__head"><h3 class="mk-ipo__title">${fmt('ipo2_card_title_fmt', { n: String(a.round) })}</h3>${status}</div>
      <div class="ref-perf-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><div class="ref-perf-fill ${a.ready ? 'high' : 'medium'}" style="width:${pct}%"></div></div>
      <div class="ref-ipo-card__meta">${fmt('ref_market_ipo_total_earnings_fmt', { current: fmtMoney(Math.round(a.value)), target: fmtMoney(Math.round(a.threshold)) })}</div>
      ${need}
      ${this.ipoRewardHtml(a)}
      <div class="mk-ipo__keep">🛡️ ${i18n.t('ipo2_never_reset')}</div>
      ${btn}
      <div class="mk-ipo__rew-title mk-ipo__hist-title">${i18n.t('ipo2_history_title')}</div>
      ${this.ipoHistoryHtml(s)}`
  }

  /** Onay paneli: "Hiçbir şey sıfırlanmaz" + tam ödül; tek onayla tur yapılır. */
  private openIpoSheet(s: GameState): void {
    this.closeIpoSheet()
    const a = s.ipoAdvice()
    if (!a.ready) return
    const pv = s.ipoPreview()
    const overlay = document.createElement('div')
    overlay.className = 'ref-trade-overlay'
    const sheet = document.createElement('div')
    sheet.className = 'ref-trade-sheet mk-ipo-sheet'
    sheet.setAttribute('role', 'dialog')
    sheet.setAttribute('aria-modal', 'true')
    sheet.innerHTML = `
      <div class="ref-trade-handle"></div>
      <h3 class="mk-ipo-sheet__title">${fmt('ipo2_sheet_title_fmt', { n: String(a.round) })}</h3>
      <div class="mk-ipo-sheet__keep"><b>${i18n.t('ipo2_sheet_keep_title')}</b><span>${i18n.t('ipo2_sheet_keep_body')}</span></div>
      <div class="mk-ipo__reward">
        <div class="mk-ipo__rew-title">${i18n.t('ipo2_reward_title')}</div>
        <div class="mk-ipo__rew-pts">${fmt('ipo2_reward_pts_fmt', { pts: String(pv.pointsToEarn) })}</div>
        <div class="mk-ipo__rew-line">${fmt('ipo2_reward_mult_fmt', { from: a.multiplierNow.toFixed(2), to: a.multiplierAfter.toFixed(2), pct: String(a.gainPct) })}</div>
        ${pv.firstIpoBonus > 0 ? `<div class="mk-ipo__rew-line">${fmt('ipo2_reward_ach_fmt', { amount: m(pv.firstIpoBonus) })}</div>` : ''}
        <div class="mk-ipo__rew-title">${i18n.t('ipo2_unlocks_title')}</div>
        ${this.unlockListHtml(pv.unlocks)}
      </div>
      <div class="mk-ipo__btns">
        <button class="mk-ipo__cancel" type="button" data-ipo-sheet="cancel">${i18n.t('ref_mk_ipo_cancel')}</button>
        <button class="ref-ipo-confirm-btn" type="button" data-ipo-sheet="confirm">${i18n.t('ipo2_sheet_confirm')}</button>
      </div>`
    overlay.appendChild(sheet)
    overlay.addEventListener('click', (ev) => {
      const t = ev.target as HTMLElement
      if (t === overlay || t.closest('[data-ipo-sheet="cancel"]')) { this.closeIpoSheet(); return }
      const ok = t.closest<HTMLButtonElement>('[data-ipo-sheet="confirm"]')
      if (ok && !ok.disabled) {
        if (this.ipoBusy) return
        this.ipoBusy = true
        ok.disabled = true
        const round = s.ipoCount + 1
        const pts = s.doPrestige()
        this.closeIpoSheet()
        if (pts > 0) {
          this.ipoJustDone = { round, pts, until: Date.now() + 6000 }
          refToast(fmt('ipo2_toast_done_fmt', { n: String(round), pts: String(pts) }), 'ok')
        } else refToast(i18n.t('ref_market_toast_ipo_failed'), 'err')
        window.setTimeout(() => { this.ipoBusy = false }, 500)
        this.lastPresSig = ''
        this.refresh(s)
        if (this.ipoCard) { this.lastIpoSig = this.ipoSig(s); this.ipoCard.innerHTML = this.ipoHtml(s) }
        if (this.presGrid) { this.lastPresSig = this.presSig(s); this.presGrid.innerHTML = this.presHtml(s) }
      }
    })
    document.body.appendChild(overlay)
    this.ipoSheet = overlay
    this.ipoSheetDismiss = registerSheetDismiss(() => this.closeIpoSheet())
    sheet.querySelector<HTMLButtonElement>('[data-ipo-sheet="cancel"]')?.focus()
  }

  private closeIpoSheet(): void {
    this.ipoSheet?.remove()
    this.ipoSheet = null
    this.ipoSheetDismiss?.(); this.ipoSheetDismiss = null
  }

  /* ── Prestij mağazası + ağaç (motor: buyPrestigeShopItem / buyPrestigeTreeNode) ── */
  private presNote = ''
  private presName(_kind: 'shop' | 'tree', id: string): string { return i18n.t(`ref_pres_${id}_name` as never) }
  private presSig(s: GameState): string {
    return `${s.prestigePoints}|${s.prestigeShopPurchased.join(',')}|${Object.keys(s.prestigeTree).filter((k) => s.prestigeTree[k]).join(',')}|${JSON.stringify(this.presOpen)}|${this.presNote}|${s.ipoCount}`
  }

  private presRow(s: GameState, kind: 'shop' | 'tree', id: string, emoji: string, cost: number, requires?: string): { html: string; rank: number } {
    const owned = kind === 'shop' ? s.prestigeShopPurchased.includes(id) : hasNode(s.prestigeTree, id)
    const reqMissing = !!requires && !hasNode(s.prestigeTree, requires)
    const pts = s.prestigePoints
    // Ağaçta tek doğru kaynak motorun canBuyPrestigeTreeNode'u (puan + önkoşul); mağazada puan yeterliliği.
    const canBuy = !owned && (kind === 'tree' ? s.canBuyPrestigeTreeNode(id) : pts >= cost)
    const state = owned ? 'owned' : canBuy ? 'buy' : 'locked'
    const tagKey = state === 'owned' ? 'v4_mkt_pres_state_owned' : state === 'buy' ? 'v4_mkt_pres_state_buy' : 'v4_mkt_pres_state_locked'
    let action: string
    if (owned) action = `<span class="mk-pres__owned">${i18n.t('ref_mkx_pp_owned')}</span>`
    else if (canBuy) action = `<button class="mk-pres__buy" type="button" data-pres-buy="${id}" data-pres-kind="${kind}">${i18n.t('ref_mkx_pp_buy')} · ${fmt('ref_mkx_pp_cost_fmt', { n: String(cost) })}</button>`
    else if (reqMissing) action = `<span class="mk-pres__why">🔒 ${fmt('ref_mkx_pp_need_req_fmt', { name: this.presName('tree', requires!) })}</span>`
    else action = `<span class="mk-pres__why">🔒 ${fmt('ref_mkx_pp_need_pts_fmt', { n: String(Math.max(1, cost - pts)) })}</span>`
    const pop = this.popPres === id ? ' is-pop' : ''
    const html = `<div class="mk-pres__row ${state}${pop}" data-pres-row="${id}">
      <div class="mk-pres__head"><span class="mk-pres__name">${kind === 'shop' ? ico('prestij-magaza', id, 32, emoji, 'mk-inl') : `${emoji} `}${this.presName(kind, id)}</span><span class="mk-pres__tag ${state}">${i18n.t(tagKey as never)}</span></div>
      <div class="mk-pres__desc">${i18n.t(`ref_pres_${id}_desc` as never)}</div>
      <div class="mk-pres__foot"><b class="mk-pres__cost">${fmt('ref_mkx_pp_cost_fmt', { n: String(cost) })}</b><div class="mk-pres__act">${action}</div></div></div>`
    return { html, rank: state === 'buy' ? 0 : state === 'locked' ? 1 : 2 }
  }

  private presHtml(s: GameState): string {
    const pts = s.prestigePoints
    const anyOwned = s.prestigeShopPurchased.length > 0 || Object.values(s.prestigeTree).some(Boolean)
    const open = (k: 'shop' | 'tree') => this.presOpen[k] ?? (pts > 0 || anyOwned)
    const sorted = (rows: { html: string; rank: number }[]) => [...rows].sort((x, y) => x.rank - y.rank).map((r) => r.html).join('')
    const shopRows = PRESTIGE_SHOP_ITEMS.map((i) => this.presRow(s, 'shop', i.id, i.emoji, i.cost))
    const treeRows = PRESTIGE_TREE_NODES.map((n) => this.presRow(s, 'tree', n.id, '🌳', n.cost, n.requires))
    const shopOwned = PRESTIGE_SHOP_ITEMS.filter((i) => s.prestigeShopPurchased.includes(i.id)).length
    const treeOwned = PRESTIGE_TREE_NODES.filter((n) => hasNode(s.prestigeTree, n.id)).length
    const group = (k: 'shop' | 'tree', title: string, count: string, rows: string) => `
      <div class="mk-pres__group">
        <button class="mk-pres__toggle" type="button" data-pres-toggle="${k}" aria-expanded="${open(k)}"><span>${title} <small>${count}</small></span><span>${open(k) ? '▾' : '▸'}</span></button>
        ${open(k) ? `<div class="mk-pres__list">${rows}</div>` : ''}
      </div>`
    return `
      <div class="mk-pres__bal"><span>⭐ ${fmt('ref_mkx_pp_balance_fmt', { n: String(pts) })}</span><b>${fmt('ref_mkx_pp_mult_fmt', { m: s.prestigeIncomeMultiplier().toFixed(2) })}</b></div>
      <div class="mk-why" role="note">${pts <= 0 && s.ipoCount === 0 ? i18n.t('ref_mkx_pp_none') : i18n.t('ipo2_pp_explain')}</div>
      ${this.presNote ? `<div class="mk-pres__note" role="status">${this.presNote}</div>` : ''}
      ${group('shop', i18n.t('ref_mkx_pp_shop'), fmt('v4_mkt_pres_count_fmt', { n: shopOwned, m: PRESTIGE_SHOP_ITEMS.length }), sorted(shopRows))}
      ${group('tree', i18n.t('ref_mkx_pp_tree'), fmt('v4_mkt_pres_count_fmt', { n: treeOwned, m: PRESTIGE_TREE_NODES.length }), sorted(treeRows))}`
  }

  /* ── Canlı tazeleme: yerinde güncelleme; yalnız imzası değişen blok yeniden kurulur ── */
  refresh(state: GameState): void {
    this.state = state
    if (!this.kpiStrip) return  // mock modda canlı veri yok
    this.kpiStrip.update(this.buildKpis(state))
    this.renderCountdown(state)

    // Parmak basılıyken DOM'u yeniden kurma (dokunuş yutulmasın) — bırakılınca tazelenir.
    if (this.pressing) return
    this.placeIpo(state)
    this.syncAttention(state)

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
    this.renderCommodities(state)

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
      const pSig2 = this.presSig(state)
      if (pSig2 !== this.lastPresSig && this.presGrid) { this.lastPresSig = pSig2; this.presGrid.innerHTML = this.presHtml(state) }
    }
    if (this.ipoCountEl) { const t = fmt('ipo2_rounds_done_fmt', { n: String(state.ipoCount) }); if (this.ipoCountEl.textContent !== t) this.ipoCountEl.textContent = t }
  }

  private clearBankConfirm(): void {
    this.bkConfirm = null
    if (this.bkConfirmTimer !== null) { window.clearTimeout(this.bkConfirmTimer); this.bkConfirmTimer = null }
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

    // ── Emtia (yalnız bayrak açıkken görünür) ──
    const comBtn = el.closest<HTMLButtonElement>('[data-com-buy],[data-com-sell]')
    if (comBtn && !comBtn.disabled) {
      const buy = comBtn.dataset.comBuy
      const id = (buy ?? comBtn.dataset.comSell) as CommodityId
      if (this.guardSame('com', `${buy ? 'b' : 's'}${id}`, 500)) return
      const held = s.commodities.holdings[id] ?? 0
      const ok = buy ? s.buyCommodity(id, 1) : s.sellCommodity(id, held)
      refToast(ok ? i18n.t('ref_mkx_com_done') : i18n.t('ref_market_toast_action_failed'), ok ? 'ok' : 'err')
      this.lastComSig = ''
      this.refresh(s)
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
      if (this.guardSame('ins', kind, 500)) return   // aynı poliçenin çift dokunuşu: açılıp hemen kapanmasın
      s.toggleInsurance(kind)
      if (s.insurance[kind]) this.lapsed.delete(kind)
      refToast(s.insurance[kind] ? i18n.t('ref_market_insurance_activated') : i18n.t('ref_market_insurance_deactivated'), 'ok')
      if (this.insGrid) { this.lastInsSig = this.insSig(s); this.insGrid.innerHTML = this.insHtml(s) }
      return
    }

    // ── Prestij mağazası / ağaç ──
    const presToggle = el.closest<HTMLElement>('[data-pres-toggle]')
    if (presToggle) {
      const k = presToggle.dataset.presToggle as 'shop' | 'tree'
      const cur = this.presOpen[k] ?? (s.prestigePoints > 0 || s.prestigeShopPurchased.length > 0 || Object.values(s.prestigeTree).some(Boolean))
      this.presOpen[k] = !cur
      if (this.presGrid) { this.lastPresSig = this.presSig(s); this.presGrid.innerHTML = this.presHtml(s) }
      return
    }
    const presBuy = el.closest<HTMLButtonElement>('[data-pres-buy]')
    if (presBuy && !presBuy.disabled) {
      const id = presBuy.dataset.presBuy!
      if (this.guardSame('pres', id, 600)) return
      const before = s.incomePerDay()
      const ok = presBuy.dataset.presKind === 'shop' ? s.buyPrestigeShopItem(id) : s.buyPrestigeTreeNode(id)
      if (ok) {
        this.popPres = id
        if (this.popPresTimer !== null) window.clearTimeout(this.popPresTimer)
        this.popPresTimer = window.setTimeout(() => { this.popPres = null; this.popPresTimer = null }, 600)
        const after = s.incomePerDay()
        const delta = Math.abs(after - before) >= 1 ? fmt('ref_mkx_pp_income_fmt', { from: m(before), to: m(after) }) : ''
        this.presNote = `${fmt('ref_mkx_pp_bought_fmt', { name: this.presName('tree', id) })}${delta}`
        refToast(this.presNote, 'ok')
      } else refToast(i18n.t('ref_market_toast_action_failed'), 'err')
      if (this.presGrid) { this.lastPresSig = this.presSig(s); this.presGrid.innerHTML = this.presHtml(s) }
      this.refresh(s)
      return
    }

    // ── IPO: kart → onay paneli (openIpoSheet) ──
    const ipoBtn = el.closest<HTMLButtonElement>('[data-ipo-action]')
    if (ipoBtn && !ipoBtn.disabled) {
      if (this.guardSame('ipo', 'open', 500)) return
      this.openIpoSheet(s)
      return
    }

    // ── Banka: mod / yüzde seçimi ──
    if (el.closest('[data-bk-cancel]')) { this.clearBankConfirm(); this.rerenderBank(s); return }
    const modeBtn = el.closest<HTMLElement>('[data-bk-mode]')
    if (modeBtn) {
      this.clearBankConfirm()
      this.bkMode[modeBtn.dataset.bkCard as BankCard] = modeBtn.dataset.bkMode as BankMode
      this.rerenderBank(s)
      return
    }
    const pctBtn = el.closest<HTMLElement>('[data-bk-pct]')
    if (pctBtn) {
      this.clearBankConfirm()
      const card = pctBtn.dataset.bkCard as BankCard
      this.bkPct[this.bkMode[card]] = Number(pctBtn.dataset.bkPct)
      this.rerenderBank(s)
      return
    }

    // ── Banka: işlem (butonda yazan tutar == işlenen tutar) ──
    const bankBtn = el.closest<HTMLButtonElement>('[data-bank]')
    if (!bankBtn || bankBtn.disabled) return
    const amount = Number(bankBtn.dataset.amount ?? '')
    if (!Number.isFinite(amount) || amount <= 0) return
    // Çift dokunma: yalnız AYNI düğmenin art arda dokunuşu yutulur; farklı işlem asla.
    const card = bankBtn.dataset.card as BankCard
    if (bankBtn.dataset.confirm === '1') {
      // Büyük işlem: ilk dokunuş yalnız onay ister.
      this.bkConfirm = { card, mode: this.bkMode[card], pct: this.bkPct[this.bkMode[card]] }
      if (this.bkConfirmTimer !== null) window.clearTimeout(this.bkConfirmTimer)
      this.bkConfirmTimer = window.setTimeout(() => { this.bkConfirmTimer = null; if (this.bkConfirm && this.state) { this.bkConfirm = null; this.rerenderBank(this.state) } }, 6000)
      this.rerenderBank(s)
      return
    }
    if (this.guardSame('bank', `${bankBtn.dataset.bank}|${card}`, 500)) return
    this.clearBankConfirm()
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
        ok = s.bankTakeLoan(amount); msg = ok ? fmt('ref_market_toast_loan_taken_fmt', { amount: m(amount) }) : i18n.t('ref_market_toast_bank_rejected')
        break
      case 'loan_repay': ok = s.bankRepayLoan(amount); msg = ok ? fmt('ref_market_toast_repaid_fmt', { amount: m(amount) }) : fail; break
      default: return
    }
    refToast(msg, ok ? 'ok' : 'err')
    if (ok && bankBtn.dataset.bank === 'loan_repay' && s.bank.loan <= 0) this.bkMode.loan = 'borrow'
    this.refresh(s)
    this.rerenderBank(s)
  }

  /* ── Emtia (bayrak kapalıyken DOM'da boş ve gizli) ── */
  private renderCommodities(s: GameState): void {
    const el = this.comGrid
    if (!el) return
    const on = commoditiesSafe(s)
    if (!on) {
      // Kapalıyken de bölüm görünür: kilit ve açıklama (sessizce kaybolmaz).
      if (this.lastComSig === 'locked') return
      this.lastComSig = 'locked'
      el.hidden = false
      el.innerHTML = sectionTitle(i18n.t('ref_mkx_com_title')).outerHTML
        + `<div class="mk-com__locked" role="note"><span class="mk-com__strip" aria-hidden="true">${COMMODITIES.map((d) => ico('emtia', d.id, 32, d.emoji)).join('')}</span><b>🔒 ${i18n.t('v4_mkt_com_locked_title')}</b><span>${i18n.t('v4_mkt_com_locked_desc')}</span></div>`
      return
    }
    const c = s.commodities
    const sig = COMMODITIES.map((d) => `${c.prices[d.id]}:${c.holdings[d.id]}`).join('|') + `|${Math.floor(s.money)}`
    if (sig === this.lastComSig && !el.hidden) return
    this.lastComSig = sig
    el.hidden = false
    el.innerHTML = sectionTitle(i18n.t('ref_mkx_com_title')).outerHTML + COMMODITIES.map((d) => {
      const price = Math.round(c.prices[d.id] ?? d.basePrice)
      const held = c.holdings[d.id] ?? 0
      const chg = commodityChangePct(c, d.id)
      const canBuy = s.money >= price
      return `<div class="mk-com__row">
        <span class="mk-com__id"><b>${ico('emtia', d.id, 32, d.emoji, 'mk-inl')}${i18n.t(`ref_mkx_com_name_${d.id}` as never)}</b><small>${m(price)} · ${fmt('ref_mkx_com_held_fmt', { n: String(held) })}</small></span>
        <span class="mk-chg ${chg >= 0 ? 'up' : 'down'}">${chg >= 0 ? '▲' : '▼'} ${Math.abs(chg).toFixed(1)}%</span>
        <button class="mk-chip" type="button" data-com-buy="${d.id}" ${canBuy ? '' : 'disabled'}>${i18n.t('ref_trade_buy')} 1</button>
        <button class="mk-chip" type="button" data-com-sell="${d.id}" ${held > 0 ? '' : 'disabled'}>${i18n.t('ref_trade_sell')} ${i18n.t('ref_mk_all')}</button>
      </div>`
    }).join('')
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
    const sigOf = () => { const t = s.stock.tickers[tickerId]!; return `${t.price}|${t.shares}|${Math.floor(s.money)}|${t.history.length}|${isBankruptTicker(s.stock, tickerId)}` }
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
    const pos = realisablePl(t)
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
        ${this.tradeRow(i18n.t('ref_trade_realized'), `<span class="ref-pl-${plDir(pv.net - stockBasis(t, pv.qty))}">${signed(pv.net - stockBasis(t, pv.qty))}</span>`)}
        ${this.tradeRow(i18n.t('ref_trade_after_cash'), m(pv.afterCash), 'strong')}
        ${this.tradeRow(i18n.t('ref_trade_after_shares'), String(pv.afterShares))}`
    }
    const holdLine = t.shares > 0
      ? fmt('ref_mk_tr_hold_fmt', { count: String(t.shares), value: m(t.shares * t.price), pl: `<span class="ref-pl-${plDir(pos)}">${signed(pos)}</span>` })
      : i18n.t('ref_mk_tr_hold_none')

    return `
      <div class="ref-trade-handle"></div>
      <div class="ref-trade-head">
        <div class="ref-trade-title">${ico('borsa', t.id, 32, t.emoji, 'mk-inl')}${stockTickerName(t.id)}</div>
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
      ${isBankruptTicker(s.stock, tickerId) ? `<div class="mk-why danger" role="alert">${i18n.t('ref_mkx_crash_note')}</div>` : ''}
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
