import { RefKpiStrip }  from './RefKpiStrip'
import { RefCard, type FirmData } from './RefCard'
import { fmtMoney, fmtMoneyTrim, refToast } from './refShared'
import { i18n, fmt, requiredDomainText } from '../../i18n'
import type { RefPage } from './RefApp'
import type { GameState } from '../../game/GameState'
import { PRODUCERS, isProducerUnlocked, producerName, producerDesc, earlyUnlockCost, type ProducerDef } from '../../game/Economy'
import { reputationPoliticsBlocked } from '../../game/Reputation'
import { openConfirmSheet } from './RefFirmDetailPage'
import { FIRM_MAX_LEVEL, firmLevelIncomeMult, isFirmMaxLevel } from '../../game/FirmLevels'
import { hasManager } from '../../game/Managers'
import { bestPurchaseMove, isEmpireProducer } from '../../game/NextBestAction'
import { namedManagerDef, managerDisplayName } from '../../game/NamedManagers'
import { modernizeCost } from '../../game/TechObsolescence'
import type { FirmEconomyBreakdown, InvestmentLabel } from '../../game/CompanyEconomy'

/* ── Mock data (gerçek veri/state yoksa saf önizleme) ──────────────────── */
const MOCK_FIRMS: FirmData[] = [
  { id: 'firin_1', name: 'Karahan Fırınları', slogan: 'Taze her gün', category: 'bakery', sector: 'gida', emoji: '🥖', level: 7, stars: 4, status: 'buyuyor', income: 580_000, expense: 210_000, growth: 12.1, city: 'Ankara', performance: 76 },
  { id: 'firin_2', name: 'Altın Ekmek', category: 'bakery', sector: 'gida', emoji: '🥖', level: 5, stars: 3, status: 'karli', income: 410_000, expense: 160_000, growth: 9.4, city: 'Konya', performance: 71 },
  { id: 'kahve_1', name: 'Mavi Çekirdek', category: 'coffee', sector: 'gida', emoji: '☕', level: 8, stars: 5, status: 'karli', income: 1_120_000, expense: 340_000, growth: 9.7, city: 'İzmir', performance: 84 },
  { id: 'berber_1', name: 'Beyoğlu Berber', category: 'barber', sector: 'hizmet', emoji: '💈', level: 6, stars: 4, status: 'karli', income: 320_000, expense: 120_000, growth: 8.3, city: 'İstanbul', performance: 82 },
  { id: 'eticaret_1', name: 'TrendAl', category: 'ecommerce', sector: 'teknoloji', emoji: '🛒', level: 6, stars: 4, status: 'buyuyor', income: 890_000, expense: 260_000, growth: 15.2, city: 'İstanbul', performance: 88 },
  { id: 'yazilim_1', name: 'Piksel Stüdyo', category: 'software', sector: 'teknoloji', emoji: '💻', level: 5, stars: 3, status: 'karli', income: 760_000, expense: 190_000, growth: 11.4, city: 'Bursa', performance: 63 },
  { id: 'lojistik_1', name: 'Hızlı Kargo', category: 'logistics', sector: 'hizmet', emoji: '🚚', level: 4, stars: 2, status: 'riskli', income: 1_050_000, expense: 180_000, growth: 7.6, city: 'Mersin', performance: 48, riskLevel: 65 },
]

/* ── Kategori ayrımı: İmparatorluk yatırımları normal listeden ayrılır (koçla AYNI kural: NextBestAction.isEmpireProducer) ──── */
const NORMAL_PRODUCERS = PRODUCERS.filter(p => !isEmpireProducer(p))

/* ── B3: Firma sıralaması — yalnız görüntü sırası, PRODUCERS/state mutate edilmez ── */
const FIRM_SORT_STORAGE_KEY = 'tur15b_firm_sort'
const SORT_MODES = ['smart', 'tier_asc', 'price_asc', 'price_desc', 'net_desc', 'payback_asc', 'affordable_first'] as const
type SortMode = typeof SORT_MODES[number]
const SORT_LABEL_KEY: Record<SortMode, string> = {
  smart: 'firms_sort_smart',
  tier_asc: 'firms_sort_tier',
  price_asc: 'firms_sort_price_asc',
  price_desc: 'firms_sort_price_desc',
  net_desc: 'firms_sort_net_desc',
  payback_asc: 'firms_sort_payback_asc',
  affordable_first: 'firms_sort_affordable_first',
}
/** Bir satırın çizimi için refresh başına bir kez hesaplanan ortak bağlam. */
interface BestPick { kind: 'buy' | 'level'; def: ProducerDef; cost: number; gain: number; payback: number; affordable: boolean; eta: number; level: number }
interface RowCtx { perDay: number; purchaseLocked: boolean; best: BestPick | null }
const PRODUCERS_INDEX = new Map(PRODUCERS.map((p, i) => [p.id, i]))
const PRODUCERS_BY_ID = new Map(PRODUCERS.map(p => [p.id, p]))
/** Deterministik tie-break: 1) tier artan, 2) orijinal PRODUCERS dizisindeki index. */
function tieBreak(a: ProducerDef, b: ProducerDef): number {
  return (a.tier - b.tier) || ((PRODUCERS_INDEX.get(a.id) ?? 0) - (PRODUCERS_INDEX.get(b.id) ?? 0))
}

/* ── Önizleme kategori filtreleri (mock mod) ───────────────────────────── */
type CategoryKey = 'tumu' | 'gida' | 'hizmet' | 'teknoloji' | 'finans' | 'turizm' | 'medya' | 'illegal'
const CATEGORIES: { id: CategoryKey; labelKey: string; icon: string }[] = [
  { id: 'tumu', labelKey: 'firms_cat_tumu', icon: '' },
  { id: 'gida', labelKey: 'firms_cat_gida', icon: '🍔' },
  { id: 'hizmet', labelKey: 'firms_cat_hizmet', icon: '🤝' },
  { id: 'teknoloji', labelKey: 'firms_cat_teknoloji', icon: '🚀' },
  { id: 'finans', labelKey: 'firms_cat_finans', icon: '💰' },
  { id: 'turizm', labelKey: 'firms_cat_turizm', icon: '✈️' },
  { id: 'medya', labelKey: 'firms_cat_medya', icon: '🎬' },
  { id: 'illegal', labelKey: 'firms_cat_illegal', icon: '🚫' },
]

/* ── İmparatorluk alt sekmeleri ──────────────────────────────────────── */
type EmpireTab = 'futbol' | 'siyaset' | 'yeralti' | 'luks' | 'bilim' | 'finans'
const EMPIRE_TABS: { id: EmpireTab; labelKey: string; icon: string }[] = [
  { id: 'futbol', labelKey: 'firms_empire_tab_futbol', icon: '⚽' },
  { id: 'siyaset', labelKey: 'firms_empire_tab_siyaset', icon: '🏛️' },
  { id: 'yeralti', labelKey: 'firms_empire_tab_yeralti', icon: '🔥' },
  { id: 'luks', labelKey: 'firms_empire_tab_luks', icon: '💎' },
  { id: 'bilim', labelKey: 'firms_empire_tab_bilim', icon: '🔬' },
  { id: 'finans', labelKey: 'firms_empire_tab_finans', icon: '📊' },
]
const EMPIRE_PRODUCER_FILTER: Record<EmpireTab, (p: ProducerDef) => boolean> = {
  futbol:  p => p.category === 'sport',
  siyaset: p => p.category === 'politics',
  yeralti: p => p.category === 'dark' || (!!p.illegal && p.category !== 'sport' && p.category !== 'politics' && p.category !== 'luxury' && p.category !== 'science' && p.category !== 'finance'),
  luks:    p => p.category === 'luxury',
  bilim:   p => p.category === 'science',
  finans:  p => p.category === 'finance',
}

type MainTab = 'normal' | 'empire'

export class RefFirmsPage implements RefPage {
  readonly el: HTMLElement
  get title() { return i18n.t('ref_firms_title') }

  onOpenFirm?: (firm: FirmData, live?: { state: GameState; producerId: string; rebuild?: () => FirmData; initialPanel?: 'manager' | 'franchise' }) => void

  private activeCategory: CategoryKey = 'tumu'
  private cardEls = new Map<string, RefCard>()
  private cardsContainer!: HTMLElement
  private catBtns = new Map<CategoryKey, HTMLButtonElement>()

  private activeEmpireTab: EmpireTab = 'futbol'
  private empireContent?: HTMLElement

  // Canlı producer kartları
  private producerCardsContainer!: HTMLElement
  private producerCards = new Map<string, HTMLElement>()
  private cardSignatures = new Map<string, string>()
  private lockBannerEl?: HTMLElement
  private lockSig = ''
  private bestEl?: HTMLElement
  private bestSig = ''
  private filterToggleEl?: HTMLButtonElement
  private filterPanelEl?: HTMLElement
  /** Açık satırlar — refresh/yeniden kurulumlarda korunur. */
  private expanded = new Set<string>()
  private lastInteract = 0

  // Tur 2: Buy mode + tier filter
  private buyMode: 1 | 10 | 100 | 'max' = 1
  private tierFilter: 'tumu' | 'small' | 'medium' | 'large' = 'tumu'
  private buyModeRow?: HTMLElement
  private tierFilterRow?: HTMLElement

  // Tur 3 (B3): sıralama + gerçek ekonomi snapshot'ı (kart başına değil, refresh başına 1 kez)
  private sortMode: SortMode = 'smart'
  private sortRow?: HTMLElement
  private economyMap = new Map<string, FirmEconomyBreakdown>()

  private firms?: FirmData[]
  private state?: GameState

  constructor(firms?: FirmData[], _hasRealData = false, state?: GameState) {
    this.firms = firms
    this.state = state
    this.loadSortMode()

    this.el = document.createElement('div')
    this.el.className = 'ref-page ref-firms-page'
    this.buildPage()
    // Canlı para/KPI refresh'i RefApp'in tek aboneliğinden gelir → refresh().
  }

  private buildPage(): void {
    // KPI strip — state varsa gerçek, yoksa mock'tan türetilir
    if (!this.state) this.el.appendChild(this.buildKpi())

    // Ana sekmeler
    this.el.appendChild(this.buildMainTabs())

    // A) Normal İşletmeler
    const normal = document.createElement('div')
    normal.className = 'ref-firms-tab-content'
    normal.dataset.tab = 'normal'
    if (this.state) {
      normal.appendChild(this.buildLiveProducerSection())
    } else {
      normal.appendChild(this.buildMockSection())
    }
    this.el.appendChild(normal)

    // B) İmparatorluk Yatırımları
    const empire = document.createElement('div')
    empire.className = 'ref-firms-tab-content'
    empire.dataset.tab = 'empire'
    empire.style.display = 'none'
    empire.appendChild(this.buildEmpireSection())
    this.el.appendChild(empire)

  }

  // ── KPI ─────────────────────────────────────────────────────────────
  private buildKpi(): HTMLElement {
    // Mock
    const data = (this.firms && this.firms.length) ? this.firms : MOCK_FIRMS
    const totalIncome = data.reduce((a, f) => a + f.income, 0)
    const avgPerf = data.length ? Math.round(data.reduce((a, f) => a + f.performance, 0) / data.length) : 0
    return new RefKpiStrip([
      { icon: '🏢', label: i18n.t('firms_kpi_active_firm'), value: String(data.length), sub: i18n.t('firms_kpi_total_sub'), subDir: 'muted' },
      { icon: '📈', label: i18n.t('firms_kpi_income_label'), value: fmtMoney(totalIncome), sub: i18n.t('firms_kpi_income_sub'), subDir: 'up' },
      { icon: '💰', label: i18n.t('firms_kpi_illegal_income'), value: i18n.t('ref_life_none'), sub: i18n.t('firms_kpi_daily_sub'), subDir: 'muted' },
      { icon: '⚙️', label: i18n.t('firms_kpi_efficiency'), value: `${avgPerf}%`, sub: i18n.t('firms_kpi_efficiency_sub'), subDir: 'muted' },
    ]).el
  }

  // ── Ana sekmeler ─────────────────────────────────────────────────────
  private buildMainTabs(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'ref-main-tabs'
    const tabs: { id: MainTab; label: string; icon: string }[] = [
      { id: 'normal', label: i18n.t('ref_firms_tab_normal'), icon: '🏪' },
      { id: 'empire', label: i18n.t('ref_firms_tab_empire'), icon: '👑' },
    ]
    for (const tab of tabs) {
      const btn = document.createElement('button')
      btn.className = 'ref-main-tab' + (tab.id === 'normal' ? ' active' : '')
      btn.dataset.tab = tab.id
      btn.innerHTML = `<span>${tab.icon}</span><span>${tab.label}</span>`
      btn.addEventListener('click', () => this.switchMainTab(tab.id))
      wrap.appendChild(btn)
    }
    return wrap
  }

  /**
   * Shell `ref-nav` { sub } sözleşmesi: alt sekmeyi aç ve en üste kaydır.
   * Derin bağlantılar (ana sayfa koçu): `normal:focus:<firmaId>` → satıra kaydır + vurgula,
   * `normal:manager:<firmaId>` → o firmanın yönetici panelini aç.
   */
  openSub(sub: string): void {
    const [main, kind, id] = sub.split(':')
    if (main !== 'normal' && main !== 'empire') return
    this.switchMainTab(main)
    const def = id ? PRODUCERS_BY_ID.get(id) : undefined
    if (def && kind === 'manager' && this.state && (this.state.producers[def.id] ?? 0) > 0) {
      this.el.closest('.ref-body')?.scrollTo({ top: 0 })
      this.openDetail(def, 'manager')
      return
    }
    if (def && kind === 'focus') { this.focusRow(def.id); return }
    this.el.closest('.ref-body')?.scrollTo({ top: 0 })
  }

  /** Koçun işaret ettiği firma satırına kaydır (süzgeç gizliyorsa kaldır) ve kısa süre vurgula. */
  private focusRow(id: string): void {
    const def = PRODUCERS_BY_ID.get(id)
    if (def && !this.tierVisible(def)) {
      this.tierFilter = 'tumu'
      this.tierFilterRow?.querySelectorAll('.ref-tier-btn').forEach(b => b.classList.toggle('active', (b as HTMLElement).dataset.tierFilter === 'tumu'))
      this.applyTierFilter()
      this.updateFilterSummary()
    }
    const go = () => {
      const card = this.producerCards.get(id)
      if (!card || !card.isConnected) return
      card.scrollIntoView({ block: 'center' })
      card.classList.add('ref-prod-card--focus')
      window.setTimeout(() => card.classList.remove('ref-prod-card--focus'), 1800)
    }
    requestAnimationFrame(() => requestAnimationFrame(go))
  }

  private switchMainTab(id: MainTab): void {
    this.el.querySelectorAll<HTMLButtonElement>('.ref-main-tab').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === id)
    })
    this.el.querySelectorAll<HTMLElement>('.ref-firms-tab-content').forEach(sec => {
      sec.style.display = (sec.dataset.tab === id) ? '' : 'none'
    })
  }

  // ── Canlı Normal İşletmeler (state varken — TÜM normal producer'lar) ──
  private buildLiveProducerSection(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'ref-live-biz'

    // Tek satır: adet seçici + "filtre ve sıralama" düğmesi (aktif seçimi gösterir)
    const controls = document.createElement('div')
    controls.className = 'ref-firms-controls'
    const bar = document.createElement('div')
    bar.className = 'ref-firms-ctrl-bar'

    this.buyModeRow = this.makeBuyModeRow()
    bar.appendChild(this.buyModeRow)

    this.filterToggleEl = document.createElement('button')
    this.filterToggleEl.type = 'button'
    this.filterToggleEl.className = 'ref-filter-toggle'
    this.filterToggleEl.setAttribute('aria-expanded', 'false')
    this.filterToggleEl.dataset.filterToggle = '1'
    bar.appendChild(this.filterToggleEl)
    controls.appendChild(bar)

    // Katlanabilir panel: kademe + sıralama
    this.filterPanelEl = document.createElement('div')
    this.filterPanelEl.className = 'ref-filter-panel'
    this.filterPanelEl.hidden = true

    this.tierFilterRow = document.createElement('div')
    this.tierFilterRow.className = 'ref-tier-filter-row'
    this.tierFilterRow.innerHTML = `
      <span class="ref-tier-lbl">${i18n.t('firms_stat_tier')}</span>
      <button class="ref-tier-btn active" data-tier-filter="tumu" type="button">${i18n.t('firms_tier_all')}</button>
      <button class="ref-tier-btn" data-tier-filter="small" type="button">T1–3</button>
      <button class="ref-tier-btn" data-tier-filter="medium" type="button">T4–6</button>
      <button class="ref-tier-btn" data-tier-filter="large" type="button">T7+</button>`
    this.filterPanelEl.appendChild(this.tierFilterRow)

    this.sortRow = document.createElement('div')
    this.sortRow.className = 'ref-sort-row'
    this.sortRow.innerHTML = `
      <span class="ref-sort-lbl">${i18n.t('firms_sort_label')}</span>
      <div class="ref-sort-scroll">${this.buildSortRowHtml()}</div>`
    this.filterPanelEl.appendChild(this.sortRow)
    controls.appendChild(this.filterPanelEl)
    wrap.appendChild(controls)
    this.updateFilterSummary()

    // Erken oyun firma-alımı kilidi ilerleme bandı (kilitliyken görünür)
    this.lockBannerEl = document.createElement('div')
    this.lockBannerEl.className = 'ref-firms-lock-banner'
    wrap.appendChild(this.lockBannerEl)
    this.updateLockBanner()

    // Sabitlenmiş "en iyi hamle" kartı
    this.bestEl = document.createElement('div')
    this.bestEl.className = 'ref-best-buy'
    this.bestEl.hidden = true
    wrap.appendChild(this.bestEl)

    this.producerCardsContainer = document.createElement('div')
    this.producerCardsContainer.className = 'ref-prod-list'
    wrap.appendChild(this.producerCardsContainer)

    // Click delegation: buy-mode + tier filter + sort + filtre paneli + kariyere git + en iyi hamle
    wrap.addEventListener('click', (e) => {
      const target = e.target as HTMLElement
      const career = target.closest<HTMLElement>('[data-go-career]')
      if (career) {
        e.stopPropagation()
        career.dispatchEvent(new CustomEvent('ref-nav', { bubbles: true, detail: { tab: 'career' } }))
        return
      }
      const bestBtn = target.closest<HTMLButtonElement>('[data-best-act]')
      if (bestBtn && !bestBtn.disabled) {
        this.runBestAction(bestBtn.dataset.bestAct as 'buy' | 'level', bestBtn.dataset.bestId!)
        return
      }
      if (target.closest('[data-filter-toggle]')) {
        const open = this.filterPanelEl!.hidden === true
        this.filterPanelEl!.hidden = !open
        this.filterToggleEl?.setAttribute('aria-expanded', String(open))
        this.filterToggleEl?.classList.toggle('open', open)
        return
      }
      const buyBtn = target.closest<HTMLButtonElement>('[data-buy-mode]')
      if (buyBtn) {
        this.setBuyMode(buyBtn.dataset.buyMode!)
        return
      }
      const tierBtn = target.closest<HTMLButtonElement>('[data-tier-filter]')
      if (tierBtn) {
        this.tierFilter = tierBtn.dataset.tierFilter as typeof this.tierFilter
        this.tierFilterRow?.querySelectorAll('.ref-tier-btn').forEach(b => {
          b.classList.toggle('active', (b as HTMLElement).dataset.tierFilter === this.tierFilter)
        })
        this.applyTierFilter()
        this.updateFilterSummary()
        return
      }
      const sortBtn = target.closest<HTMLButtonElement>('[data-sort]')
      if (sortBtn) {
        const mode = sortBtn.dataset.sort as SortMode
        this.sortMode = mode
        try { localStorage.setItem(FIRM_SORT_STORAGE_KEY, mode) } catch { /* özel pencere */ }
        this.sortRow?.querySelectorAll('.ref-sort-btn').forEach(b => {
          b.classList.toggle('active', (b as HTMLElement).dataset.sort === mode)
        })
        this.updateFilterSummary()
        this.buildProducerCards()  // rebuild in new order
      }
    })

    // Etkileşim izi: kullanıcı parmağı listedeyken satırlar yer değiştirmesin
    const touch = () => { this.lastInteract = performance.now() }
    for (const ev of ['pointerdown', 'touchstart', 'touchmove', 'wheel'] as const) {
      wrap.addEventListener(ev, touch, { passive: true })
    }

    this.buildProducerCards()
    return wrap
  }

  private makeBuyModeRow(): HTMLElement {
    const row = document.createElement('div')
    row.className = 'ref-buy-mode-row'
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', i18n.t('firms_qty_label'))
    const cur = String(this.buyMode)
    const b = (m: string, label: string) => `<button class="ref-buy-mode-btn${cur === m ? ' active' : ''}" data-buy-mode="${m}" type="button">${label}</button>`
    row.innerHTML = b('1', '1×') + b('10', '10×') + b('100', '100×') + b('max', i18n.t('firms_buy_max'))
    return row
  }

  private setBuyMode(raw: string): void {
    this.buyMode = (raw === 'max' ? 'max' : Number(raw) as 1 | 10 | 100)
    this.el.querySelectorAll<HTMLElement>('.ref-buy-mode-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.buyMode === raw)
    })
    this.buildProducerCards()
    if (this.empireContent) this.renderEmpireTab(this.activeEmpireTab, this.empireContent)
  }

  private filterSummaryText(): string {
    const sortKey = SORT_LABEL_KEY[this.sortMode]
    const tier = this.tierFilter === 'tumu' ? '' : ` · ${this.tierFilter === 'small' ? 'T1–3' : this.tierFilter === 'medium' ? 'T4–6' : 'T7+'}`
    return `${requiredDomainText(sortKey)}${tier}`
  }

  /** Filtre düğmesi: küçük başlık + aktif seçim. */
  private updateFilterSummary(): void {
    if (!this.filterToggleEl) return
    const sum = this.filterSummaryText()
    this.filterToggleEl.innerHTML = `
      <span class="ref-filter-ico" aria-hidden="true">⚙️</span>
      <span class="ref-filter-txt"><small>${i18n.t('firms_filter_btn')}</small><b>${sum}</b></span>
      <span class="ref-filter-caret" aria-hidden="true">▾</span>`
    this.filterToggleEl.setAttribute('aria-label', `${i18n.t('firms_filter_btn')}: ${sum}`)
  }

  private tierVisible(def: ProducerDef): boolean {
    const tier = def.tier
    return this.tierFilter === 'tumu'
      || (this.tierFilter === 'small'  && tier <= 3)
      || (this.tierFilter === 'medium' && tier >= 4 && tier <= 6)
      || (this.tierFilter === 'large'  && tier >= 7)
  }

  private applyTierFilter(): void {
    for (const [id, card] of this.producerCards) {
      const def = NORMAL_PRODUCERS.find(p => p.id === id)
      if (!def) continue
      card.style.display = this.tierVisible(def) ? '' : 'none'
    }
  }

  private buildProducerCards(): void {
    this.producerCards.clear()
    this.cardSignatures.clear()
    this.producerCardsContainer.innerHTML = ''
    const s = this.state!
    // TUR15-B3: snapshot BİR KEZ alınır (138 kart için 138 çağrı değil).
    const snapshot = s.companyEconomySnapshot()
    this.economyMap = new Map(snapshot.firmBreakdowns.map(b => [b.producerId, b]))
    const ctx = this.makeCtx(s)
    this.applyBest(ctx.best, s)
    const sorted = this.sortedProducers(s)
    for (const def of sorted) {
      const card = this.buildOneProducerCard(def, s, this.economyMap.get(def.id), ctx)
      this.cardSignatures.set(def.id, this.rowSignature(def, s, ctx))
      card.style.display = this.tierVisible(def) ? '' : 'none'
      this.producerCards.set(def.id, card)
      this.producerCardsContainer.appendChild(card)
    }
  }

  /** localStorage'daki sıralama tercihini okur; geçersiz/yok → 'smart' (oyun için önerilen sıra). Save şemasına dokunmaz. */
  private loadSortMode(): void {
    let raw: string | null = null
    try { raw = localStorage.getItem(FIRM_SORT_STORAGE_KEY) } catch { /* özel pencere */ }
    this.sortMode = (raw && (SORT_MODES as readonly string[]).includes(raw)) ? (raw as SortMode) : 'smart'
  }

  private buildSortRowHtml(): string {
    return SORT_MODES.map(id =>
      `<button class="ref-sort-btn${id === this.sortMode ? ' active' : ''}" data-sort="${id}" type="button">${requiredDomainText(SORT_LABEL_KEY[id])}</button>`,
    ).join('')
  }

  /**
   * Yalnız görüntü sırası: her zaman [...NORMAL_PRODUCERS] KOPYASI üzerinde
   * sıralanır; NORMAL_PRODUCERS/PRODUCERS/save state hiç mutate edilmez. Ekonomi alanları
   * `this.economyMap`'teki (tek seferlik snapshot) `FirmEconomyBreakdown`'dan okunur.
   */
  private sortedProducers(s: GameState): ProducerDef[] {
    const list = [...NORMAL_PRODUCERS]
    const bd = (id: string) => this.economyMap.get(id)
    switch (this.sortMode) {
      case 'smart': {
        // Oyun için varsayılan: sahip olunanlar → şimdi alınabilirler → henüz alınamayanlar → kilitli önizlemeler.
        const purchaseLocked = !s.firmsPurchaseUnlocked()
        const bucketOf = (d: ProducerDef): number => {
          if (!isProducerUnlocked(d, s.totalEarned, s.forcedUnlocks, s.ipoCount)) return 3
          const owned = s.producers[d.id] ?? 0
          if (owned > 0) return 0
          if (!purchaseLocked && s.money >= s.producerCostFor(d, owned, 1)) return 1
          return 2
        }
        const b = new Map(list.map(d => [d.id, bucketOf(d)]))
        list.sort((x, y) => ((b.get(x.id) ?? 0) - (b.get(y.id) ?? 0)) || tieBreak(x, y))
        break
      }
      case 'price_asc':
        list.sort((a, b) =>
          (s.producerCostFor(a, s.producers[a.id] ?? 0, 1) - s.producerCostFor(b, s.producers[b.id] ?? 0, 1)) || tieBreak(a, b),
        )
        break
      case 'price_desc':
        list.sort((a, b) =>
          (s.producerCostFor(b, s.producers[b.id] ?? 0, 1) - s.producerCostFor(a, s.producers[a.id] ?? 0, 1)) || tieBreak(a, b),
        )
        break
      case 'net_desc':
        list.sort((a, b) => {
          const na = bd(a.id)?.netProfit ?? 0
          const nb = bd(b.id)?.netProfit ?? 0
          const pa = na > 0 ? 1 : 0
          const pb = nb > 0 ? 1 : 0
          if (pa !== pb) return pb - pa // pozitif net kâr önce
          if (nb !== na) return nb - na
          return tieBreak(a, b)
        })
        break
      case 'payback_asc':
        list.sort((a, b) => {
          const pa = bd(a.id)?.paybackDays ?? null
          const pb = bd(b.id)?.paybackDays ?? null
          if (pa === null && pb === null) return tieBreak(a, b)
          if (pa === null) return 1 // null sona
          if (pb === null) return -1
          if (pa !== pb) return pa - pb
          return tieBreak(a, b)
        })
        break
      case 'affordable_first':
        list.sort((a, b) => {
          const bucketOf = (br?: FirmEconomyBreakdown): number => {
            if (!br || !br.unlocked) return 2 // kilitli sona
            if (br.owned === 0 && br.affordability) return 0 // alınabilir önce
            return 1 // sahipli / kilitsiz ama alınamaz
          }
          const diff = bucketOf(bd(a.id)) - bucketOf(bd(b.id))
          return diff !== 0 ? diff : tieBreak(a, b)
        })
        break
      case 'tier_asc':
      default:
        list.sort(tieBreak)
        break
    }
    return list
  }

  /** ProducerDef + canlı state → detay ekranı için FirmData (gerçek değerler). */
  private producerToFirmData(def: ProducerDef, s: GameState): FirmData {
    const owned = s.producers[def.id] ?? 0
    const lv = s.producerLevel ? s.producerLevel(def.id) : 1
    const income = Math.round(s.producerIncome(def))
    const expense = Math.round(s.managerDailySalaryFor(def.id))  // gerçek: yönetici maaşı (canlı detay motor sayılarını kendisi okur)
    const perf = 0
    const cat = (def as ProducerDef & { category?: string }).category ?? def.id
    return {
      id: def.id,
      name: producerName(def),
      slogan: producerDesc(def),
      category: cat,
      emoji: def.emoji,
      level: lv,
      stars: Math.min(5, Math.max(1, lv)),
      maxStars: FIRM_MAX_LEVEL,
      status: owned > 0 ? 'karli' : 'buyuyor',
      income,
      expense,
      growth: 0,
      city: '',
      performance: perf,
    }
  }

  /** Satın alınacak adet: buy mode + max hesabı */
  private getQty(def: ProducerDef, s: GameState): number {
    if (this.buyMode !== 'max') return this.buyMode
    const owned = s.producers[def.id] ?? 0
    if (!isProducerUnlocked(def, s.totalEarned, s.forcedUnlocks, s.ipoCount)) return 0
    if (s.money < s.producerCostFor(def, owned, 1)) return 0
    let lo = 1, hi = 2000
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      if (s.producerCostFor(def, owned, mid) <= s.money) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  // ── Erişilebilirlik rehberi: ilerleme çubuğu + dürüst ETA ──────────────

  /** Eksik tutarı mevcut günlük gelirle kapatma süresi ("≈ 3 gün"). Saf: yalnız sayılar. */
  private etaText(missing: number, perDay: number): string {
    if (missing <= 0) return i18n.t('firms_eta_lt_day')
    if (!(perDay > 0)) return i18n.t('firms_eta_no_income')
    const d = missing / perDay
    if (d < 1) return i18n.t('firms_eta_lt_day')
    if (d >= 730) {
      const y = d / 365
      // 100× gibi uç hedeflerde "21121290 yıl" yerine sınırlı gösterim
      return fmt('firms_eta_years_fmt', { n: y >= 1000 ? '1000+' : y >= 10 ? String(Math.round(y)) : y.toFixed(1) })
    }
    return fmt('firms_eta_days_fmt', { n: String(Math.ceil(d)) })
  }

  /** `cost`'a ulaşmak için ilerleme çubuğu + ETA satırı (yalnız alınamayan satırlarda kullanılır). */
  private affordHtml(cost: number, s: GameState, perDay: number): string {
    const pct = cost > 0 ? Math.max(0, Math.min(100, Math.floor((s.money / cost) * 100))) : 100
    return `<div class="ref-prod-afford" data-cost="${cost}">
      <span class="ref-prod-afford-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span class="ref-prod-afford-fill" style="width:${pct}%"></span></span>
      <span class="ref-prod-eta">${this.etaText(Math.max(0, cost - s.money), perDay)}</span>
    </div>`
  }

  /** Alınamayan satırların çubuk/ETA/"eksik" metinlerini DOM'u yeniden kurmadan günceller. */
  private syncAfford(root: HTMLElement, s: GameState, perDay: number): void {
    root.querySelectorAll<HTMLElement>('.ref-prod-afford[data-cost]').forEach(el => {
      const cost = Number(el.dataset.cost)
      const pct = cost > 0 ? Math.max(0, Math.min(100, Math.floor((s.money / cost) * 100))) : 100
      const fill = el.querySelector<HTMLElement>('.ref-prod-afford-fill')
      if (fill && fill.style.width !== `${pct}%`) fill.style.width = `${pct}%`
      el.querySelector('.ref-prod-afford-bar')?.setAttribute('aria-valuenow', String(pct))
      const eta = el.querySelector<HTMLElement>('.ref-prod-eta')
      const txt = this.etaText(Math.max(0, cost - s.money), perDay)
      if (eta && eta.textContent !== txt) eta.textContent = txt
    })
    root.querySelectorAll<HTMLElement>('[data-missing-cost]').forEach(el => {
      const txt = fmt('firms_missing_fmt', { amount: fmtMoney(Math.max(0, Number(el.dataset.missingCost) - s.money)) })
      if (el.textContent !== txt) el.textContent = txt
    })
  }

  // ── "En iyi hamle": motorun kendi fonksiyonlarından en hızlı geri dönüş ──

  private makeCtx(s: GameState): RowCtx {
    return { perDay: Math.max(0, s.incomePerDay()), purchaseLocked: !s.firmsPurchaseUnlocked(), best: this.computeBest(s) }
  }

  /**
   * "En iyi hamle" = koçla AYNI hesap (NextBestAction.bestPurchaseMove): tek cevap.
   * Alınabilir aday varsa en kısa geri dönüş; yoksa hedef = bekleme + geri dönüş toplamı en küçük aday.
   */
  private computeBest(s: GameState): BestPick | null {
    const m = bestPurchaseMove(s)
    const def = m ? PRODUCERS_BY_ID.get(m.producerId) : undefined
    if (!m || !def) return null
    return { kind: m.kind, def, cost: m.cost, gain: m.gain, payback: m.payback, affordable: m.affordable, eta: m.affordable ? 0 : (m.etaDays ?? Infinity), level: m.level }
  }

  /** Sabit "en iyi hamle" kartını (yalnız imza değişince) yeniden kurar; çubuk/ETA her seferinde tazelenir. */
  private applyBest(best: BestPick | null, s: GameState): void {
    const el = this.bestEl
    if (!el) return
    if (!best) { el.hidden = true; el.innerHTML = ''; this.bestSig = ''; return }
    el.hidden = false
    const sig = `${best.kind}|${best.def.id}|${best.affordable ? 1 : 0}|${best.cost}|${Math.round(best.gain)}|${best.level}`
    if (sig !== this.bestSig) {
      this.bestSig = sig
      const what = best.kind === 'buy'
        ? fmt('firms_best_buy_fmt', { name: producerName(best.def) })
        : fmt('firms_best_levelup_fmt', { name: producerName(best.def), level: String(best.level) })
      const payback = fmt('firms_best_payback_fmt', {
        eta: this.etaText(best.payback, 1), // payback gün cinsinden: maliyet/artış → "gün" metni
        gain: fmtMoney(Math.round(best.gain)),
      })
      const title = best.affordable ? i18n.t('firms_best_title') : i18n.t('firms_best_goal_title')
      const act = best.affordable
        ? `<button class="ref-prod-btn buyable ref-best-buy__btn" type="button" data-best-act="${best.kind}" data-best-id="${best.def.id}">
             <span class="ref-prod-btn__top">${best.kind === 'buy' ? i18n.t('firms_buy_button') : `⬆️ Lv.${best.level}`}</span>
             <span class="ref-prod-btn__price">${fmtMoney(best.cost)}</span></button>`
        : ''
      el.className = 'ref-best-buy' + (best.affordable ? ' ref-best-buy--ready' : '')
      el.innerHTML = `
        <div class="ref-best-buy__main">
          <span class="ref-best-buy__emoji">${best.def.emoji}</span>
          <div class="ref-best-buy__txt">
            <small class="ref-best-buy__title">${best.affordable ? '⭐' : '🎯'} ${title}</small>
            <b class="ref-best-buy__what">${what}</b>
            <span class="ref-best-buy__sub">${payback}</span>
          </div>
          ${act}
        </div>
        ${best.affordable ? '' : this.affordHtml(best.cost, s, Math.max(0, s.incomePerDay()))}`
    } else if (!best.affordable) {
      this.syncAfford(el, s, Math.max(0, s.incomePerDay()))
    }
  }

  private runBestAction(kind: 'buy' | 'level', id: string): void {
    const s = this.state
    const def = NORMAL_PRODUCERS.find(p => p.id === id)
    if (!s || !def) return
    this.act(def, kind)
  }

  private gates = new Map<string, number>()
  /** Aynı eylemin art arda iki dokunuşta iki kez işlenmesini engeller (kart yeniden çizilse bile). */
  private gate(key: string, ms = 450): boolean {
    const now = performance.now()
    if ((this.gates.get(key) ?? 0) > now) return false
    this.gates.set(key, now + ms)
    return true
  }

  /** Çoklu alım (10×/100×/Max) nakdin anlamlı bir payını harcıyorsa toplamı göstererek onay ister. */
  private static readonly CONFIRM_CASH_SHARE = 0.25

  /** Satın al (qty adet) veya seviye yükselt — satır, en iyi hamle ve iç düğmeler tek yoldan çalışır. */
  private act(def: ProducerDef, kind: 'buy' | 'level', qty = 1): void {
    const s = this.state
    if (!s) return
    if (!this.gate(`${kind}:${def.id}`)) return
    if (kind === 'buy' && qty > 1) {
      const owned = s.producers[def.id] ?? 0
      const cost = s.producerCostFor(def, owned, qty)
      if (s.money > 0 && cost >= s.money * RefFirmsPage.CONFIRM_CASH_SHARE) {
        const gain = Math.round(s.producerIncomeBuyDelta(def, qty))
        this.gates.delete(`${kind}:${def.id}`)
        openConfirmSheet({
          title: fmt('firmx_buy_confirm_title', { qty: String(qty), name: producerName(def) }),
          rows: [
            { label: i18n.t('firmx_buy_total'), value: fmtMoney(cost), strong: true },
            { label: i18n.t('firmx_buy_cash_share'), value: `%${Math.round((cost / s.money) * 100)}` },
            { label: i18n.t('firmx_buy_gain'), value: `+${fmtMoney(gain)}/${i18n.t('time_day')}` },
            { label: i18n.t('firmx_cash_after'), value: fmtMoney(Math.max(0, s.money - cost)) },
          ],
          confirmLabel: `${qty}× · ${fmtMoney(cost)}`,
          onConfirm: () => { if (this.gate(`${kind}:${def.id}`, 700)) this.doAct(def, kind, qty) },
        })
        return
      }
    }
    this.doAct(def, kind, qty)
  }

  private doAct(def: ProducerDef, kind: 'buy' | 'level', qty: number): void {
    const s = this.state
    if (!s) return
    if (kind === 'buy') {
      const ok = s.buyProducer(def.id, Math.max(1, qty))
      if (ok) refToast(`${def.emoji} ${fmt('firms_toast_bought_fmt', { name: producerName(def), qty: String(Math.max(1, qty)) })}`, 'ok')
      else refToast(i18n.t('firms_toast_buy_failed'), 'err')
    } else {
      const ok = s.levelUpFirm(def.id)
      if (ok) {
        refToast(`⬆️ ${def.emoji} ${fmt('firms_toast_levelup_fmt', { name: producerName(def), level: String(s.producerLevel(def.id)) })}`, 'ok')
      } else {
        const r = s.firmLevelUpStatus(def).reason
        const msg = r === 'insufficient' ? i18n.t('firms_insufficient')
          : r === 'max' ? i18n.t('firms_upgrade_max')
          : r === 'not_owned' ? i18n.t('firms_levelup_reason_not_owned')
          : i18n.t('firms_toast_levelup_failed')
        refToast(msg, 'err')
      }
    }
    this.refreshProducerCards() // olay gelmese de görünür sayılar anında tutarlı olsun
  }

  private perDayText(n: number): string {
    return `${fmtMoney(Math.round(n))}/${i18n.t('time_day')}`
  }

  /** Siyasi işletme: itibar eşiği (motorun reputationPoliticsBlocked kuralı). */
  private politicsBlocked(def: ProducerDef, s: GameState): boolean {
    return def.category === 'politics' && (s.producers[def.id] ?? 0) === 0 && reputationPoliticsBlocked(s.reputation)
  }
  private politicsMinRep(): number {
    for (let r = 0; r <= 100; r++) if (!reputationPoliticsBlocked(r)) return r
    return 100
  }
  /** Erken açma yalnız para kilidi için geçerlidir; IPO şartı varsa para boşa giderdi. */
  private canEarlyUnlock(def: ProducerDef, s: GameState): boolean {
    return !isProducerUnlocked(def, s.totalEarned, s.forcedUnlocks, s.ipoCount) && (def.ipoRequirement ?? 0) <= s.ipoCount
  }

  private confirmEarlyUnlock(def: ProducerDef): void {
    const s = this.state
    if (!s) return
    const cost = earlyUnlockCost(def)
    openConfirmSheet({
      title: fmt('firmx_early_title', { name: producerName(def) }),
      rows: [
        { label: i18n.t('firmx_early_cost'), value: fmtMoney(cost), strong: true },
        { label: i18n.t('firmx_cash_after'), value: fmtMoney(Math.max(0, s.money - cost)) },
        { label: i18n.t('firms_stat_cost'), value: fmtMoney(s.producerCostFor(def, 0, 1)) },
      ],
      note: fmt('firmx_early_desc', { amount: fmtMoney(def.unlockAt) }),
      confirmLabel: fmt('firmx_early_confirm', { cost: fmtMoney(cost) }),
      onConfirm: () => {
        if (!this.gate(`early:${def.id}`, 800)) return
        if (s.earlyUnlockProducer(def.id)) refToast(`${def.emoji} ${fmt('firmx_early_done_toast', { name: producerName(def) })}`, 'ok')
        else refToast(i18n.t('firmx_early_failed'), 'err')
        this.refreshAll()
      },
    })
  }

  private buildOneProducerCard(def: ProducerDef, s: GameState, breakdown: FirmEconomyBreakdown | undefined, ctx: RowCtx): HTMLElement {
    const owned    = s.producers[def.id] ?? 0
    const unlocked = isProducerUnlocked(def, s.totalEarned, s.forcedUnlocks, s.ipoCount)
    const purchaseLocked = ctx.purchaseLocked
    const qty      = this.getQty(def, s)
    const cost     = s.producerCostFor(def, owned, Math.max(1, qty))
    const polBlocked = this.politicsBlocked(def, s)
    const canBuy   = unlocked && !purchaseLocked && !polBlocked && qty > 0 && s.money >= cost
    const isBest   = !!ctx.best && ctx.best.affordable && ctx.best.def.id === def.id

    // TEK GELİR KAYNAĞI: tüm gelir gösterimleri gerçek producerIncome pipeline'ından türetilir.
    const unitIncome  = Math.round(s.producerUnitIncome(def))
    const totalIncome = Math.round(s.producerIncome(def))
    const buyDelta    = Math.round(s.producerIncomeBuyDelta(def, Math.max(1, qty)))

    const firmLv   = owned > 0 ? (s.producerLevel ? s.producerLevel(def.id) : 1) : 0
    const lv       = s.firmLevelUpStatus(def)
    const canLevelUp = lv.canLevelUp

    const assignedManagerId = owned > 0 ? s.firmAssignedManager(def.id) : null
    const assignedManagerDef = assignedManagerId ? namedManagerDef(assignedManagerId) : undefined
    const genericManagerHired = hasManager(s.managers, def.id)

    const isModernized = !!s.producerModernized[def.id]
    const modCost      = owned > 0 && !isModernized && s.ipoCount > 0 ? modernizeCost(def, owned) : 0
    const canModernize = owned > 0 && !isModernized && s.ipoCount > 0 && s.money >= modCost && modCost > 0

    let stateClass: string
    if (!unlocked) stateClass = 'locked'
    else if (owned > 0) stateClass = canBuy ? 'owned' : 'owned no-cash'
    else if (canBuy) stateClass = 'available'
    else stateClass = 'no-cash'

    const expanded = this.expanded.has(def.id)
    const card = document.createElement('div')
    card.className = `ref-prod-card ${stateClass}${isBest ? ' ref-prod-card--best' : ''}${expanded ? ' expanded' : ''}`
    card.dataset.id = def.id
    card.dataset.tier = String(def.tier)

    // ── Satır içi eylemler (sağ sütun) ──
    let actions = ''
    let afford = ''
    if (!unlocked) {
      if (this.canEarlyUnlock(def, s)) {
        const ec = earlyUnlockCost(def)
        actions = s.money >= ec
          ? `<button class="ref-prod-btn early" type="button" data-early-unlock="${def.id}"><span class="ref-prod-btn__top">${i18n.t('firmx_early_btn')}</span><span class="ref-prod-btn__price">${fmtMoney(ec)}</span></button>`
          : `<button class="ref-prod-btn disabled" type="button" disabled title="${i18n.t('firmx_early_btn')} · ${fmtMoney(ec)}"><span class="ref-prod-btn__top" data-missing-cost="${ec}">${fmt('firms_missing_fmt', { amount: fmtMoney(Math.max(0, ec - s.money)) })}</span><span class="ref-prod-btn__price">${i18n.t('firmx_early_btn')} ${fmtMoney(ec)}</span></button>`
      }
    } else if (polBlocked) {
      actions = `<button class="ref-prod-btn disabled" type="button" disabled><span class="ref-prod-btn__top">${fmt('firmx_politics_rep', { min: String(this.politicsMinRep()) })}</span><span class="ref-prod-btn__price">${fmtMoney(cost)}</span></button>`
      afford = `<div class="ref-prod-lock-reason">${fmt('firmx_politics_rep_long', { min: String(this.politicsMinRep()), rep: String(Math.floor(s.reputation)) })}</div>`
    } else if (purchaseLocked && owned === 0) {
      actions = `<button class="ref-prod-btn lock" type="button" data-go-career title="${i18n.t('firms_lock_banner_need_job')}"><span class="ref-prod-btn__top">🔒 ${i18n.t('firms_lock_btn')}</span></button>`
    } else if (canBuy) {
      const qtyLbl = this.buyMode === 'max' ? `Max(${qty})×` : (qty > 1 || owned > 0 ? `+${qty}×` : i18n.t('firms_buy_button'))
      actions = `<button class="ref-prod-btn buyable" type="button"><span class="ref-prod-btn__top">${qtyLbl}</span><span class="ref-prod-btn__price">${fmtMoney(cost)}</span></button>`
    } else {
      actions = `<button class="ref-prod-btn disabled" type="button" disabled title="${i18n.t('firms_insufficient')} · ${fmtMoney(cost)}"><span class="ref-prod-btn__top" data-missing-cost="${cost}">${fmt('firms_missing_fmt', { amount: fmtMoney(Math.max(0, cost - s.money)) })}</span><span class="ref-prod-btn__price">${fmtMoney(cost)}</span></button>`
      afford = this.affordHtml(cost, s, ctx.perDay)
    }
    if (unlocked && owned > 0 && !lv.atMax && canLevelUp) {
      actions += `<button class="ref-prod-lvl-inline" type="button" data-levelup="${def.id}" title="${fmt('firms_levelup_arrow_fmt', { from: String(lv.level), to: String(lv.nextLevel) })} · ${fmtMoney(lv.currentIncome)}→${fmtMoney(lv.nextIncome)}">⬆️ Lv.${lv.nextLevel} · ${fmtMoney(lv.cost)}</button>`
    }

    // ── Açılan ayrıntılar (eskiden her zaman görünenler) ──
    const lvPips = owned > 0
      ? `<div class="ref-prod-lvl-pips">${Array.from({ length: FIRM_MAX_LEVEL }, (_, i) =>
          `<span class="ref-prod-lvl-pip${i < firmLv ? ' on' : ''}"></span>`).join('')}</div>`
      : ''

    const lvBadge = owned > 0
      ? `<span class="ref-prod-lv-badge${isFirmMaxLevel(firmLv) ? ' ref-prod-lv-badge--max' : ''}">Lv.${firmLv}</span>`
      : ''

    const incomeMult = owned > 0 && firmLv > 1 ? `<small class="ref-prod-lv-mult">${fmt('firms_income_mult_fmt', { mult: firmLevelIncomeMult(firmLv).toFixed(2) })}</small>` : ''

    const lvPreview = lv.atMax
      ? i18n.t('firms_upgrade_max')
      : `${fmt('firms_levelup_arrow_fmt', { from: String(lv.level), to: String(lv.nextLevel) })} · ${fmtMoney(lv.currentIncome)}→${fmtMoney(lv.nextIncome)} · ${fmt('firms_levelup_income_pct_fmt', { pct: String(lv.incomePct) })} · ${i18n.t('firms_stat_cost')}: ${fmtMoney(lv.cost)}`
    const lvMissing = !lv.atMax && !canLevelUp && owned > 0 ? Math.max(0, lv.cost - s.money) : 0
    const lvBtn = owned > 0
      ? `<button class="ref-prod-lvl-btn${canLevelUp ? ' ref-prod-lvl-btn--active' : ''}" type="button" data-levelup="${def.id}" ${canLevelUp ? '' : 'disabled'} title="${lvPreview}">
          ⬆️ ${i18n.t('firms_upgrade_button')} ${lv.atMax ? `(${i18n.t('firms_upgrade_max')})` : `· Lv.${lv.nextLevel} · ${fmtMoney(lv.cost)}`}${lvMissing > 0 ? ` <span class="ref-prod-lvl-missing" data-missing-cost="${lv.cost}">${fmt('firms_missing_fmt', { amount: fmtMoney(lvMissing) })}</span>` : ''}
        </button>`
      : ''

    const lvHint = owned > 0 && !lv.atMax
      ? `<div class="ref-prod-lvl-hint">${fmtMoney(lv.currentIncome)}→${fmtMoney(lv.nextIncome)} · ${fmt('firms_levelup_income_pct_fmt', { pct: String(lv.incomePct) })}</div>`
      : ''

    const manLabel = assignedManagerDef
      ? `${assignedManagerDef.emoji} ${managerDisplayName(assignedManagerDef)} - ${i18n.t('firms_manager_owned')}`
      : genericManagerHired
        ? `${i18n.t('ref_mgr_generic_name')} - ${i18n.t('firms_manager_owned')}`
        : i18n.t('firms_manager_button')
    const manBtn = owned > 0
      ? `<button class="ref-prod-action-btn manager" type="button" data-manager-panel="${def.id}">${manLabel}</button>`
      : ''

    const modBtn = owned > 0 && s.ipoCount > 0 && !isModernized
      ? `<button class="ref-prod-action-btn modernize${canModernize ? '' : ' disabled'}" type="button" data-modernize="${def.id}" ${canModernize ? '' : 'disabled'}>
           🔧 ${i18n.t('firms_modernize_button')} · ${fmtMoney(modCost)}
         </button>`
      : owned > 0 && isModernized
        ? `<span class="ref-prod-badge-ok">✓ ${i18n.t('firms_modern_owned')}</span>`
        : ''
    const detailBtn = owned > 0
      ? `<button class="ref-prod-action-btn detail" type="button" data-open-detail="${def.id}">${i18n.t('firms_details_btn')}</button>`
      : ''
    const franchiseBtn = owned > 0 && s.canOpenFranchise(def.id)
      ? `<button class="ref-prod-action-btn franchise" type="button" data-open-franchise="${def.id}">${i18n.t('firmx_franchise_btn')}</button>`
      : ''

    // ── Toplanmış satırın alt başlığı ──
    let sub: string
    if (!unlocked) {
      sub = (def.ipoRequirement && s.ipoCount < def.ipoRequirement)
        ? `🔒 ${fmt('firms_lock_ipo_fmt', { n: String(def.ipoRequirement) })}`
        : `🔒 ${fmt('firms_lock_earn_fmt', { amount: fmtMoney(def.unlockAt) })}`
    } else if (owned > 0) {
      sub = `<b class="inc">${this.perDayText(totalIncome)}</b>`
    } else {
      sub = `<b class="inc">+${this.perDayText(unitIncome)}</b>`
    }

    card.innerHTML = `
      <div class="ref-prod-card__head ref-prod-card__head--clickable" role="button" tabindex="0" aria-expanded="${expanded}" aria-label="${i18n.t('firms_expand_aria')}: ${producerName(def)}">
        <span class="ref-prod-emoji">${def.emoji}</span>
        <div class="ref-prod-info">
          <div class="ref-prod-name"><span class="ref-prod-name__txt">${producerName(def)}</span>${isBest ? `<span class="ref-prod-best-badge" title="${i18n.t('firms_best_title')}">⭐</span>` : ''}<span class="ref-prod-chev" aria-hidden="true">▾</span></div>
          <div class="ref-prod-sub">${owned > 0 ? `<span class="ref-prod-owned-badge">×${owned}</span>${lvBadge}` : ''}${sub}</div>
          ${afford}
        </div>
        ${actions ? `<div class="ref-prod-actions">${actions}</div>` : ''}
      </div>
      <div class="ref-prod-details">
        <div class="ref-prod-desc">${producerDesc(def)}${incomeMult}</div>
        ${lvPips}
        <div class="ref-prod-stats">
          <span class="ref-prod-stat"><small>${i18n.t('firms_stat_tier')}</small><b>T${def.tier}</b></span>
          ${owned > 0
            ? `<span class="ref-prod-stat"><small>${i18n.t('firms_stat_total_income')}</small><b class="inc">${fmtMoney(totalIncome)}</b></span>
               <span class="ref-prod-stat"><small>${i18n.t('firms_stat_unit_income')}</small><b>${fmtMoney(unitIncome)}</b></span>
               <span class="ref-prod-stat"><small>${i18n.t('firms_stat_count')}</small><b>${owned}</b></span>`
            : `<span class="ref-prod-stat"><small>${i18n.t('firms_one_unit_income')}</small><b class="inc">${fmtMoney(unitIncome)}</b></span>
               <span class="ref-prod-stat"><small>${i18n.t('firms_stat_cost')}</small><b>${fmtMoney(s.producerCostFor(def, owned, 1))}</b></span>`}
        </div>
        <div class="ref-prod-econ-line">${unlocked ? this.economyLineHtml(owned, breakdown) : ''}</div>
        <div class="ref-prod-labels">${unlocked ? this.labelsHtml(breakdown) : ''}</div>
        ${unlocked && !purchaseLocked ? `<div class="ref-prod-buy-gain${canBuy ? '' : ' ref-prod-buy-gain--muted'}">${fmt('firms_buy_gain_fmt', { amount: fmtMoney(buyDelta) })}${this.buyMode !== 1 && qty > 1 ? ` (${qty}×)` : ''}</div>` : ''}
        ${(lvBtn || lvHint) ? `<div class="ref-prod-card__foot">${lvBtn}${lvHint}</div>` : ''}
        ${(manBtn || modBtn || detailBtn) ? `<div class="ref-prod-action-row">${manBtn}${modBtn}${franchiseBtn}${detailBtn}</div>` : ''}
      </div>
    `

    // Satır gövdesine dokun → ayrıntıları aç/kapat (eylem düğmeleri hariç)
    const head = card.querySelector<HTMLElement>('.ref-prod-card__head')!
    const toggle = () => {
      const open = !card.classList.contains('expanded')
      card.classList.toggle('expanded', open)
      head.setAttribute('aria-expanded', String(open))
      if (open) this.expanded.add(def.id)
      else this.expanded.delete(def.id)
    }
    head.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('.ref-prod-actions')) return
      toggle()
    })
    head.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target === head) { e.preventDefault(); toggle() }
    })

    card.querySelector<HTMLButtonElement>('.ref-prod-btn.buyable')?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.act(def, 'buy', this.getQty(def, this.state!))
    })

    card.querySelectorAll<HTMLButtonElement>('[data-levelup]').forEach(btn => btn.addEventListener('click', (e) => {
      e.stopPropagation()
      this.act(def, 'level')
    }))

    card.querySelector<HTMLButtonElement>('[data-manager-panel]')?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.openDetail(def, 'manager')
    })

    card.querySelector<HTMLButtonElement>('[data-early-unlock]')?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.confirmEarlyUnlock(def)
    })
    card.querySelector<HTMLButtonElement>('[data-open-franchise]')?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.openDetail(def, 'franchise')
    })
    card.querySelector<HTMLButtonElement>('[data-open-detail]')?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.openDetail(def)
    })

    card.querySelector<HTMLButtonElement>('[data-modernize]')?.addEventListener('click', (e) => {
      e.stopPropagation()
      if (!this.gate(`modern:${def.id}`)) return
      const ok = this.state?.modernizeProducer(def.id)
      if (ok) {
        refToast(`🔧 ${fmt('firms_toast_modernized_fmt', { name: producerName(def) })}`, 'ok')
        this.refreshProducerCards()
      } else {
        refToast(i18n.t('firms_toast_modernize_failed'), 'err')
      }
    })

    return card
  }

  private openDetail(def: ProducerDef, initialPanel?: 'manager' | 'franchise'): void {
    const s2 = this.state
    if (!s2) return
    this.onOpenFirm?.(this.producerToFirmData(def, s2), {
      state: s2,
      producerId: def.id,
      rebuild: () => this.producerToFirmData(def, s2),
      ...(initialPanel ? { initialPanel } : {}),
    })
  }

  /** Kompakt ekonomi satırı: net kâr/menajer maaşı (owned>0). Geri dönüş/amorti metni kaldırıldı. */
  private economyLineHtml(owned: number, breakdown?: FirmEconomyBreakdown): string {
    const parts: string[] = []
    if (owned > 0) {
      const netProfit = breakdown?.netProfit ?? 0
      const netCls = netProfit > 0 ? 'pos' : netProfit < 0 ? 'neg' : ''
      parts.push(`<span class="ref-prod-econ-item ${netCls}">${i18n.t('eco_net_profit')}: ${fmtMoney(Math.round(netProfit))}</span>`)
      const managerSalary = breakdown?.managerSalary ?? 0
      if (managerSalary > 0) {
        parts.push(`<span class="ref-prod-econ-item neg">${i18n.t('eco_manager_salary')}: -${fmtMoney(Math.round(managerSalary))}</span>`)
      }
    }
    return parts.join('')
  }

  /** Maks. 2 yatırım etiketi — CompanyEconomy.ts'in assignLabels() çıktısı aynen okunur. */
  private labelsHtml(breakdown?: FirmEconomyBreakdown): string {
    const labels = breakdown?.labels ?? []
    if (!labels.length) return ''
    return labels.map(l => `<span class="ref-prod-label-chip ref-prod-label-chip--${l}">${this.labelText(l)}</span>`).join('')
  }

  private labelText(label: InvestmentLabel): string {
    switch (label) {
      case 'fastest_payback': return i18n.t('firm_label_fastest_payback')
      case 'best_net': return i18n.t('firm_label_best_net')
      case 'affordable': return i18n.t('firm_label_affordable')
      case 'long_term': return i18n.t('firm_label_long_term')
      case 'low_reserve': return i18n.t('firm_label_low_reserve')
      case 'inefficient': return i18n.t('firm_label_inefficient')
      case 'risk_manager': return i18n.t('firm_label_risk_manager')
      default: return ''
    }
  }

  /** Kart tam yeniden kurulmadan ekonomi satırı + etiketleri günceller (global etiketler için gerekli). */
  private syncEconomyRow(card: HTMLElement, def: ProducerDef, s: GameState, breakdown?: FirmEconomyBreakdown): void {
    const econEl = card.querySelector<HTMLElement>('.ref-prod-econ-line')
    const labelsEl = card.querySelector<HTMLElement>('.ref-prod-labels')
    if (!econEl || !labelsEl) return
    const owned = s.producers[def.id] ?? 0
    const unlocked = isProducerUnlocked(def, s.totalEarned, s.forcedUnlocks, s.ipoCount)
    const econ = unlocked ? this.economyLineHtml(owned, breakdown) : ''
    const labels = unlocked ? this.labelsHtml(breakdown) : ''
    if (econEl.innerHTML !== econ) econEl.innerHTML = econ
    if (labelsEl.innerHTML !== labels) labelsEl.innerHTML = labels
  }

  /** Sayfa-satır imzası: görünür yapıyı değiştiren her şey (para değil, yalnız eşik geçişleri). */
  private rowSignature(def: ProducerDef, s: GameState, ctx: RowCtx): string {
    const owned    = s.producers[def.id] ?? 0
    const unlocked = isProducerUnlocked(def, s.totalEarned, s.forcedUnlocks, s.ipoCount)
    const qty      = this.getQty(def, s)
    const cost     = s.producerCostFor(def, owned, Math.max(1, qty))
    const canBuy   = unlocked && !ctx.purchaseLocked && !this.politicsBlocked(def, s) && qty > 0 && s.money >= cost
    const income   = owned > 0 ? Math.round(s.producerIncome(def)) : 0
    const early    = !unlocked && this.canEarlyUnlock(def, s) ? (s.money >= earlyUnlockCost(def) ? 'E' : 'e') : '-'
    const fr       = owned > 0 && s.canOpenFranchise(def.id) ? 1 : 0
    const pol      = this.politicsBlocked(def, s) ? 1 : 0
    const mgr      = s.firmAssignedManager(def.id) ?? (hasManager(s.managers, def.id) ? 'generic' : 'none')
    const mod      = s.producerModernized[def.id] ? 1 : 0
    const lv       = owned > 0 ? s.firmLevelUpStatus(def) : null
    const best     = ctx.best && ctx.best.affordable && ctx.best.def.id === def.id ? 1 : 0
    return `${owned}|${unlocked ? 1 : 0}|${canBuy ? 1 : 0}|${cost}|${qty}|${income}|${mgr}|${mod}|${this.buyMode}|${ctx.purchaseLocked ? 1 : 0}|${lv ? `${lv.level}:${lv.canLevelUp ? 1 : 0}:${lv.cost}` : '-'}|${best}|${early}|${fr}|${pol}|${s.ipoCount > 0 && owned > 0 && !mod ? (s.money >= modernizeCost(def, owned) ? 1 : 0) : '-'}`
  }

  /**
   * İmza tabanlı diff — yalnız durumu değişen satırı yeniden çizer (açık/kapalı durumu `expanded`
   * kümesinden korunur). İmzası değişmeyen satırlarda yalnız ilerleme çubuğu/ETA/ekonomi satırı
   * hafifçe senkronlanır. Snapshot BİR KEZ alınır.
   */
  private refreshAll(): void { this.refreshProducerCards() }

  private refreshProducerCards(): void {
    if (!this.state || !this.producerCardsContainer) return
    const s = this.state
    const snapshot = s.companyEconomySnapshot()
    this.economyMap = new Map(snapshot.firmBreakdowns.map(b => [b.producerId, b]))
    const ctx = this.makeCtx(s)
    this.applyBest(ctx.best, s)
    for (const [id, existing] of Array.from(this.producerCards)) {
      const def = PRODUCERS_BY_ID.get(id)
      if (!def) continue
      const sig = this.rowSignature(def, s, ctx)
      const breakdown = this.economyMap.get(def.id)
      if (sig === this.cardSignatures.get(def.id)) {
        this.syncEconomyRow(existing, def, s, breakdown)
        this.syncAfford(existing, s, ctx.perDay)
        continue
      }
      this.cardSignatures.set(def.id, sig)
      const newCard = this.buildOneProducerCard(def, s, breakdown, ctx)
      newCard.style.display = existing.style.display
      existing.replaceWith(newCard)
      this.producerCards.set(def.id, newCard)
    }
    this.reorderSmart(s)
    this.updateLockBanner()
  }

  /**
   * 'Önerilen' sırada satırlar yeniden dizilir (alınabilir olanlar öne) — ama yalnız oyuncu
   * listeye dokunmuyor/kaydırmıyorsa ve hiçbir satır açık değilse; aksi halde liste parmağın altından kaymaz.
   */
  private reorderSmart(s: GameState): void {
    if (this.sortMode !== 'smart') return
    if (this.expanded.size > 0) return
    if (performance.now() - this.lastInteract < 1500) return
    const want = this.sortedProducers(s).map(d => d.id)
    const have = Array.from(this.producerCardsContainer.children).map(c => (c as HTMLElement).dataset.id)
    if (want.length === have.length && want.every((id, i) => id === have[i])) return
    for (const id of want) {
      const el = this.producerCards.get(id)
      if (el) this.producerCardsContainer.appendChild(el)
    }
  }

  /** Firma-alımı kilidi ilerleme bandını günceller (kilit kalkınca gizlenir). */
  private updateLockBanner(): void {
    if (!this.lockBannerEl || !this.state) return
    const st = this.state.firmsPurchaseLockStatus()
    if (!st.locked) {
      if (this.lockBannerEl.style.display !== 'none') { this.lockBannerEl.style.display = 'none'; this.lockBannerEl.innerHTML = '' }
      this.lockSig = ''
      return
    }
    const sig = `${st.jobSelected ? 1 : 0}|${st.actions}|${st.income}`
    if (sig === this.lockSig) return
    this.lockSig = sig
    this.lockBannerEl.style.display = ''
    const pct = Math.round(100 * Math.min(1, Math.max(st.jobSelected ? Math.min(1, st.actions / st.actionsNeeded) : 0, st.income / st.incomeNeeded)))
    this.lockBannerEl.innerHTML = `
      <div class="ref-firms-lock-banner__row">
        <div class="ref-firms-lock-banner__text">
          <div class="ref-firms-lock-banner__title">🔒 ${i18n.t('firms_lock_btn')}</div>
          <div class="ref-firms-lock-banner__msg">${i18n.t('firms_lock_banner_need_job')}</div>
        </div>
        <button class="ref-firms-lock-banner__cta" type="button" data-go-career>${i18n.t('firms_lock_cta')}</button>
      </div>
      <div class="ref-firms-lock-banner__bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
      <div class="ref-firms-lock-banner__progress">${fmt('firms_lock_progress2_fmt', {
        actions: String(st.actions), needActions: String(st.actionsNeeded),
        income: fmtMoneyTrim(st.income), needIncome: fmtMoneyTrim(st.incomeNeeded),
      })}</div>`
  }

  // ── Mock (saf önizleme, state yok) ───────────────────────────────────
  private buildMockSection(): HTMLElement {
    const wrap = document.createElement('div')
    const data = (this.firms && this.firms.length) ? this.firms : MOCK_FIRMS

    const note = document.createElement('div')
    note.className = 'ref-preview-note ref-firms-note'
    note.textContent = `🔒 ${i18n.t('firms_preview_note')}`
    wrap.appendChild(note)

    wrap.appendChild(this.buildCatTabs())

    const summary = document.createElement('div')
    summary.className = 'ref-summary-strip'
    const totalIncome = data.reduce((a, f) => a + f.income, 0)
    summary.innerHTML = `
      <span class="ref-summary-count">${fmt('firms_mock_count_fmt', { count: String(data.length) })}</span>
      <span class="ref-summary-total">${fmt('firms_mock_total_fmt', { total: fmtMoney(totalIncome) })}</span>`
    wrap.appendChild(summary)

    this.cardsContainer = document.createElement('div')
    this.cardsContainer.className = 'ref-cards-list'
    wrap.appendChild(this.cardsContainer)

    for (const firm of data) {
      const card = new RefCard(firm)
      this.cardEls.set(firm.id, card)
      card.el.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('.ref-btn, .ref-firm-menu')) return
        this.onOpenFirm?.(firm)
      })
      this.cardsContainer.appendChild(card.el)
    }
    return wrap
  }

  private buildCatTabs(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'ref-cat-tabs'
    for (const cat of CATEGORIES) {
      const btn = document.createElement('button')
      btn.className = 'ref-cat-tab' + (cat.id === 'tumu' ? ' active' : '')
      const catLabel = requiredDomainText(cat.labelKey)
      btn.innerHTML = cat.icon ? `<span class="tab-ico">${cat.icon}</span>${catLabel}` : catLabel
      btn.addEventListener('click', () => this.setCategory(cat.id))
      this.catBtns.set(cat.id, btn)
      wrap.appendChild(btn)
    }
    return wrap
  }

  private setCategory(id: CategoryKey): void {
    this.activeCategory = id
    this.catBtns.forEach((btn, key) => btn.classList.toggle('active', key === id))
    for (const [, card] of this.cardEls) {
      const match = this.activeCategory === 'tumu' || card.data.sector === this.activeCategory
      card.el.style.display = match ? '' : 'none'
    }
  }

  // ── İmparatorluk Yatırımları (canlı — Büyüt aktif) ───────────────────
  private buildEmpireSection(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'ref-empire-inv'

    const note = document.createElement('div')
    note.className = 'ref-preview-note' + (this.state ? ' live-mode' : '')
    note.textContent = this.state
      ? `👑 ${i18n.t('firms_empire_live_note')}`
      : `🔒 ${i18n.t('firms_preview_note')}`
    wrap.appendChild(note)

    const tabBar = document.createElement('div')
    tabBar.className = 'ref-empire-tabs'
    const content = document.createElement('div')
    content.className = 'ref-empire-inv-content'
    this.empireContent = content
    for (const tab of EMPIRE_TABS) {
      const btn = document.createElement('button')
      btn.className = 'ref-empire-tab' + (tab.id === this.activeEmpireTab ? ' active' : '')
      btn.innerHTML = `<span>${tab.icon}</span><span>${requiredDomainText(tab.labelKey)}</span>`
      btn.addEventListener('click', () => this.switchEmpireTab(tab.id, tabBar, content))
      tabBar.appendChild(btn)
    }
    wrap.appendChild(tabBar)
    wrap.appendChild(content)
    wrap.addEventListener('click', (e) => {
      const career = (e.target as HTMLElement).closest<HTMLElement>('[data-go-career]')
      if (career) career.dispatchEvent(new CustomEvent('ref-nav', { bubbles: true, detail: { tab: 'career' } }))
      const bm = (e.target as HTMLElement).closest<HTMLElement>('[data-buy-mode]')
      if (bm) this.setBuyMode(bm.dataset.buyMode!)
    })
    this.renderEmpireTab(this.activeEmpireTab, content)
    return wrap
  }

  private switchEmpireTab(id: EmpireTab, tabBar: HTMLElement, content: HTMLElement): void {
    this.activeEmpireTab = id
    tabBar.querySelectorAll<HTMLButtonElement>('.ref-empire-tab').forEach((btn, i) => {
      btn.classList.toggle('active', EMPIRE_TABS[i]?.id === id)
    })
    this.renderEmpireTab(id, content)
  }

  /** Empire sekmesi: normal satırlarla AYNI kart (genişlet, seviye, yönetici, modernize, ayrıntı, erken aç). */
  private renderEmpireTab(id: EmpireTab, content: HTMLElement): void {
    // Önceki sekmenin kartlarını kayıttan düş
    for (const [cid, el] of Array.from(this.producerCards)) {
      if (!NORMAL_PRODUCERS.some(p => p.id === cid)) { this.producerCards.delete(cid); this.cardSignatures.delete(cid); void el }
    }
    content.innerHTML = ''
    const list = PRODUCERS.filter(EMPIRE_PRODUCER_FILTER[id]).sort((a, b) => a.tier - b.tier || a.unlockAt - b.unlockAt)
    if (!list.length) {
      content.innerHTML = `<div class="ref-empire-empty">${i18n.t('firms_empire_empty')}</div>`
      return
    }
    const s = this.state
    if (!s) return
    content.appendChild(this.makeBuyModeRow())
    const snapshot = s.companyEconomySnapshot()
    this.economyMap = new Map(snapshot.firmBreakdowns.map(b => [b.producerId, b]))
    const ctx = this.makeCtx(s)
    const grid = document.createElement('div')
    grid.className = 'ref-prod-list ref-empire-cards'
    for (const def of list) {
      const card = this.buildOneProducerCard(def, s, this.economyMap.get(def.id), ctx)
      this.cardSignatures.set(def.id, this.rowSignature(def, s, ctx))
      this.producerCards.set(def.id, card)
      grid.appendChild(card)
    }
    content.appendChild(grid)
  }

  private scrollEl: Element | null = null
  /** Kaydırma sırasında 'Önerilen' sıra yeniden dizilmesin diye .ref-body kaydırmasını izler. */
  private hookScroll(): void {
    const sc = this.el.closest('.ref-body')
    if (!sc || sc === this.scrollEl) return
    this.scrollEl = sc
    sc.addEventListener('scroll', () => { this.lastInteract = performance.now() }, { passive: true })
  }

  /** RefApp tek aboneliğinden çağrılır: KPI + kart durumlarını canlı tazeler (DOM yeniden kurmadan). */
  refresh(state: GameState): void {
    this.state = state
    this.hookScroll()
    this.refreshProducerCards()
  }
}
