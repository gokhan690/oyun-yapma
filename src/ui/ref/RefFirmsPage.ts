import { RefKpiStrip }  from './RefKpiStrip'
import { RefCard, type FirmData } from './RefCard'
import { artImg } from './refArt'
import { fmtMoney, fmtMoneyExact, fmtMoneyTrim, refToast, buyNeedsConfirm, ownedFirmCounts, dailyNetIncomeOf } from './refShared'
import { i18n, fmt, requiredDomainText } from '../../i18n'
import type { RefPage } from './RefApp'
import type { GameState } from '../../game/GameState'
import { PRODUCERS, isProducerUnlocked, producerName, producerDesc, earlyUnlockCost, FIRM_MAXED_INCOME_BONUS, type ProducerDef } from '../../game/Economy'
import { reputationPoliticsBlocked } from '../../game/Reputation'
import { openConfirmSheet } from './RefFirmDetailPage'
import { FIRM_MAX_LEVEL, firmLevelIncomeMult, isFirmMaxLevel } from '../../game/FirmLevels'
import { hasManager } from '../../game/Managers'
import { bestPurchaseMove, isEmpireProducer } from '../../game/NextBestAction'
import { namedManagerDef, managerDisplayName } from '../../game/NamedManagers'
import { openManagersSheet } from './RefManagersSheet'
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
const PRODUCERS_INDEX = new Map(PRODUCERS.map((p, i) => [p.id, i]))
const PRODUCERS_BY_ID = new Map(PRODUCERS.map(p => [p.id, p]))
/** Deterministik tie-break: 1) tier artan, 2) orijinal PRODUCERS dizisindeki index. */
function tieBreak(a: ProducerDef, b: ProducerDef): number {
  return (a.tier - b.tier) || ((PRODUCERS_INDEX.get(a.id) ?? 0) - (PRODUCERS_INDEX.get(b.id) ?? 0))
}

/* ── Bölümler: Sahip olduklarım / Alınabilir / Kilitli ───────────────────── */
type Bucket = 'owned' | 'available' | 'locked'
const BUCKETS: Bucket[] = ['owned', 'available', 'locked']
type Scope = 'normal' | 'empire'

/** Bir satırın refresh başına hesaplanan görünümü (saf veri; DOM'a yalnız farkı yazılır). */
interface RowView {
  bucket: Bucket
  mode: string                  // data-mode: owned | maxed | buy | cash | locked | career | politics
  chip: string
  chipKind: string
  lv: string
  lvMax: boolean
  inc: string
  incTone: string
  meter: string                 // '' = gizli
  meterPct: number | null       // null = çubuk yok
  meterTone: string
  buyKind: 'none' | 'buy' | 'nocash' | 'early' | 'early-nocash'
  buyTop: string
  buyPrice: string
  maxTxt: string                // primary yerine düz metin (MAKS, kariyer kilidi, en iyi hamle…)
  secKind: 'expand' | 'level' | 'levelOff'
  secTxt: string
  att: string
  best: boolean
  cash: boolean
  /** Menajer çipi: '' = yok; aksi halde emoji + ad baş harfi (a11y adı mgrName). */
  mgr: string
  mgrName: string
}

interface RowParts {
  card: HTMLElement
  head: HTMLElement
  emoji: HTMLElement
  name: HTMLElement
  best: HTMLElement
  chip: HTMLElement
  mgr: HTMLElement
  lv: HTMLElement
  inc: HTMLElement
  meter: HTMLElement
  bar: HTMLElement
  fill: HTMLElement
  meterTxt: HTMLElement
  actions: HTMLElement
  buy: HTMLButtonElement
  buyTop: HTMLElement
  buyPrice: HTMLElement
  maxTxt: HTMLElement
  sec: HTMLButtonElement
  details: HTMLElement
}

interface Row {
  def: ProducerDef
  p: RowParts
  bucket: Bucket | null
  owned: number | undefined
  sig: string
  open: boolean
  detailsHtml: string
}

interface Section {
  bucket: Bucket
  el: HTMLElement
  count: HTMLElement
  sub: HTMLElement
  list: HTMLElement
  empty: HTMLElement
  emptyText: HTMLElement
  clear: HTMLButtonElement
  chev: HTMLElement | null
  open: boolean
}

interface Group {
  scope: Scope
  root: HTMLElement
  msg: HTMLElement
  sections: Record<Bucket, Section>
  defs: ProducerDef[]
  rows: Map<string, Row>
  primed: boolean
}

/** Tek bir refresh boyunca paylaşılan bağlam. */
interface Ctx { perDay: number; purchaseLocked: boolean; best: BestPick | null }
interface BestPick { kind: 'buy' | 'level'; def: ProducerDef; cost: number; gain: number; payback: number; affordable: boolean; eta: number; level: number }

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
/** Özet başlığındaki değer alanları (units: sahip olunan türlerin altındaki birim sayısı). */
type SummaryKey = 'types' | 'units' | 'income' | 'maxed'

/* ── DOM yardımcıları: yalnız değişen değer yazılır ─────────────────────── */
function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text
}
function setHidden(el: HTMLElement, hidden: boolean): void {
  if (el.hidden !== hidden) el.hidden = hidden
}
function setAttr(el: HTMLElement, name: string, value: string): void {
  if (value === '') { if (el.hasAttribute(name)) el.removeAttribute(name) }
  else if (el.getAttribute(name) !== value) el.setAttribute(name, value)
}
/** Kısa, tek seferlik hareketler (≤400ms, sonsuz yok). Web Animations: zorlanmış düzen (reflow) yok. */
type MotionKind = 'pop' | 'rise' | 'tick' | 'celebrate' | 'unlock'
const MOTION: Record<MotionKind, Keyframe[]> = {
  pop: [{ transform: 'scale(0.98)' }, { transform: 'scale(1.015)', offset: 0.55 }, { transform: 'scale(1)' }],
  rise: [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
  tick: [{ opacity: 0.35, transform: 'translateY(-3px)' }, { opacity: 1, transform: 'none' }],
  celebrate: [
    { boxShadow: '0 0 0 0 color-mix(in srgb, var(--r-gold-brd) 80%, transparent)' },
    { boxShadow: '0 0 0 12px color-mix(in srgb, var(--r-gold-brd) 0%, transparent)' },
  ],
  unlock: [
    { boxShadow: '0 0 0 3px color-mix(in srgb, var(--r-accent) 55%, transparent)' },
    { boxShadow: '0 0 0 0 color-mix(in srgb, var(--r-accent) 0%, transparent)' },
  ],
}
const MOTION_MS: Record<MotionKind, number> = { pop: 260, rise: 260, tick: 240, celebrate: 400, unlock: 400 }
function playOnce(el: HTMLElement, kind: MotionKind): void {
  // Azaltılmış hareket: uygulamanın kendi sınıfı ya da cihaz tercihi → hiçbir animasyon yok.
  if (document.documentElement.classList.contains('reduced-motion')) return
  if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return
  if (typeof el.animate !== 'function') return
  el.animate(MOTION[kind], { duration: MOTION_MS[kind], easing: 'ease-out' })
}
/** Bir elemanı oluşturur (class + isteğe bağlı HTML). */
function mk<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  if (cls) el.className = cls
  if (html) el.innerHTML = html
  return el
}

export class RefFirmsPage implements RefPage {
  readonly el: HTMLElement
  get title() { return i18n.t('ref_firms_title') }

  onOpenFirm?: (firm: FirmData, live?: { state: GameState; producerId: string; rebuild?: () => FirmData; initialPanel?: 'manager' | 'franchise' }) => void

  private activeCategory: CategoryKey = 'tumu'
  private cardEls = new Map<string, RefCard>()
  private cardsContainer!: HTMLElement
  private catBtns = new Map<CategoryKey, HTMLButtonElement>()

  private activeEmpireTab: EmpireTab = 'futbol'
  private empireTabBtns: HTMLButtonElement[] = []
  private empireContent?: HTMLElement
  private mainTab: MainTab = 'normal'

  // Canlı firma listesi
  private normalGroup?: Group
  private empireGroup?: Group
  private summaryVals: Record<SummaryKey, HTMLElement> & { incomeSub: HTMLElement } | null = null
  private lastSummary: Record<string, string> = {}
  private lockBannerEl?: HTMLElement
  private lockSig = ''
  private bestEl?: HTMLElement
  private bestSig = ''
  private filterToggleEl?: HTMLButtonElement
  private filterPanelEl?: HTMLElement
  /** Açık satırlar — yeniden çizimlerde ve bölüm değişimlerinde korunur. */
  private expanded = new Set<string>()
  private lastInteract = 0
  private forceReorder = false
  private incomeById = new Map<string, number>()
  private costNextById = new Map<string, number>()
  private ctx: Ctx = { perDay: 0, purchaseLocked: true, best: null }
  private economyMap = new Map<string, FirmEconomyBreakdown>()
  private maxedQueue = new Set<string>()
  /** Bir alım işlemi sürerken (act) gelen 'maksimum' bildirimleri: tek bildirim olarak gösterilir. */
  private actDepth = 0
  private maxedMsgs: string[] = []
  private evState?: GameState
  private evUnsub?: () => void

  // Ana kontroller (paylaşılan)
  private buyMode: 1 | 10 | 100 | 'max' = 1
  private tierFilter: 'tumu' | 'small' | 'medium' | 'large' = 'tumu'
  private tierFilterRow?: HTMLElement
  private sortMode: SortMode = 'smart'
  private sortRow?: HTMLElement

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
    if (!this.state) {
      this.el.appendChild(this.buildKpi())
      this.el.appendChild(this.buildMainTabs())
      const normal = mk('div', 'ref-firms-tab-content')
      normal.dataset.tab = 'normal'
      normal.appendChild(this.buildMockSection())
      this.el.appendChild(normal)
      const empire = mk('div', 'ref-firms-tab-content')
      empire.dataset.tab = 'empire'
      empire.style.display = 'none'
      empire.appendChild(this.buildEmpireSection())
      this.el.appendChild(empire)
      this.el.addEventListener('click', (e) => this.onClick(e))
      return
    }

    this.el.appendChild(this.buildSummary())
    this.el.appendChild(this.buildMainTabs())
    const controls = this.buildControls()
    this.el.appendChild(controls)
    this.lockBannerEl = mk('div', 'ref-firms-lock-banner')
    this.el.appendChild(this.lockBannerEl)
    this.bestEl = mk('div', 'ref-best-buy')
    this.bestEl.hidden = true
    this.el.appendChild(this.bestEl)

    const normal = mk('div', 'ref-firms-tab-content ref-live-biz')
    normal.dataset.tab = 'normal'
    this.normalGroup = this.buildGroup('normal')
    this.normalGroup.defs = this.groupDefs('normal')
    normal.appendChild(this.normalGroup.root)
    this.el.appendChild(normal)

    const empire = mk('div', 'ref-firms-tab-content')
    empire.dataset.tab = 'empire'
    empire.style.display = 'none'
    empire.appendChild(this.buildEmpireSection())
    this.el.appendChild(empire)

    this.el.addEventListener('click', (e) => this.onClick(e))
    const touch = () => { this.lastInteract = performance.now() }
    for (const ev of ['pointerdown', 'touchstart', 'touchmove', 'wheel'] as const) {
      this.el.addEventListener(ev, touch, { passive: true })
    }
  }

  // ── KPI (yalnız mock) ───────────────────────────────────────────────
  private buildKpi(): HTMLElement {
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

  // ── Özet başlığı: sahip olunan firma, birim, günlük gelir, maksimum ───────
  private buildSummary(): HTMLElement {
    const wrap = mk('section', 'ref-firms-sum')
    wrap.setAttribute('aria-label', i18n.t('firms_owned_title'))
    const tile = (lbl: string, key: string) => {
      const t = mk('div', `ref-firms-sum__tile ref-firms-sum__tile--${key}`)
      t.appendChild(mk('span', 'ref-firms-sum__lbl', lbl))
      const val = mk('b', 'ref-firms-sum__val')
      t.appendChild(val)
      const sub = mk('small', 'ref-firms-sum__sub')
      t.appendChild(sub)
      wrap.appendChild(t)
      return { val, sub }
    }
    const types = tile(i18n.t('firms_sum_owned'), 'types')
    const income = tile(i18n.t('firms_sum_income'), 'income')
    const maxed = tile(i18n.t('firms_sum_max'), 'maxed')
    this.summaryVals = { types: types.val, units: types.sub, income: income.val, incomeSub: income.sub, maxed: maxed.val }
    const mgrBtn = mk('button', 'ref-firms-sum__mgr') as HTMLButtonElement
    mgrBtn.type = 'button'
    mgrBtn.setAttribute('aria-label', i18n.t('mgr2_firms_btn_aria'))
    mgrBtn.addEventListener('click', () => this.openRoster())
    this.mgrBtn = mgrBtn
    wrap.appendChild(mgrBtn)
    return wrap
  }

  private mgrBtn: HTMLButtonElement | null = null

  /** Menajer kadrosu (alt sayfa). `focusManagerId` verilirse doğrudan o menajerin firma seçimi açılır. */
  private openRoster(focusManagerId?: string): void {
    const s = this.state
    if (!s) return
    openManagersSheet({
      state: s,
      focusManagerId,
      openFirm: (id) => { const d = PRODUCERS_BY_ID.get(id); if (d) this.openDetail(d) },
    })
  }

  private paintSummary(s: GameState): void {
    if (this.mgrBtn) {
      const t = s.managerTotals()
      const sub = t.hired > 0 ? fmt('mgr2_firms_btn_sub_fmt', { working: String(t.working), idle: String(t.idle) }) : i18n.t('mgr2_firms_btn_none')
      const html = `<span>👔 ${i18n.t('mgr2_firms_btn')}</span><small>${sub}</small>`
      if (this.mgrBtn.innerHTML !== html) this.mgrBtn.innerHTML = html
    }
    if (!this.summaryVals) return
    // Firma / birim sayısı: Ana Sayfa ile AYNI tanım (refShared.ownedFirmCounts → tüm sahip olunan firmalar).
    const { firms: types, units } = ownedFirmCounts(s)
    let income = 0, maxed = 0
    for (const def of PRODUCERS) {
      if ((s.producers[def.id] ?? 0) > 0) income += this.incomeById.get(def.id) ?? 0
      if (s.isProducerMaxed(def.id)) maxed++
    }
    const want: Record<SummaryKey | 'incomeSub', string> = {
      types: String(types),
      units: fmt('firms_units_fmt', { n: String(units) }),
      income: fmtMoney(Math.round(income)),
      incomeSub: `/${i18n.t('time_day')}`,
      // Sahip olunan firmalardan kaçı birim limitinde (payda = sahip olunan firma sayısı; "/138" tüm oyun firmasıydı, okunmuyordu).
      maxed: types > 0 ? `${maxed} / ${types}` : '—',
    }
    const v = this.summaryVals
    for (const k of Object.keys(want) as (keyof typeof want)[]) {
      const el = v[k]
      const text = want[k]
      if (this.lastSummary[k] !== undefined && this.lastSummary[k] !== text) playOnce(el, 'tick')
      this.lastSummary[k] = text
      setText(el, text)
    }
  }

  // ── Ana sekmeler ─────────────────────────────────────────────────────
  private buildMainTabs(): HTMLElement {
    const wrap = mk('div', 'ref-main-tabs')
    const tabs: { id: MainTab; label: string; icon: string }[] = [
      { id: 'normal', label: i18n.t('ref_firms_tab_normal'), icon: '🏪' },
      { id: 'empire', label: i18n.t('ref_firms_tab_empire'), icon: '👑' },
    ]
    for (const tab of tabs) {
      const btn = mk('button', 'ref-main-tab' + (tab.id === 'normal' ? ' active' : ''), `<span>${tab.icon}</span><span>${tab.label}</span>`)
      btn.dataset.tab = tab.id
      btn.type = 'button'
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
    if (def && kind === 'detail' && this.state && (this.state.producers[def.id] ?? 0) > 0) { this.openDetail(def); return }
    if (kind === 'roster') { this.openRoster(id && namedManagerDef(id) ? id : undefined); return }
    this.el.closest('.ref-body')?.scrollTo({ top: 0 })
  }

  /** Koçun işaret ettiği firma satırına kaydır (süzgeç/kilit gizliyorsa aç) ve kısa süre vurgula. */
  private focusRow(id: string): void {
    const def = PRODUCERS_BY_ID.get(id)
    if (!def || !this.normalGroup) return
    if (!this.tierVisible(def)) {
      this.tierFilter = 'tumu'
      this.tierFilterRow?.querySelectorAll('.ref-tier-btn').forEach(b => b.classList.toggle('active', (b as HTMLElement).dataset.tierFilter === 'tumu'))
      this.updateFilterSummary()
    }
    const sec = this.normalGroup.sections.locked
    if (this.bucketOf(def, this.state!) === 'locked' && !sec.open) {
      sec.open = true
      this.setLockedOpen(sec)
    }
    this.forceReorder = true
    this.refreshAll()
    const go = () => {
      const row = this.normalGroup?.rows.get(id)
      if (!row || !row.p.card.isConnected) return
      row.p.card.scrollIntoView({ block: 'center' })
      row.p.card.classList.add('ref-prod-card--focus')
      window.setTimeout(() => row.p.card.classList.remove('ref-prod-card--focus'), 1800)
    }
    requestAnimationFrame(() => requestAnimationFrame(go))
  }

  private switchMainTab(id: MainTab): void {
    this.mainTab = id
    this.el.querySelectorAll<HTMLButtonElement>('.ref-main-tab').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === id)
    })
    this.el.querySelectorAll<HTMLElement>('.ref-firms-tab-content').forEach(sec => {
      sec.style.display = (sec.dataset.tab === id) ? '' : 'none'
    })
    if (this.state) this.refreshAll()
  }

  // ── Kontroller: adet seçici + filtre/sıralama (iki sekmede ortak, tek kopya) ──
  private buildControls(): HTMLElement {
    const controls = mk('div', 'ref-firms-controls')
    const bar = mk('div', 'ref-firms-ctrl-bar')

    bar.appendChild(this.makeBuyModeRow())

    this.filterToggleEl = mk('button')
    this.filterToggleEl.type = 'button'
    this.filterToggleEl.className = 'ref-filter-toggle'
    this.filterToggleEl.setAttribute('aria-expanded', 'false')
    this.filterToggleEl.dataset.filterToggle = '1'
    bar.appendChild(this.filterToggleEl)
    controls.appendChild(bar)

    this.filterPanelEl = mk('div', 'ref-filter-panel')
    this.filterPanelEl.hidden = true

    this.tierFilterRow = mk('div', 'ref-tier-filter-row')
    this.tierFilterRow.innerHTML = `
      <span class="ref-tier-lbl">${i18n.t('firms_stat_tier')}</span>
      <button class="ref-tier-btn" data-tier-filter="tumu" type="button">${i18n.t('firms_tier_all')}</button>
      <button class="ref-tier-btn" data-tier-filter="small" type="button">T1–3</button>
      <button class="ref-tier-btn" data-tier-filter="medium" type="button">T4–6</button>
      <button class="ref-tier-btn" data-tier-filter="large" type="button">T7+</button>`
    this.tierFilterRow.querySelectorAll('.ref-tier-btn').forEach(b => {
      b.classList.toggle('active', (b as HTMLElement).dataset.tierFilter === this.tierFilter)
    })
    this.filterPanelEl.appendChild(this.tierFilterRow)

    this.sortRow = mk('div', 'ref-sort-row')
    this.sortRow.innerHTML = `
      <span class="ref-sort-lbl">${i18n.t('firms_sort_label')}</span>
      <div class="ref-sort-scroll">${this.buildSortRowHtml()}</div>`
    this.filterPanelEl.appendChild(this.sortRow)
    controls.appendChild(this.filterPanelEl)
    this.updateFilterSummary()
    return controls
  }

  private makeBuyModeRow(): HTMLElement {
    const row = mk('div', 'ref-buy-mode-row')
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
    this.refreshAll()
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

  private buildSortRowHtml(): string {
    return SORT_MODES.map(id =>
      `<button class="ref-sort-btn${id === this.sortMode ? ' active' : ''}" data-sort="${id}" type="button">${requiredDomainText(SORT_LABEL_KEY[id])}</button>`,
    ).join('')
  }

  /** localStorage'daki sıralama tercihini okur; geçersiz/yok → 'smart'. Save şemasına dokunmaz. */
  private loadSortMode(): void {
    let raw: string | null = null
    try { raw = localStorage.getItem(FIRM_SORT_STORAGE_KEY) } catch { /* özel pencere */ }
    this.sortMode = (raw && (SORT_MODES as readonly string[]).includes(raw)) ? (raw as SortMode) : 'smart'
  }

  private tierVisible(def: ProducerDef): boolean {
    const tier = def.tier
    return this.tierFilter === 'tumu'
      || (this.tierFilter === 'small'  && tier <= 3)
      || (this.tierFilter === 'medium' && tier >= 4 && tier <= 6)
      || (this.tierFilter === 'large'  && tier >= 7)
  }

  // ── Grup (Normal / İmparatorluk): üç bölüm + satırlar ───────────────────
  private buildGroup(scope: Scope): Group {
    const root = mk('div', 'ref-firms-group')
    root.dataset.scope = scope
    const msg = mk('div', 'ref-firms-sec__empty')
    msg.hidden = true
    root.appendChild(msg)
    const sections = {} as Record<Bucket, Section>
    for (const b of BUCKETS) {
      const el = mk('section', `ref-firms-sec ref-firms-sec--${b}`)
      el.dataset.bucket = b
      const title = b === 'owned' ? i18n.t('firms_owned_title') : b === 'available' ? i18n.t('firms_section_available') : i18n.t('firms_section_locked')
      const head = b === 'locked'
        ? mk('button', 'ref-firms-sec__head ref-firms-sec__head--toggle')
        : mk('div', 'ref-firms-sec__head')
      if (b === 'locked') {
        (head as HTMLButtonElement).type = 'button'
        head.dataset.sectionToggle = 'locked'
        head.setAttribute('aria-expanded', 'false')
      }
      head.appendChild(mk('h3', 'ref-firms-sec__title', title))
      const count = mk('span', 'ref-firms-sec__count', '0')
      head.appendChild(count)
      const sub = mk('span', 'ref-firms-sec__sub')
      head.appendChild(sub)
      let chev: HTMLElement | null = null
      if (b === 'locked') {
        chev = mk('span', 'ref-firms-sec__chev', '▾')
        head.appendChild(chev)
      }
      el.appendChild(head)
      const list = mk('div', 'ref-prod-list')
      list.dataset.bucket = b
      el.appendChild(list)
      const empty = mk('div', 'ref-firms-sec__empty')
      empty.hidden = true
      const emptyText = mk('span')
      empty.appendChild(emptyText)
      const clear = mk('button', 'ref-firms-sec__clear', i18n.t('firms_filter_clear'))
      clear.type = 'button'
      clear.dataset.clearFilter = '1'
      clear.hidden = true
      empty.appendChild(clear)
      el.appendChild(empty)
      if (b === 'locked') { list.hidden = true; el.hidden = true }
      sections[b] = { bucket: b, el, count, sub, list, empty, emptyText, clear, chev, open: false }
      root.appendChild(el)
    }
    return { scope, root, msg, sections, defs: [], rows: new Map(), primed: false }
  }

  private setLockedOpen(sec: Section): void {
    const head = sec.el.querySelector<HTMLElement>('[data-section-toggle]')
    head?.setAttribute('aria-expanded', String(sec.open))
    sec.list.hidden = !sec.open
    if (sec.chev) sec.chev.textContent = sec.open ? '▴' : '▾'
  }

  private groupDefs(scope: Scope): ProducerDef[] {
    if (scope === 'normal') return NORMAL_PRODUCERS
    return PRODUCERS.filter(EMPIRE_PRODUCER_FILTER[this.activeEmpireTab]).sort((a, b) => a.tier - b.tier || a.unlockAt - b.unlockAt)
  }

  private activeGroup(): Group | undefined {
    return this.mainTab === 'normal' ? this.normalGroup : this.empireGroup
  }

  private groupOf(def: ProducerDef): Group | undefined {
    if (this.normalGroup?.rows.has(def.id)) return this.normalGroup
    if (this.empireGroup?.rows.has(def.id)) return this.empireGroup
    return undefined
  }

  // ── Satır: bir kez oluşturulur, sonra yerinde güncellenir ─────────────────
  private createRow(def: ProducerDef): Row {
    const card = mk('div', 'ref-prod-card')
    card.dataset.id = def.id
    card.dataset.tier = String(def.tier)
    const main = mk('div', 'ref-prod-card__main')
    const head = mk('div', 'ref-prod-card__head')
    head.setAttribute('role', 'button')
    head.tabIndex = 0
    head.setAttribute('aria-expanded', 'false')
    // Firma ikonu (256 px PNG, ~20 KB) bir kez yazılır; satır güncellemeleri img'e dokunmaz → yeniden yükleme yok.
    const emoji = mk('span', 'ref-prod-emoji')
    emoji.innerHTML = artImg({ group: 'firmalar', id: def.id, kind: 'icon', size: 48, fallback: def.emoji })
    if (emoji.querySelector('img')) emoji.classList.add('has-art')
    const info = mk('div', 'ref-prod-info')
    const nameRow = mk('div', 'ref-prod-name')
    const name = mk('span', 'ref-prod-name__txt', producerName(def))
    const best = mk('span', 'ref-prod-best-badge', '⭐')
    best.hidden = true
    const chip = mk('span', 'ref-prod-chip')
    chip.hidden = true
    const mgr = mk('span', 'ref-prod-mgr')
    mgr.hidden = true
    nameRow.append(name, best, chip, mgr)
    const sub = mk('div', 'ref-prod-sub')
    const lv = mk('span', 'ref-prod-lv')
    lv.hidden = true
    const inc = mk('span', 'ref-prod-inc')
    sub.append(lv, inc)
    const meter = mk('div', 'ref-prod-meter')
    meter.hidden = true
    const bar = mk('span', 'ref-prod-bar')
    const fill = mk('span', 'ref-prod-bar__fill')
    bar.appendChild(fill)
    const meterTxt = mk('span', 'ref-prod-meter__txt')
    meter.append(bar, meterTxt)
    info.append(nameRow, sub, meter)
    const chev = mk('span', 'ref-prod-chev', '▾')
    chev.setAttribute('aria-hidden', 'true')
    head.append(emoji, info, chev)

    const actions = mk('div', 'ref-prod-actions')
    const buy = mk('button', 'ref-prod-btn')
    buy.type = 'button'
    buy.dataset.act = 'buy'
    buy.hidden = true
    const buyTop = mk('span', 'ref-prod-btn__top')
    const buyPrice = mk('span', 'ref-prod-btn__price')
    buy.append(buyTop, buyPrice)
    const maxTxt = mk('div', 'ref-prod-maxtxt')
    maxTxt.hidden = true
    const sec = mk('button', 'ref-prod-sec')
    sec.type = 'button'
    sec.dataset.act = 'expand'
    actions.append(buy, maxTxt, sec)

    main.append(head, actions)
    const details = mk('div', 'ref-prod-details')
    details.hidden = true
    card.append(main, details)

    const p: RowParts = { card, head, emoji, name, best, chip, mgr, lv, inc, meter, bar, fill, meterTxt, actions, buy, buyTop, buyPrice, maxTxt, sec, details }
    return { def, p, bucket: null, owned: undefined, sig: '', open: this.expanded.has(def.id), detailsHtml: '' }
  }

  /** Bir satırın bölüm/durum görünümü (refresh başına bir kez; ağır çağrılar burada). */
  private viewOf(def: ProducerDef, s: GameState, bucket: Bucket): RowView {
    const { perDay, purchaseLocked, best } = this.ctx
    const owned = s.producers[def.id] ?? 0
    const isBestHere = !!best && best.affordable && best.def.id === def.id
    const v: RowView = {
      bucket, mode: bucket, chip: '', chipKind: '', lv: '', lvMax: false, inc: '', incTone: '',
      meter: '', meterPct: null, meterTone: '', buyKind: 'none', buyTop: '', buyPrice: '', maxTxt: '',
      secKind: 'expand', secTxt: '', att: '', best: isBestHere, cash: false, mgr: '', mgrName: '',
    }

    if (bucket === 'locked') {
      const ipoLocked = s.producerIpoLocked(def)
      v.mode = 'locked'
      v.inc = ipoLocked
        ? `🔒 ${fmt('firms_lock_ipo_fmt', { n: String(def.ipoRequirement) })}`
        : `🔒 ${fmt('firms_lock_earn_fmt', { amount: fmtMoney(def.unlockAt) })}`
      v.incTone = 'lock'
      if (!ipoLocked) {
        v.meter = fmt('firms_missing_fmt', { amount: fmtMoney(Math.max(0, def.unlockAt - s.totalEarned)) })
        v.meterPct = def.unlockAt > 0 ? Math.max(0, Math.min(100, Math.floor((s.totalEarned / def.unlockAt) * 100))) : 100
        v.meterTone = 'muted'
      }
      if (this.canEarlyUnlock(def, s)) {
        const ec = earlyUnlockCost(def)
        if (s.money >= ec) { v.buyKind = 'early'; v.buyTop = i18n.t('firmx_early_btn'); v.buyPrice = fmtMoney(ec) }
        else { v.buyKind = 'early-nocash'; v.buyTop = fmt('firms_missing_fmt', { amount: fmtMoney(Math.max(0, ec - s.money)) }); v.buyPrice = `${i18n.t('firmx_early_btn')} ${fmtMoney(ec)}` }
      } else {
        v.maxTxt = '🔒'
      }
      return v
    }

    // ── Sahip olunan / alınabilir ──
    const max = s.producerMaxUnits(def.id)
    const maxed = s.isProducerMaxed(def.id)
    const polBlocked = this.politicsBlocked(def, s)
    const qty = this.qtyFor(def, s)
    const cost = s.producerCostFor(def, owned, Math.max(1, qty))
    const canBuy = !purchaseLocked && !polBlocked && !maxed && qty > 0 && s.money >= cost
    const unitIncome = this.incomeOf(def, owned, s)
    v.cash = canBuy

    if (owned > 0) {
      const mgrId = s.firmAssignedManager(def.id)
      const mgrDef = mgrId ? namedManagerDef(mgrId) : undefined
      if (mgrDef) { v.mgr = `${mgrDef.emoji} ${managerDisplayName(mgrDef).charAt(0)}`; v.mgrName = managerDisplayName(mgrDef) }
      const firmLv = s.producerLevel ? s.producerLevel(def.id) : 1
      const lvs = s.firmLevelUpStatus(def)
      const totalIncome = this.incomeById.get(def.id) ?? 0
      v.mode = maxed ? 'maxed' : 'owned'
      v.chip = maxed ? i18n.t('firms_max_pill') : i18n.t('firms_chip_owned')
      v.chipKind = maxed ? 'max' : 'owned'
      v.lv = fmt('firms_lv_fmt', { n: String(firmLv) })
      v.lvMax = isFirmMaxLevel(firmLv)
      v.inc = this.perDayText(totalIncome)
      v.incTone = 'inc'
      v.meter = maxed
        ? `${owned} / ${max} · ${fmt('firms_max_bonus_fmt', { pct: String(Math.round(s.firmMaxedBonus(def.id) * 100)) })}`
        : `${owned} / ${max}`
      v.meterPct = max > 0 ? Math.min(100, Math.round((owned / max) * 100)) : 0
      v.meterTone = maxed ? 'gold' : 'accent'

      if (maxed) {
        v.maxTxt = i18n.t('firms_max_text')
      } else if (isBestHere && best?.kind === 'buy') {
        v.maxTxt = i18n.t('firms_best_on_top')
      } else if (polBlocked) {
        v.buyKind = 'none'
        v.maxTxt = fmt('firmx_politics_rep', { min: String(this.politicsMinRep()) })
      } else if (canBuy) {
        v.buyKind = 'buy'
        v.buyTop = this.buyLabel(qty, owned)
        v.buyPrice = fmtMoney(cost)
        v.att = 'firm_buy'
      } else {
        v.buyKind = 'nocash'
        // Sahip olunan kartta düğme NE aldığını söyler ("+1 birim · ₺1.1K eksik"), sadece "eksik" değil.
        v.buyTop = fmt('hfix_firms_nocash_unit_fmt', { n: String(Math.max(1, qty)), amount: fmtMoney(Math.max(0, cost - s.money)) })
        v.buyPrice = ''
      }

      if (!maxed && !lvs.atMax) {
        const lvCost = fmtMoney(lvs.cost)
        const lvLabel = `⬆️ ${fmt('firms_lv_fmt', { n: String(lvs.nextLevel) })} · ${lvCost}`
        if (isBestHere && best?.kind === 'level') {
          v.secKind = 'expand'
        } else if (lvs.canLevelUp) {
          v.secKind = 'level'
          v.secTxt = lvLabel
          if (!v.att) v.att = 'firm_levelup'
        } else {
          v.secKind = 'levelOff'
          v.secTxt = lvLabel
        }
      }
      return v
    }

    // Sahip olunmayan, kilidi açık firma
    v.mode = 'available'
    // Çoklu alımda (10×/100×/Maks) gelir ve geri dönüş, düğmenin gerçekten alacağı adede göre (tek birim değil).
    const gq = Math.max(1, qty)
    const gainQ = gq > 1 ? Math.round(s.producerIncomeBuyDelta(def, gq)) : unitIncome
    v.inc = `+${this.perDayText(gainQ)}`
    v.incTone = 'gain'
    if (purchaseLocked) {
      v.mode = 'career'
      v.maxTxt = this.lockRowText(s)
      return v
    }
    if (polBlocked) {
      v.mode = 'politics'
      v.maxTxt = fmt('firmx_politics_rep', { min: String(this.politicsMinRep()) })
      v.meter = fmt('firmx_politics_rep_long', { min: String(this.politicsMinRep()), rep: String(Math.floor(s.reputation)) })
      return v
    }
    if (isBestHere) {
      v.maxTxt = i18n.t('firms_best_on_top')
    } else if (canBuy) {
      v.buyKind = 'buy'
      v.buyTop = this.buyLabel(qty, owned)
      v.buyPrice = fmtMoney(cost)
      v.att = 'firm_buy'
    } else {
      v.mode = 'cash'
      v.buyKind = 'nocash'
      // Çoklu alım modunda düğme NE kadar birim için eksik olduğunu söyler (tek birimde yalnız "X eksik").
      v.buyTop = gq > 1
        ? fmt('hfix_firms_nocash_unit_fmt', { n: String(gq), amount: fmtMoney(Math.max(0, cost - s.money)) })
        : fmt('firms_missing_fmt', { amount: fmtMoney(Math.max(0, cost - s.money)) })
      v.buyPrice = ''   // yetersiz nakitte fiyat tekrarlanmaz: 'X eksik' yeter
    }
    if (canBuy) {
      v.meter = fmt('firms_payback_fmt', { eta: this.etaText(cost, gainQ, true) })
      v.meterTone = 'muted'
    } else {
      const pct = cost > 0 ? Math.max(0, Math.min(100, Math.floor((s.money / cost) * 100))) : 100
      v.meter = this.etaText(Math.max(0, cost - s.money), perDay)
      v.meterPct = pct
      v.meterTone = 'accent'
    }
    return v
  }

  /** Kilitli (kariyer) satırın GERÇEK nedeni: iş seçilmediyse "iş seç", seçildiyse kalan hamle sayısı. */
  private lockRowText(s: GameState): string {
    const st = s.firmsPurchaseLockStatus()
    if (!st.jobSelected) return `🔒 ${i18n.t('hfix_firms_lock_row_nojob')}`
    return `🔒 ${fmt('hfix_firms_lock_row_fmt', { done: String(Math.min(st.actions, st.actionsNeeded)), need: String(st.actionsNeeded) })}`
  }

  /** Etiket: 1× → "Satın al"; birden çok → "+N×" (sınırlı adet); Maks → "Maks (N)". */
  private buyLabel(qty: number, owned: number): string {
    if (this.buyMode === 'max') return fmt('firms_max_btn_fmt', { n: String(qty) })
    if (qty > 1 || owned > 0) return `+${qty}×`
    return i18n.t('firms_buy_button')
  }

  /** Satın alınacak adet: buy mode, kalan birim ve (Maks'ta) gerçek karşılanabilir adet. */
  private qtyFor(def: ProducerDef, s: GameState): number {
    const left = s.producerUnitsLeft(def.id)
    if (left <= 0) return 0
    if (this.buyMode === 'max') return s.countMaxAffordable(def.id)
    return Math.min(this.buyMode, left)
  }

  /** Bir birimin günlük geliri (sahip olunmayan: 1 birim; sahip olunan: ortalama birim). */
  private incomeOf(def: ProducerDef, owned: number, s: GameState): number {
    if (owned > 0) return Math.round((this.incomeById.get(def.id) ?? 0) / owned)
    return Math.round(s.producerUnitIncome(def))
  }

  private bucketOf(def: ProducerDef, s: GameState): Bucket {
    if (!isProducerUnlocked(def, s.totalEarned, s.forcedUnlocks, s.ipoCount)) return 'locked'
    return (s.producers[def.id] ?? 0) > 0 ? 'owned' : 'available'
  }

  /** Bölüm içi sıra. Akıllı: sahip olunanlar gelire göre; alınabilirler önce karşılanabilir olanlar. */
  private sortDefs(b: Bucket, defs: ProducerDef[], s: GameState): ProducerDef[] {
    const list = [...defs]
    const mode = this.sortMode
    const bd = (id: string) => this.economyMap.get(id)
    const cost = (d: ProducerDef) => this.costNextById.get(d.id) ?? 0
    const inc = (d: ProducerDef) => this.incomeById.get(d.id) ?? 0
    const affordable = (d: ProducerDef) => !this.ctx.purchaseLocked && s.money >= cost(d)
    if (mode === 'smart') {
      if (b === 'owned') list.sort((x, y) => (inc(y) - inc(x)) || tieBreak(x, y))
      else if (b === 'available') list.sort((x, y) => ((affordable(x) ? 0 : 1) - (affordable(y) ? 0 : 1)) || tieBreak(x, y))
      else list.sort(tieBreak)
      return list
    }
    switch (mode) {
      case 'price_asc':
        list.sort((a, c) => (cost(a) - cost(c)) || tieBreak(a, c))
        break
      case 'price_desc':
        list.sort((a, c) => (cost(c) - cost(a)) || tieBreak(a, c))
        break
      case 'net_desc':
        list.sort((a, c) => {
          const na = bd(a.id)?.netProfit ?? 0
          const nc = bd(c.id)?.netProfit ?? 0
          const pa = na > 0 ? 1 : 0
          const pc = nc > 0 ? 1 : 0
          if (pa !== pc) return pc - pa
          if (nc !== na) return nc - na
          return tieBreak(a, c)
        })
        break
      case 'payback_asc':
        list.sort((a, c) => {
          const pa = bd(a.id)?.paybackDays ?? null
          const pc = bd(c.id)?.paybackDays ?? null
          if (pa === null && pc === null) return tieBreak(a, c)
          if (pa === null) return 1
          if (pc === null) return -1
          if (pa !== pc) return pa - pc
          return tieBreak(a, c)
        })
        break
      case 'affordable_first':
        list.sort((a, c) => {
          const bucketRank = (d: ProducerDef): number => {
            const br = bd(d.id)
            if (!br || !br.unlocked) return 2
            if (br.owned === 0 && br.affordability) return 0
            return 1
          }
          const diff = bucketRank(a) - bucketRank(c)
          return diff !== 0 ? diff : tieBreak(a, c)
        })
        break
      case 'tier_asc':
      default:
        list.sort(tieBreak)
        break
    }
    return list
  }

  /** Bir bölümün satırlarını sıraya göre yerleştirir; sıra değişmiyorsa DOM'a dokunmaz. */
  private placeRows(list: HTMLElement, rows: Row[], allowReorder: boolean): void {
    if (allowReorder) {
      const want = rows.map(r => r.p.card)
      const cur = Array.from(list.children)
      const same = cur.length === want.length && cur.every((el, i) => el === want[i])
      if (!same) for (const el of want) list.appendChild(el)
      return
    }
    // Kullanıcı etkileşimdeyken mevcut sıra korunur; yalnız yeni gelen satırlar doğru yere eklenir.
    for (let i = 0; i < rows.length; i++) {
      const el = rows[i].p.card
      if (el.parentElement === list) continue
      let ref: Element | null = null
      for (let j = i + 1; j < rows.length; j++) {
        const next = rows[j].p.card
        if (next.parentElement === list) { ref = next; break }
      }
      list.insertBefore(el, ref)
    }
  }

  /** Bir grubu (sekme) boyar: bölüm sayaçları, satır yerleşimi, yerinde güncelleme. */
  private paintGroup(g: Group, s: GameState): void {
    const byBucket: Record<Bucket, ProducerDef[]> = { owned: [], available: [], locked: [] }
    for (const def of g.defs) byBucket[this.bucketOf(def, s)].push(def)
    const allowReorder = this.forceReorder || (!this.interacting() && this.expanded.size === 0)
    setHidden(g.msg, g.defs.length > 0)
    if (g.defs.length === 0) {
      setText(g.msg, i18n.t('firms_empire_empty'))
    }

    for (const b of BUCKETS) {
      const sec = g.sections[b]
      const defs = byBucket[b]
      const sorted = this.sortDefs(b, defs, s)
      setText(sec.count, String(defs.length))
      // "Alınabilir" başlığı yalnız gerçekten alınabiliyorsa; kilit açılana kadar durumun adı konur.
      if (b === 'available') {
        const ttl = sec.el.querySelector<HTMLElement>('.ref-firms-sec__title')
        if (ttl) setText(ttl, i18n.t(this.ctx.purchaseLocked ? 'hfix_firms_sec_available_locked' : 'firms_section_available'))
      }
      const subText = b === 'owned' && defs.length > 0
        ? (byBucket.owned.every(d => s.isProducerMaxed(d.id))
            ? i18n.t('firms_all_maxed')
            : fmt('hfix_firms_owned_scope_fmt', { income: this.perDayText(sorted.reduce((a, d) => a + (this.incomeById.get(d.id) ?? 0), 0)) }))
        : ''
      setText(sec.sub, subText)

      if (b === 'locked') {
        setHidden(sec.el, defs.length === 0)
        if (!sec.open) { setHidden(sec.list, true); setHidden(sec.empty, true); continue }
        setHidden(sec.list, false)
      }

      const visibleCount = sorted.filter(d => this.tierVisible(d)).length
      const rows: Row[] = []
      for (const def of sorted) {
        let row = g.rows.get(def.id)
        if (!row) { row = this.createRow(def); g.rows.set(def.id, row) }
        rows.push(row)
      }
      // Bölüm listesine yerleştir (sahip olunan / alınabilir / kilitli)
      this.placeRows(sec.list, rows, allowReorder)

      // Satırları boya ve bölüm değişimi animasyonlarını uygula
      for (const row of rows) {
        const prevBucket = row.bucket
        const v = this.viewOf(row.def, s, b)
        this.paintRow(row, v, g.primed)
        if (g.primed && prevBucket !== null && prevBucket !== b) {
          if (b === 'owned') playOnce(row.p.card, 'rise')
          else if (prevBucket === 'locked') playOnce(row.p.card, 'unlock')
        }
        row.bucket = b
      }

      // Boş bölüm mesajı
      const filtered = sorted.length > 0 && visibleCount === 0 && this.tierFilter !== 'tumu'
      const emptyMsg = filtered ? i18n.t('firms_filter_none')
        : b === 'owned' ? i18n.t('firms_empty_owned')
        : b === 'available' ? i18n.t('firms_empty_available') : ''
      if (sorted.length === 0 && b === 'locked') {
        setHidden(sec.el, true)
      } else if (sorted.length === 0 || filtered) {
        setHidden(sec.el, false)
        setHidden(sec.empty, false)
        setText(sec.emptyText, emptyMsg)
        setHidden(sec.emptyText, emptyMsg === '')
        setHidden(sec.clear, !filtered)
      } else {
        setHidden(sec.empty, true)
        setHidden(sec.el, false)
      }
    }
    g.primed = true
  }

  private interacting(): boolean {
    return performance.now() - this.lastInteract < 1500
  }

  /** Bir satırı görünümüne göre boyar. Yalnız değişen DOM öğeleri yazılır. */
  private paintRow(row: Row, v: RowView, primed: boolean): void {
    const p = row.p
    const sig = JSON.stringify(v) + (row.open ? '1' : '0') + (this.tierVisible(row.def) ? '1' : '0')
    const owned = this.state?.producers[row.def.id] ?? 0
    if (row.owned !== undefined && owned > row.owned && primed) {
      playOnce(p.card, 'pop')
      playOnce(p.inc, 'tick')
      playOnce(p.meterTxt, 'tick')
    }
    row.owned = owned
    if (sig === row.sig) return
    row.sig = sig

    setAttr(p.card, 'data-bucket', v.bucket)
    setAttr(p.card, 'data-mode', v.mode)
    setAttr(p.card, 'data-cash', v.cash ? 'y' : 'n')
    // Eski sınıf adları (RefApp hızlı-aç ve dışarıdan seçiciler): yalnız takma ad
    p.card.classList.toggle('owned', v.bucket === 'owned')
    p.card.classList.toggle('available', v.bucket === 'available')
    p.card.classList.toggle('locked', v.bucket === 'locked')
    p.card.classList.toggle('ref-prod-card--best', v.best)
    p.card.classList.toggle('expanded', row.open)
    p.card.style.display = this.tierVisible(row.def) ? '' : 'none'
    // data-att kontratı (kabuk "Git"i): öğe düğmenin kendisi. Bir kart iki öneri taşıyabilir
    // (alım + yükseltme), tek kart özniteliği ikincisini kaybettirirdi.
    p.card.removeAttribute('data-att')
    p.card.removeAttribute('data-att-sub')
    p.head.setAttribute('aria-expanded', String(row.open))
    p.head.setAttribute('aria-label', `${i18n.t('firms_expand_aria')}: ${producerName(row.def)}`)
    p.best.hidden = !v.best

    setHidden(p.chip, v.chip === '')
    setText(p.chip, v.chip)
    setAttr(p.chip, 'data-kind', v.chipKind)
    setHidden(p.mgr, v.mgr === '')
    setText(p.mgr, v.mgr)
    setAttr(p.mgr, 'aria-label', v.mgr === '' ? '' : fmt('mgr2_chip_aria_fmt', { name: v.mgrName }))

    setHidden(p.lv, v.lv === '')
    setText(p.lv, v.lv)
    p.lv.classList.toggle('is-max', v.lvMax)

    setText(p.inc, v.inc)
    setAttr(p.inc, 'data-tone', v.incTone)

    setHidden(p.meter, v.meter === '' && v.meterPct === null)
    setHidden(p.bar, v.meterPct === null)
    if (v.meterPct !== null) {
      const w = `${v.meterPct}%`
      if (p.fill.style.width !== w) p.fill.style.width = w
      setAttr(p.bar, 'aria-valuenow', String(v.meterPct))
    }
    setText(p.meterTxt, v.meter)
    setAttr(p.meter, 'data-tone', v.meterTone)

    const buyOn = v.buyKind !== 'none'
    setHidden(p.buy, !buyOn)
    if (!buyOn) { p.buy.removeAttribute('data-att'); p.buy.removeAttribute('data-att-sub') }
    if (buyOn) {
      const early = v.buyKind === 'early' || v.buyKind === 'early-nocash'
      setAttr(p.buy, 'data-act', early ? 'early' : 'buy')
      setAttr(p.buy, 'data-kind', v.buyKind)
      setAttr(p.buy, 'data-att', v.buyKind === 'buy' ? 'firm_buy' : '')
      setAttr(p.buy, 'data-att-sub', v.buyKind === 'buy' ? row.def.id : '')
      p.buy.classList.toggle('buyable', v.buyKind === 'buy')
      p.buy.disabled = v.buyKind === 'nocash' || v.buyKind === 'early-nocash'
      setText(p.buyTop, v.buyTop)
      setText(p.buyPrice, v.buyPrice)
    }
    setHidden(p.maxTxt, v.maxTxt === '')
    setText(p.maxTxt, v.maxTxt)
    setAttr(p.maxTxt, 'data-mode', v.mode)

    setText(p.sec, v.secKind === 'expand' ? i18n.t('firms_details_btn') : v.secTxt)
    setAttr(p.sec, 'data-act', v.secKind === 'expand' ? 'expand' : 'level')
    setAttr(p.sec, 'data-kind', v.secKind)
    const levelAtt = v.secKind === 'level'
    setAttr(p.sec, 'data-att', levelAtt ? 'firm_levelup' : '')
    setAttr(p.sec, 'data-att-sub', levelAtt ? row.def.id : '')
    p.sec.disabled = v.secKind === 'levelOff'
    p.sec.setAttribute('aria-expanded', String(row.open))

    if (row.open) {
      const html = this.detailsHtml(row.def, this.state!)
      if (html !== row.detailsHtml) {
        row.detailsHtml = html
        p.details.innerHTML = html
      }
      p.details.hidden = false
    } else {
      p.details.hidden = true
    }
  }

  /** Açılan ayrıntılar: yalnız açık satırlar için üretilir (tembel). */
  private detailsHtml(def: ProducerDef, s: GameState): string {
    const owned = s.producers[def.id] ?? 0
    const unlocked = isProducerUnlocked(def, s.totalEarned, s.forcedUnlocks, s.ipoCount)
    const purchaseLocked = this.ctx.purchaseLocked
    const breakdown = this.economyMap.get(def.id)
    const unitIncome = this.incomeOf(def, owned, s)
    const totalIncome = this.incomeById.get(def.id) ?? 0
    const qty = this.qtyFor(def, s)
    const buyDelta = Math.round(s.producerIncomeBuyDelta(def, Math.max(1, qty)))
    const firmLv = owned > 0 ? (s.producerLevel ? s.producerLevel(def.id) : 1) : 0
    const lv = s.firmLevelUpStatus(def)
    const assignedManagerId = owned > 0 ? s.firmAssignedManager(def.id) : null
    const assignedManagerDef = assignedManagerId ? namedManagerDef(assignedManagerId) : undefined
    const genericManagerHired = hasManager(s.managers, def.id)

    const lvPips = owned > 0
      ? `<div class="ref-prod-lvl-pips">${Array.from({ length: FIRM_MAX_LEVEL }, (_, i) =>
          `<span class="ref-prod-lvl-pip${i < firmLv ? ' on' : ''}"></span>`).join('')}</div>`
      : ''
    const incomeMult = owned > 0 && firmLv > 1
      ? `<small class="ref-prod-lv-mult">${fmt('firms_income_mult_fmt', { mult: firmLevelIncomeMult(firmLv).toFixed(2) })}</small>`
      : ''
    const stats = owned > 0
      ? `<span class="ref-prod-stat"><small>${i18n.t('firms_stat_total_income')}</small><b class="inc">${fmtMoney(totalIncome)}</b></span>
         <span class="ref-prod-stat"><small>${i18n.t('firms_stat_unit_income')}</small><b>${fmtMoney(unitIncome)}</b></span>
         <span class="ref-prod-stat"><small>${i18n.t('firms_stat_count')}</small><b>${owned}</b></span>`
      : `<span class="ref-prod-stat"><small>${i18n.t('firms_one_unit_income')}</small><b class="inc">${fmtMoney(unitIncome)}</b></span>
         <span class="ref-prod-stat"><small>${i18n.t('firms_stat_cost')}</small><b>${fmtMoney(s.producerCostFor(def, owned, 1))}</b></span>`
    const econ = unlocked ? this.economyLineHtml(owned, breakdown) : ''
    const labels = unlocked ? this.labelsHtml(breakdown) : ''
    const gain = unlocked && !purchaseLocked && owned > 0 && !s.isProducerMaxed(def.id)
      ? `<div class="ref-prod-buy-gain">${fmt('firms_buy_gain_fmt', { amount: fmtMoney(buyDelta) })}${this.buyMode !== 1 && qty > 1 ? ` (${qty}×)` : ''}</div>`
      : ''
    const lvHint = owned > 0 && !lv.atMax
      ? `<div class="ref-prod-lvl-hint">${fmt('firms_levelup_arrow_fmt', { from: String(lv.level), to: String(lv.nextLevel) })} · ${fmtMoney(lv.currentIncome)}→${fmtMoney(lv.nextIncome)} · ${fmt('firms_levelup_income_pct_fmt', { pct: String(lv.incomePct) })}</div>`
      : ''
    const manLabel = assignedManagerDef
      ? `${assignedManagerDef.emoji} ${managerDisplayName(assignedManagerDef)} - ${i18n.t('firms_manager_owned')}`
      : genericManagerHired
        ? `${i18n.t('ref_mgr_generic_name')} - ${i18n.t('firms_manager_owned')}`
        : i18n.t('firms_manager_button')
    const manBtn = owned > 0
      ? `<button class="ref-prod-action-btn manager" type="button" data-manager-panel="${def.id}">${manLabel}</button>`
      : ''
    const detailBtn = owned > 0
      ? `<button class="ref-prod-action-btn detail" type="button" data-open-detail="${def.id}">${i18n.t('firms_details_btn')}</button>`
      : ''
    const franchiseBtn = owned > 0 && s.canOpenFranchise(def.id)
      ? `<button class="ref-prod-action-btn franchise" type="button" data-open-franchise="${def.id}">${i18n.t('firmx_franchise_btn')}</button>`
      : ''
    const actionRow = (manBtn || franchiseBtn || detailBtn)
      ? `<div class="ref-prod-action-row">${manBtn}${franchiseBtn}${detailBtn}</div>`
      : ''
    return `
      <div class="ref-prod-desc">${producerDesc(def)} ${incomeMult}</div>
      ${lvPips}
      <div class="ref-prod-stats">${stats}</div>
      ${econ ? `<div class="ref-prod-econ-line">${econ}</div>` : ''}
      ${labels ? `<div class="ref-prod-labels">${labels}</div>` : ''}
      ${gain}
      ${lvHint}
      ${actionRow}`
  }

  /** Bir firmanın satırını aç/kapa (durum kümesi + yerinde görünüm). */
  private toggleRow(id: string): void {
    const open = !this.expanded.has(id)
    if (open) this.expanded.add(id)
    else this.expanded.delete(id)
    const g = this.groupOf(PRODUCERS_BY_ID.get(id)!)
    const row = g?.rows.get(id)
    if (row) row.open = open
    this.lastInteract = performance.now()
    if (this.state) this.refreshAll()
  }

  // ── Olay yönetimi (tek delege: .ref-firms-page) ───────────────────────
  private onClick(e: Event): void {
    const t = e.target as HTMLElement
    const career = t.closest<HTMLElement>('[data-go-career]')
    if (career) {
      e.stopPropagation()
      career.dispatchEvent(new CustomEvent('ref-nav', { bubbles: true, detail: { tab: 'career' } }))
      return
    }
    const clearBtn = t.closest<HTMLButtonElement>('[data-clear-filter]')
    if (clearBtn) {
      this.tierFilter = 'tumu'
      this.tierFilterRow?.querySelectorAll('.ref-tier-btn').forEach(b => b.classList.toggle('active', (b as HTMLElement).dataset.tierFilter === 'tumu'))
      this.updateFilterSummary()
      this.refreshAll()
      return
    }
    const sectionToggle = t.closest<HTMLElement>('[data-section-toggle]')
    if (sectionToggle && this.normalGroup) {
      const g = this.activeGroup() ?? this.normalGroup
      const sec = g.sections.locked
      sec.open = !sec.open
      this.setLockedOpen(sec)
      this.refreshAll()
      return
    }
    const bestBtn = t.closest<HTMLButtonElement>('[data-best-act]')
    if (bestBtn && !bestBtn.disabled) {
      this.runBestAction(bestBtn.dataset.bestAct as 'buy' | 'level', bestBtn.dataset.bestId!)
      return
    }
    if (t.closest('[data-filter-toggle]')) {
      const open = this.filterPanelEl!.hidden === true
      this.filterPanelEl!.hidden = !open
      this.filterToggleEl?.setAttribute('aria-expanded', String(open))
      this.filterToggleEl?.classList.toggle('open', open)
      return
    }
    const buyBtn = t.closest<HTMLButtonElement>('[data-buy-mode]')
    if (buyBtn) {
      this.setBuyMode(buyBtn.dataset.buyMode!)
      return
    }
    const tierBtn = t.closest<HTMLButtonElement>('[data-tier-filter]')
    if (tierBtn) {
      this.tierFilter = tierBtn.dataset.tierFilter as typeof this.tierFilter
      this.tierFilterRow?.querySelectorAll('.ref-tier-btn').forEach(b => {
        b.classList.toggle('active', (b as HTMLElement).dataset.tierFilter === this.tierFilter)
      })
      this.updateFilterSummary()
      this.refreshAll()
      return
    }
    const sortBtn = t.closest<HTMLButtonElement>('[data-sort]')
    if (sortBtn) {
      this.sortMode = sortBtn.dataset.sort as SortMode
      try { localStorage.setItem(FIRM_SORT_STORAGE_KEY, this.sortMode) } catch { /* özel pencere */ }
      this.sortRow?.querySelectorAll('.ref-sort-btn').forEach(b => {
        b.classList.toggle('active', (b as HTMLElement).dataset.sort === this.sortMode)
      })
      this.updateFilterSummary()
      this.forceReorder = true
      this.refreshAll()
      return
    }
    const empireBtn = t.closest<HTMLButtonElement>('[data-empire-tab]')
    if (empireBtn) {
      this.setEmpireTab(empireBtn.dataset.empireTab as EmpireTab)
      return
    }

    // Satır içi eylemler
    const act = t.closest<HTMLElement>('[data-act]')
    const card = t.closest<HTMLElement>('.ref-prod-card')
    if (act && card && this.state) {
      const def = PRODUCERS_BY_ID.get(card.dataset.id ?? '')
      if (!def || act.hasAttribute('disabled')) return
      e.stopPropagation()
      switch (act.dataset.act) {
        case 'buy': this.act(def, 'buy', this.qtyFor(def, this.state)); break
        case 'level': this.act(def, 'level'); break
        case 'early': this.confirmEarlyUnlock(def); break
        case 'expand': this.toggleRow(def.id); break
      }
      return
    }
    const head = t.closest<HTMLElement>('.ref-prod-card__head')
    if (head && this.state) {
      const id = head.closest<HTMLElement>('.ref-prod-card')?.dataset.id
      if (id) this.toggleRow(id)
      return
    }
    const detailCard = t.closest<HTMLElement>('.ref-prod-details')
    if (detailCard && this.state) {
      const id = detailCard.closest<HTMLElement>('.ref-prod-card')?.dataset.id
      const def = id ? PRODUCERS_BY_ID.get(id) : undefined
      if (!def) return
      const mgr = t.closest<HTMLElement>('[data-manager-panel]')
      const fr = t.closest<HTMLElement>('[data-open-franchise]')
      const det = t.closest<HTMLElement>('[data-open-detail]')
      if (mgr) { e.stopPropagation(); this.openDetail(def, 'manager') }
      else if (fr) { e.stopPropagation(); this.openDetail(def, 'franchise') }
      else if (det) { e.stopPropagation(); this.openDetail(def) }
    }
  }

  private runBestAction(kind: 'buy' | 'level', id: string): void {
    const s = this.state
    const def = NORMAL_PRODUCERS.find(p => p.id === id) ?? PRODUCERS_BY_ID.get(id)
    if (!s || !def) return
    this.act(def, kind, kind === 'buy' ? Math.max(1, this.qtyFor(def, s)) : 1)
  }

  private gates = new Map<string, number>()
  /** Aynı eylemin art arda iki dokunuşta iki kez işlenmesini engeller (kart yeniden çizilse bile). */
  private gate(key: string, ms = 450): boolean {
    const now = performance.now()
    if ((this.gates.get(key) ?? 0) > now) return false
    this.gates.set(key, now + ms)
    return true
  }

  /** Satın al (qty adet) veya seviye yükselt — satır, en iyi hamle ve iç düğmeler tek yoldan çalışır. */
  private act(def: ProducerDef, kind: 'buy' | 'level', qty = 1): void {
    const s = this.state
    if (!s) return
    if (!this.gate(`${kind}:${def.id}`)) return
    if (kind === 'buy') {
      // UI-FIX 3: 1× dahil her alım için tek kural (buyNeedsConfirm): toplam nakdin ≥%25'iyse onay sheet'i.
      const owned = s.producers[def.id] ?? 0
      const cost = s.producerCostFor(def, owned, Math.max(1, qty))
      if (buyNeedsConfirm(cost, s.money)) {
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
    let bought = false
    if (kind === 'buy') {
      // Motor azami adede göre keser: toast, gerçekten alınan adedi ve motorun bu adet için
      // düşürdüğü tutarı gösterir (istenen adet değil). Net nakit farkı yerine maliyet fonksiyonu:
      // aynı anda gelen başarı ödülü nakdi artırabilir ve farkı bozar.
      const ownedBefore = s.producers[def.id] ?? 0
      const want = Math.max(1, Math.min(qty, s.producerUnitsLeft(def.id)))
      const costPlanned = s.producerCostFor(def, ownedBefore, want)
      let ok = false
      this.actDepth++
      try { ok = s.buyProducer(def.id, qty) } finally { this.actDepth-- }
      const units = (s.producers[def.id] ?? 0) - ownedBefore
      bought = ok && units > 0
      const maxed = this.maxedMsgs.splice(0)
      if (bought) {
        const paid = units === want ? costPlanned : s.producerCostFor(def, ownedBefore, units)
        const line = `${def.emoji} ${fmt('firms_toast_bought_paid_fmt', { name: producerName(def), qty: String(units), amount: fmtMoneyExact(paid) })}`
        // Maksimum kutlaması aynı satırda: burst birleşiminde ayrı mesaj gizlenebiliyordu.
        refToast(maxed.length ? `${line} · ${maxed[maxed.length - 1]}` : line, 'ok')
      } else {
        refToast(i18n.t('firms_toast_buy_failed'), 'err')
      }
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
    // Başarılı alımda 'purchase' olayı sayfayı zaten yeniden çizdi; ikinci çizim yapılmaz.
    if (!bought) this.refreshAll()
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
    return !isProducerUnlocked(def, s.totalEarned, s.forcedUnlocks, s.ipoCount) && !s.producerIpoLocked(def)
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

  // ── Ekonomi satırı + etiketler (ayrıntı içinde) ─────────────────────────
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

  // ── Erişilebilirlik rehberi: ETA metni (saf sayılar) ──────────────────
  /** Eksik tutarı mevcut günlük gelirle kapatma süresi ("≈ 3 gün"). */
  /**
   * `direct` = GERİ DÖNÜŞ (bedel ÷ o alımın kendi geliri): düz bölme. Eksik para için "kaç günde yeter" ise
   * oyuncunun günlük NET geliriyle (motorun daysToAfford'u). İkisini karıştırmak geri dönüşü kat kat küçük gösteriyordu.
   */
  private etaText(missing: number, perDay: number, direct = false): string {
    if (missing <= 0) return i18n.t('firms_eta_lt_day')
    if (!(perDay > 0)) return i18n.t('firms_eta_no_income')
    const d = this.state && !direct ? (this.state.daysToAfford(this.state.money + missing) ?? missing / perDay) : missing / perDay
    if (d < 1) return i18n.t('firms_eta_lt_day')
    if (d >= 730) {
      const y = d / 365
      return fmt('firms_eta_years_fmt', { n: y >= 1000 ? '1000+' : y >= 10 ? String(Math.round(y)) : y.toFixed(1) })
    }
    return fmt('firms_eta_days_fmt', { n: String(Math.ceil(d)) })
  }

  // ── "En iyi hamle": motorun kendi fonksiyonlarından en hızlı geri dönüş ──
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
    // En iyi hamle yalnız Normal sekmesinde (eski düzen): İmparatorluk sekmesinin satırları ayrı bağlamda.
    if (!best || this.mainTab !== 'normal') { el.hidden = true; el.innerHTML = ''; this.bestSig = ''; return }
    el.hidden = false
    const sig = `${best.kind}|${best.def.id}|${best.affordable ? 1 : 0}|${best.cost}|${Math.round(best.gain)}|${best.level}`
    if (sig !== this.bestSig) {
      this.bestSig = sig
      const what = best.kind === 'buy'
        ? fmt('firms_best_buy_fmt', { name: producerName(best.def) })
        : fmt('firms_best_levelup_fmt', { name: producerName(best.def), level: String(best.level) })
      const payback = fmt('firms_best_payback_fmt', {
        eta: this.etaText(best.payback, 1, true), // payback gün cinsinden: maliyet/artış → "gün" metni
        gain: fmtMoney(Math.round(best.gain)),
      })
      const title = best.affordable ? i18n.t('firms_best_title') : i18n.t('firms_best_goal_title')
      const act = best.affordable
        ? `<button class="ref-prod-btn buyable ref-best-buy__btn" type="button" data-best-act="${best.kind}" data-best-id="${best.def.id}">
             <span class="ref-prod-btn__top">${best.kind === 'buy' ? i18n.t('firms_buy_button') : `⬆️ ${fmt('firms_lv_fmt', { n: String(best.level) })}`}</span>
             <span class="ref-prod-btn__price">${fmtMoney(best.cost)}</span></button>`
        : ''
      el.className = 'ref-best-buy' + (best.affordable ? ' ref-best-buy--ready' : '')
      el.innerHTML = `
        <div class="ref-best-buy__main">
          <span class="ref-best-buy__emoji">${artImg({ group: 'firmalar', id: best.def.id, kind: 'icon', size: 48, fallback: best.def.emoji })}</span>
          <div class="ref-best-buy__txt">
            <small class="ref-best-buy__title">${best.affordable ? '⭐' : '🎯'} ${title}</small>
            <b class="ref-best-buy__what">${what}</b>
            <span class="ref-best-buy__sub">${payback}</span>
          </div>
          ${act}
        </div>
        ${best.affordable ? '' : this.affordHtml(best.cost, s)}`
    } else if (!best.affordable) {
      this.syncAfford(el, s)
    }
  }

  /** Ayrı "en iyi" kartında hedef fiyata ilerleme çubuğu (yalnız alınamayan hedefte). */
  private affordHtml(cost: number, s: GameState): string {
    const pct = cost > 0 ? Math.max(0, Math.min(100, Math.floor((s.money / cost) * 100))) : 100
    return `<div class="ref-prod-afford" data-cost="${cost}">
      <span class="ref-prod-afford-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span class="ref-prod-afford-fill" style="width:${pct}%"></span></span>
      <span class="ref-prod-eta">${this.etaText(Math.max(0, cost - s.money), Math.max(0, dailyNetIncomeOf(s)))}</span>
    </div>`
  }

  private syncAfford(root: HTMLElement, s: GameState): void {
    root.querySelectorAll<HTMLElement>('.ref-prod-afford[data-cost]').forEach(el => {
      const cost = Number(el.dataset.cost)
      const pct = cost > 0 ? Math.max(0, Math.min(100, Math.floor((s.money / cost) * 100))) : 100
      const fill = el.querySelector<HTMLElement>('.ref-prod-afford-fill')
      if (fill && fill.style.width !== `${pct}%`) fill.style.width = `${pct}%`
      el.querySelector('.ref-prod-afford-bar')?.setAttribute('aria-valuenow', String(pct))
      const eta = el.querySelector<HTMLElement>('.ref-prod-eta')
      const txt = this.etaText(Math.max(0, cost - s.money), Math.max(0, dailyNetIncomeOf(s)))
      if (eta && eta.textContent !== txt) eta.textContent = txt
    })
  }

  // ── Mock (saf önizleme, state yok) ───────────────────────────────────
  private buildMockSection(): HTMLElement {
    const wrap = document.createElement('div')
    const data = (this.firms && this.firms.length) ? this.firms : MOCK_FIRMS

    const note = mk('div', 'ref-preview-note ref-firms-note', `🔒 ${i18n.t('firms_preview_note')}`)
    wrap.appendChild(note)

    wrap.appendChild(this.buildCatTabs())

    const summary = mk('div', 'ref-summary-strip')
    const totalIncome = data.reduce((a, f) => a + f.income, 0)
    summary.innerHTML = `
      <span class="ref-summary-count">${fmt('firms_mock_count_fmt', { count: String(data.length) })}</span>
      <span class="ref-summary-total">${fmt('firms_mock_total_fmt', { total: fmtMoney(totalIncome) })}</span>`
    wrap.appendChild(summary)

    this.cardsContainer = mk('div', 'ref-cards-list')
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
    const wrap = mk('div', 'ref-cat-tabs')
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
    const wrap = mk('div', 'ref-empire-inv')

    const note = mk('div', 'ref-preview-note' + (this.state ? ' live-mode' : ''))
    note.textContent = this.state
      ? `👑 ${i18n.t('firms_empire_live_note')}`
      : `🔒 ${i18n.t('firms_preview_note')}`
    wrap.appendChild(note)

    const tabBar = mk('div', 'ref-empire-tabs')
    this.empireTabBtns = []
    for (const tab of EMPIRE_TABS) {
      const btn = mk('button', 'ref-empire-tab' + (tab.id === this.activeEmpireTab ? ' active' : ''), `<span>${tab.icon}</span><span>${requiredDomainText(tab.labelKey)}</span>`)
      btn.type = 'button'
      btn.dataset.empireTab = tab.id
      this.empireTabBtns.push(btn)
      tabBar.appendChild(btn)
    }
    wrap.appendChild(tabBar)

    this.empireContent = mk('div', 'ref-empire-inv-content')
    if (this.state) {
      this.empireGroup = this.buildGroup('empire')
      this.empireGroup.defs = this.groupDefs('empire')
      this.empireContent.appendChild(this.empireGroup.root)
    }
    wrap.appendChild(this.empireContent)
    return wrap
  }

  /** Alt sekme: yalnız seçilen sekmenin satırları tutulur (öncekiler DOM'dan kalkar). */
  private setEmpireTab(id: EmpireTab): void {
    this.activeEmpireTab = id
    this.empireTabBtns.forEach(btn => btn.classList.toggle('active', btn.dataset.empireTab === id))
    if (!this.state || !this.empireGroup) return
    const g = this.empireGroup
    for (const row of g.rows.values()) row.p.card.remove()
    g.rows.clear()
    g.primed = false
    g.defs = this.groupDefs('empire')
    this.refreshAll()
  }

  // ── Yenileme: tek giriş noktası ─────────────────────────────────────────
  private refreshAll(): void {
    const s = this.state
    if (!s || !this.normalGroup) return
    const snapshot = s.companyEconomySnapshot()
    this.economyMap = new Map(snapshot.firmBreakdowns.map(b => [b.producerId, b]))
    this.incomeById.clear()
    this.costNextById.clear()
    for (const def of PRODUCERS) {
      const owned = s.producers[def.id] ?? 0
      if (owned > 0) this.incomeById.set(def.id, s.producerIncome(def))
      this.costNextById.set(def.id, s.producerCostFor(def, owned, 1))
    }
    const perDay = Math.max(0, dailyNetIncomeOf(s))
    const best = this.computeBest(s)
    this.ctx = { perDay, purchaseLocked: !s.firmsPurchaseUnlocked(), best }
    this.applyBest(best, s)
    this.paintSummary(s)
    const g = this.activeGroup()
    if (g) this.paintGroup(g, s)
    this.updateLockBanner()
    this.flushMaxed()
    this.forceReorder = false
  }

  /** `firm_maxed` olayları: kartta bir kez kutlama + bonus bildirimi (sayfa görünürken). */
  private flushMaxed(): void {
    if (!this.maxedQueue.size) return
    const ids = [...this.maxedQueue]
    this.maxedQueue.clear()
    for (const id of ids) {
      const def = PRODUCERS_BY_ID.get(id)
      if (!def) continue
      const row = this.normalGroup?.rows.get(id) ?? this.empireGroup?.rows.get(id)
      if (row) playOnce(row.p.card, 'celebrate')
      const msg = `🏆 ${fmt('firms_maxed_toast_fmt', { name: producerName(def), pct: String(Math.round(FIRM_MAXED_INCOME_BONUS * 100)) })}`
      // Oyuncunun kendi alımı sırasında: alım bildirimi yerine tek bildirim olarak gösterilir (kuyrukta düşmesin).
      if (this.actDepth > 0) this.maxedMsgs.push(msg)
      else refToast(msg, 'ok')
    }
  }

  private bindEvents(s: GameState): void {
    if (this.evState === s) return
    this.evUnsub?.()
    this.evState = s
    this.evUnsub = s.subscribe((ev) => {
      if (ev.type !== 'firm_maxed') return
      if (!this.el.isConnected || this.el.offsetParent === null) return
      this.maxedQueue.add(ev.producerId)
    })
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
          <div class="ref-firms-lock-banner__msg">${st.jobSelected
            ? fmt('hfix_firms_lock_banner_fmt', { need: String(st.actionsNeeded), income: fmtMoneyTrim(st.incomeNeeded) })
            : i18n.t('firms_lock_banner_need_job')}</div>
        </div>
        <button class="ref-firms-lock-banner__cta" type="button" data-go-career>${i18n.t('firms_lock_cta')}</button>
      </div>
      <div class="ref-firms-lock-banner__bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>
      <div class="ref-firms-lock-banner__progress">${fmt('firms_lock_progress2_fmt', {
        actions: String(st.actions), needActions: String(st.actionsNeeded),
        income: fmtMoneyTrim(st.income), needIncome: fmtMoneyTrim(st.incomeNeeded),
      })}</div>`
  }

  private scrollEl: Element | null = null
  /** Kaydırma sırasında sıralama yeniden dizilmesin diye .ref-body kaydırmasını izler. */
  private hookScroll(): void {
    const sc = this.el.closest('.ref-body')
    if (!sc || sc === this.scrollEl) return
    this.scrollEl = sc
    sc.addEventListener('scroll', () => { this.lastInteract = performance.now() }, { passive: true })
  }

  /** RefApp tek aboneliğinden çağrılır: özet + satırlar canlı tazelenir (DOM yeniden kurulmadan). */
  refresh(state: GameState): void {
    this.state = state
    this.hookScroll()
    if (this.normalGroup) {
      this.bindEvents(state)
      this.refreshAll()
    }
  }

  destroy(): void {
    this.evUnsub?.()
    this.evUnsub = undefined
    this.evState = undefined
  }
}
