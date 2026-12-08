import './pages/dashboard.css'
import { fmtMoney, fmtMoneyTrim, refToast, refToastGain, netWorthOf, nextWealthMilestone, dailyNetIncomeOf, areaChartSvg, donutSvg, escapeHtml, registerSheetDismiss, ownedFirmCounts } from './refShared'
import { reputationLabel } from '../../game/Reputation'
import { i18n, fmt } from '../../i18n'
import type { RefDashboardVM } from './refAppDataAdapter'
import type { RefPage } from './RefApp'
import type { RefNavTab } from './RefBottomNav'
import type { GameState } from '../../game/GameState'
import { moneySourceLabelKey, type MoneyTransaction, type MoneySource } from '../../game/MoneyLedger'
import { PRODUCERS, UPGRADES, producerName, upgradeName } from '../../game/Economy'
import { cityLabel, type CityId } from '../../game/ExpansionMap'
import { hasWorkedBefore, computeNextActions, readyDailyTaskIds, remainingCareerActions, type NextAction, type NbaMissing } from '../../game/NextBestAction'
import { runRemainingCareerChores, buyWellbeingWithToast, careerPayWithBg } from './RefCareerPage'
import { openConfirmSheet } from './RefFirmDetailPage'
import { buildRewardRows, collectAllTotal, claimAllToast, openOneChest, type ClaimAllResult, type RewardRow } from './extras/opportunities'
import { WELLBEING_ACTIVITIES, wellbeingName, type WellbeingActivityId } from '../../game/Lifestyle'
import { DISEASES, diseaseName } from '../../game/Diseases'
import { artImg } from './refArt'
import {
  TASK_DEFS, TASK_SEQUENTIAL_DEPS,
  type DailyPlanState, type DailyTaskId,
  DAILY_BONUS_REPUTATION, dailyCompletionBonusAmount,
  taskLabel, taskDesc,
} from '../../game/DailyPlan'

type Key = Parameters<typeof i18n.t>[0]

/** Süreli bonusun kalan süresi: "m:ss" (1 saatten azsa), "h:mm:ss" (daha uzunsa). */
function fmtRemain(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  const two = (n: number): string => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`
}
type Goal = RefDashboardVM['goals'][number]
type SheetKind = 'networth' | 'income' | 'goals'
type TaskUiState = 'claimed' | 'ready_to_claim' | 'blocked_by_previous' | 'in_progress'
/** "Hepsini yap / al" ile alınacak ödüllerin anlık görüntüsü (önizleme ve talep aynısını kullanır). */
interface ChoreRewards {
  taskIds: DailyTaskId[]
  bonus: boolean
  bonusAmount: number
  hub: RewardRow[]
  /** Bekleyen güçlendirmeler (etkinleştirilir) ve sandıklar (açılır): "Hepsini al" bunları da alır. */
  boostIds: string[]
  chestN: number
  dailyAmount: number
  hubAmount: number
  /** Talep edilecek öğe sayısı (görev + bonus + ödül merkezi satırları). */
  count: number
}

/** Günlük görev → gidilecek sekme (+ doğru alt sekme: görevin yapıldığı yer). */
const DAILY_TASK_NAV_TARGETS: Record<DailyTaskId, { tab: RefNavTab; sub?: string }> = {
  pick_job: { tab: 'career', sub: 'job' }, career_action: { tab: 'career', sub: 'job' },
  buy_firm: { tab: 'firms', sub: 'normal' }, upgrade_firm: { tab: 'firms', sub: 'normal' },
  visit_career: { tab: 'career' },
  visit_firms: { tab: 'firms' }, visit_market: { tab: 'market' },
  visit_empire: { tab: 'empire' }, visit_life: { tab: 'life' },
  unlock_city: { tab: 'empire', sub: 'city' }, upgrade_department: { tab: 'empire', sub: 'manage' },
  wellbeing: { tab: 'career', sub: 'health' }, life_item: { tab: 'life', sub: 'property' },
  market_action: { tab: 'market', sub: 'stocks' },
  hire_manager: { tab: 'firms', sub: 'normal' },
}

/** GİT'e gidilince ekranda ne yapılacağı (yalnız yapılmamış görevler için). Ziyaret görevlerinde ipucu yok. */
const DAILY_TASK_HINTS: Partial<Record<DailyTaskId, Key>> = {
  pick_job: 'v4_home_hint_pick_job',
  career_action: 'v4_home_hint_career_action',
  buy_firm: 'v4_home_hint_buy_firm',
  upgrade_firm: 'v4_home_hint_upgrade_firm',
  unlock_city: 'v4_home_hint_unlock_city',
  upgrade_department: 'v4_home_hint_upgrade_department',
  wellbeing: 'v4_home_hint_wellbeing',
  life_item: 'v4_home_hint_life_item',
  market_action: 'v4_home_hint_market_action',
  hire_manager: 'v4_home_hint_hire_manager',
}

/** Aynı düğmeye 300 ms içinde ikinci dokunuş yok sayılır (çift dokunuş koruması). */
const TAP_GUARD_MS = 300
/** Sayı sayımı süresi (≤ 400 ms kuralı). */
const TICK_MS = 340
const FEED_ROWS = 5


/** Azaltılmış hareket: oyun içi ayar (html.reduced-motion) veya işletim sistemi tercihi. */
function reduceMotion(): boolean {
  return document.documentElement.classList.contains('reduced-motion')
    || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
}

/** Tasarım token'ının çözülmüş değeri (SVG öğeleri için); token yoksa yedek. */
function token(name: string, fallback: string): string {
  try {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
  } catch { return fallback }
}

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text
}

/** innerHTML'i yalnız içerik gerçekten değiştiyse yeniden kurar (tıklanmakta olan düğme yerinden oynamaz). */
const htmlCache = new WeakMap<HTMLElement, string>()
function setHtml(el: HTMLElement, html: string): void {
  if (htmlCache.get(el) === html) return
  htmlCache.set(el, html)
  el.innerHTML = html
}

/** Sayıyı yumuşakça sayar (≤ TICK_MS). Yazı genişliği değişse de yerleşim kaymaz: bloklar dikey akar. */
class Ticker {
  private cur: number | null = null
  private raf = 0
  private readonly el: HTMLElement
  private readonly fmtFn: (n: number) => string
  constructor(el: HTMLElement, fmtFn: (n: number) => string) {
    this.el = el
    this.fmtFn = fmtFn
  }

  set(target: number): void {
    if (this.cur === target && !this.raf) return
    if (this.cur === null || reduceMotion()) {
      this.stop()
      this.cur = target
      setText(this.el, this.fmtFn(target))
      return
    }
    if (this.raf) cancelAnimationFrame(this.raf)
    const from = this.cur
    const t0 = performance.now()
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / TICK_MS)
      const e = 1 - (1 - k) ** 3
      if (k < 1) {
        this.cur = from + (target - from) * e
        setText(this.el, this.fmtFn(Math.round(this.cur)))
        this.raf = requestAnimationFrame(step)
      } else {
        this.cur = target
        this.raf = 0
        setText(this.el, this.fmtFn(target))
      }
    }
    this.raf = requestAnimationFrame(step)
  }

  private stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf)
    this.raf = 0
  }
}

/** Ana sayfa hedefleri: gerçek servetten, kullanıcıya görünen biçimle. */
function buildGoals(state: GameState, wealth: number): Goal[] {
  const goals: Goal[] = []
  const nextMs = nextWealthMilestone(wealth)
  if (Number.isFinite(wealth) && wealth < 0) {
    // Net servet eksideyken "%-21027" gibi bir ilerleme anlamsız: gerçek durum söylenir (borçtasın), ilerleme %0.
    goals.push({
      ico: '💎', name: i18n.t('bal_goal_in_debt'), pct: 0,
      metaA: `${fmtMoneyTrim(wealth)} / ${fmtMoneyTrim(0)}`,
    })
  } else {
    goals.push({
      ico: '💎',
      name: fmt('ref_goal_wealth_fmt', { amount: fmtMoneyTrim(nextMs) }),
      pct: Math.max(0, Math.min(100, Math.round((wealth / nextMs) * 100) || 0)),
      metaA: `${fmtMoneyTrim(wealth)} / ${fmtMoneyTrim(nextMs)}`,
    })
  }
  const cg = state.cityGoal()
  if (cg.next) {
    goals.push({
      ico: '🏙️', name: fmt('fin_goal_city_next_fmt', { city: cityLabel(cg.next.id) }),
      pct: cg.pct,
      metaA: fmt('ref_goal_cities_meta', { count: cg.owned, total: cg.total }),
    })
  }
  // Kariyer / ilk firma hedefi: yalnız kilit hâlâ kapalıysa (zengin oyuncu işten ayrılınca çıkmaz).
  if (!state.career.isEntrepreneur) {
    const lock = state.firmsPurchaseLockStatus()
    if (lock.locked) {
      if (!lock.jobSelected) {
        goals.push({ ico: '💼', name: i18n.t(hasWorkedBefore(state) ? 'bal_goal_pick_job_again' : 'ref_goal_pick_job'), pct: 0, metaA: i18n.t('ref_goal_pick_job_meta') })
      } else {
        const a = lock.actionsNeeded > 0 ? Math.min(100, Math.round((lock.actions / lock.actionsNeeded) * 100)) : 100
        const i = lock.incomeNeeded > 0 ? Math.min(100, Math.round((lock.income / lock.incomeNeeded) * 100)) : 100
        goals.push({
          ico: '🏢', name: i18n.t('ref_goal_first_firm'), pct: Math.max(a, i),
          metaA: a >= i
            ? fmt('v4_home_firm_moves_fmt', { cur: lock.actions, need: lock.actionsNeeded })
            : `${fmtMoneyTrim(lock.income)} / ${fmtMoneyTrim(lock.incomeNeeded)}`,
        })
      }
    }
  }
  return goals
}

/** Öncelik: kilit/ilk firma hedefi en önde (yeni oyuncu için en anlamlı), sonra servet, sonra şehir. */
function orderGoals(goals: Goal[]): Goal[] {
  const first = goals.filter((g) => g.ico === '💼' || g.ico === '🏢')
  return [...first, ...goals.filter((g) => !first.includes(g))]
}

/** Gerçek veri yoksa kullanılan fallback (mock) dashboard. */
function buildMockDashboard(): RefDashboardVM {
  return {
    netWorth: 248_420_000,
    cash: 42_600_000,
    dailyIncome: 26_300_000,
    dailyExpense: 7_600_000,
    reputation: 87,
    reputationLabel: reputationLabel(87),
    firmCount: 12,
    cityCount: 3,
    incomeSources: [
      { label: i18n.t('ref_sector_food'),    value: 38, color: '#F6A609' },
      { label: i18n.t('ref_sector_tech'),    value: 27, color: '#13B8A6' },
      { label: i18n.t('ref_sector_service'), value: 21, color: '#2563EB' },
      { label: i18n.t('ref_sector_illegal'), value: 14, color: '#EA5455' },
    ],
    netWorthTrend: [180, 192, 188, 205, 214, 222, 230, 226, 238, 248],
    goals: [
      { ico: '🏙️', name: 'Dubai Pazarı', pct: 83, metaA: '₺248M / ₺300M' },
      { ico: '🏆', name: 'Borsa Kurdu',   pct: 64, metaA: '₺32M / ₺50M' },
    ],
  }
}

/* Para hareketi kaynağı → ikon (gerçek işlem geçmişi satırı). */
const FEED_SOURCE_ICON: Record<MoneySource, string> = {
  daily_business_income: '🏭', career_salary: '💼', career_action: '🧑‍💼',
  rental_income: '🏠', dynasty_income: '👑',
  stock_buy: '📉', stock_sell: '📈', firm_buy: '🏢', firm_sell: '🏷️',
  manager_hire: '🧑‍✈️', manager_salary: '🧑‍✈️',
  bank_deposit: '🏦', bank_withdraw: '🏦', loan_received: '💳', loan_repaid: '💳',
  bond_buy: '📜', bond_sell: '📜', reward: '🎁', inheritance: '🪦',
  football_bonus: '⚽', offline_reward: '🌙', bankruptcy_liquidation: '⚠️',
  ipo_seed: '🚀', expense: '🧾', achievement_reward: '🏆', life_event: '🎲', fame_income: '🌟', asset_sell: '🏷️', misc: '💱',
}

/** Gider hareketinin metadata.kind değeri → okunur kaynak adı anahtarı (bilinmeyen → null: genel "Gider"). */
function expenseKindKey(kind: string): string | null {
  const exact: Record<string, string> = {
    insurance: 'insurance', resolve_enemy: 'enemy', manager_reassign: 'mgr', lifestyle_monthly: 'living', hobby: 'hobby',
    residence: 'home', vehicle: 'vehicle', pet: 'pet', wellbeing: 'well', treatment: 'treat', research: 'research',
    firm_level: 'upgrade', firm_upgrade: 'upgrade', upgrade: 'upgrade', tier_efficiency: 'upgrade', department: 'dept',
    city_unlock: 'city', franchise: 'city', early_unlock: 'unlock', raid_fine: 'fine', crisis_fine: 'fine', disaster: 'disaster',
    marriage: 'family', marriage_crisis: 'family', spouse_gift: 'family', sibling_visit: 'family', friend_gift: 'family',
    death_penalty: 'death', undo: 'undo', undo_sale: 'undo', advisor_fee: 'advisor', commodity_buy: 'commodity',
    investment_offer: 'invest', heat_shield: 'heat', fame_action: 'fame', constitution: 'dynasty', family_trust: 'dynasty', will: 'dynasty',
  }
  let g = exact[kind]
  if (!g) {
    if (kind.includes('lobby')) g = 'lobby'
    else if (kind.startsWith('rival_')) g = 'rival'
    else if (kind.startsWith('underground_')) g = 'underground'
    else if (kind.startsWith('child_')) g = 'child'
    else if (kind.startsWith('torpil_')) g = 'torpil'
    else if (kind.startsWith('football_')) g = 'football'
    else if (kind.startsWith('empire_')) g = 'empire'
  }
  return g ? `hfix_k_${g}` : null
}

/** Tek bir para hareketini görsel feed satırına çevirir. */
function feedRowFromTx(tx: MoneyTransaction) {
  const sign = tx.direction === 'credit' ? '+' : '−'
  const amount = `${sign}${fmtMoney(Math.abs(tx.amount))}`
  let label = i18n.t(moneySourceLabelKey(tx.source) as Key)
  // Okunabilir bir ayrıntı varsa ekle (yalnızca gerçek metadata'dan; uydurma yok).
  const md = tx.metadata
  let detail = ''
  let firmId = ''
  if (md) {
    if (typeof md.firm === 'string') {
      const def = PRODUCERS.find((p) => p.id === md.firm)
      if (def) { detail = producerName(def); firmId = def.id }
    } else if (md.kind === 'daily_task' && typeof md.id === 'string') {
      const def = TASK_DEFS.find((d) => d.id === md.id)
      if (def) detail = taskLabel(def)
    }
  }
  // Genel "Gider" yerine GERÇEK kaynak (ledger metadata.kind): sigorta, lobi, menajer görevlendirme…
  if (tx.source === 'expense' && md && typeof md.kind === 'string') {
    const k = expenseKindKey(md.kind)
    if (k) label = i18n.t(k as Key)
  }
  if (detail) label = `${label} · ${detail}`
  const emoji = FEED_SOURCE_ICON[tx.source] ?? (tx.direction === 'credit' ? '💰' : '💸')
  return {
    // Firmaya bağlı hareket: o firmanın ikonu (yoksa / yüklenemezse eski emoji).
    ico: firmId ? artImg({ group: 'firmalar', id: firmId, kind: 'icon', size: 32, fallback: emoji }) : emoji,
    hasArt: !!firmId,
    cls: tx.direction === 'credit' ? 'up' : 'down',
    amt: amount,
    txt: label,
    time: `${i18n.t('game_day')} ${tx.gameDay}`,
  }
}

// Bu kaynaklar HER oyun gününde (12 gerçek saniyede bir) otomatik yazılır:
// pasif iş geliri ve maaş ayarlaması. Akışta bırakılırsa birkaç dakikada tamamen
// bunlarla dolup gerçek eylemleri (firma alımı, yükseltme, kariyer aksiyonu...) dışarı iter.
// Toplamları zaten gelir dökümü (dailySettlementBreakdown) gösterir; bu akış GERÇEK eylemler için.
const RECURRING_SETTLEMENT_SOURCES: ReadonlySet<MoneySource> = new Set([
  'daily_business_income', 'career_salary', 'manager_salary',
])

/* Aktivite akışı — canlı GameState para hareketi geçmişinden (son işlemler önce). */
function buildFeed(state?: GameState) {
  const txs = state?.moneyTransactions?.filter((t) => !RECURRING_SETTLEMENT_SOURCES.has(t.source)) ?? []
  return txs.slice(-FEED_ROWS).reverse().map(feedRowFromTx)
}

/** Gelir/gider satırının işareti: +₺x, −₺x. */
function signed(v: number): string {
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtMoney(Math.abs(v))}`
}

export class RefDashboardPage implements RefPage {
  readonly el: HTMLElement
  get title() { return i18n.t('ref_dash_title') }

  onOpenAchievements?: () => void
  onNavigate?: (tab: RefNavTab) => void
  /** Firms sekmesine git + ilk alınabilir karta kaydır (varsa). */
  onQuickNewFirm?: () => void
  /** Empire sekmesine git + şehir genişleme bölümüne kaydır (varsa). */
  onQuickOpenCity?: () => void
  /** Yerinde yapılan eylemlerden (görevler, ödüller, alım) sonra kaydet — RefApp bağlarsa; yoksa otomatik kayıt devrede. */
  onPersist?: () => void

  private state?: GameState
  private readonly loginEl: HTMLElement
  private readonly nwEl: HTMLElement
  private readonly incEl: HTMLElement
  private readonly firmsEl: HTMLButtonElement
  private readonly repEl: HTMLElement
  private readonly goalEl: HTMLElement
  private readonly goalNameEl: HTMLElement
  private readonly goalPctEl: HTMLElement
  private readonly goalBarEl: HTMLElement
  private readonly goalMetaEl: HTMLElement
  private readonly dotsEl: HTMLElement
  private readonly countEl: HTMLElement
  private readonly toggleEl: HTMLButtonElement
  private readonly todayCardEl: HTMLElement
  private readonly todayIcoEl: HTMLElement
  private readonly todayTitleEl: HTMLElement
  private readonly todayDescEl: HTMLElement
  private readonly slotEl: HTMLElement
  private readonly nextEl: HTMLButtonElement
  private readonly listEl: HTMLElement
  private readonly feedEl: HTMLElement
  private readonly nwTick: Ticker
  private readonly incTick: Ticker
  private loginMode: 'hidden' | 'claim' | 'got' = 'hidden'
  private loginTick: Ticker | null = null
  private loginReceipt: { amount: number; day: string; streak: number } | null = null
  private lastDailySig = ''
  private lastGoals: Goal[] = []
  private coachActions: NextAction[] = []
  /** Süreli dış olaylar (rakip saldırısı / ittifak teklifi) için "açıldı" işareti; bkz. coachAckKey. */
  private readonly coachAcked = new Set<string>()
  private listOpen = false
  /** Harcamalı yerinde eylemden sonra kısa süre ikinci dokunuş yok sayılır. */
  private busyUntil = 0
  private lastTapKey = ''
  private lastTapAt = 0

  constructor(vm?: RefDashboardVM, state?: GameState, onPersist?: () => void) {
    this.state = state
    this.onPersist = onPersist
    const d = vm ?? buildMockDashboard()
    this.el = document.createElement('div')
    this.el.className = 'ref-page ref-dash-page'
    this.el.innerHTML = `
      <section class="ref-dash-login" data-f="login" hidden></section>

      <section class="ref-dash-hero">
        <button type="button" class="ref-dash-hero__nw" data-sheet="networth">
          <span class="ref-dash-hero__lbl">${i18n.t('v4_home_networth_lbl')}</span>
          <span class="ref-dash-hero__val" data-f="nw"></span>
          <span class="ref-dash-hero__sub">${i18n.t('ref_dash_wealth_sub')}</span>
        </button>
        <button type="button" class="ref-dash-hero__inc" data-sheet="income">
          <span class="ref-dash-hero__inc-lbl">${i18n.t('v4_home_income_lbl')}</span>
          <span class="ref-dash-hero__inc-val" data-f="inc"></span>
          <span class="ref-dash-hero__inc-go" aria-hidden="true">›</span>
        </button>
        <div class="ref-dash-hero__row">
          <button type="button" class="ref-dash-hero__chip ref-dash-hero__chip--firms" data-go="firms" data-f="firms"></button>
          <span class="ref-dash-hero__chip ref-dash-hero__chip--rep" data-f="rep"></span>
        </div>
        <button type="button" class="ref-dash-hero__goal" data-sheet="goals" data-f="goal">
          <span class="ref-dash-hero__goal-top">
            <span class="ref-dash-hero__goal-name" data-f="goal-name"></span>
            <span class="ref-dash-hero__goal-pct" data-f="goal-pct"></span>
          </span>
          <span class="ref-dash-hero__goal-bar"><span data-f="goal-bar"></span></span>
          <span class="ref-dash-hero__goal-meta" data-f="goal-meta"></span>
        </button>
      </section>

      <section class="ref-dash-today">
        <div class="ref-dash-today__head">
          <span class="ref-dash-today__lbl">${i18n.t('v4_home_today')}</span>
          <span class="ref-dash-today__dots" data-f="dots" aria-hidden="true"></span>
          <span class="ref-dash-today__count ref-daily-counter" data-f="count"></span>
          <button type="button" class="ref-dash-today__toggle" data-today="list" aria-expanded="false" data-f="toggle">${i18n.t('v4_home_list_show')}</button>
        </div>
        <div class="ref-dash-today__card" data-f="card">
          <div class="ref-dash-today__kicker">${i18n.t('ref_dash_nba_title')}</div>
          <div class="ref-dash-today__main">
            <span class="ref-dash-today__ico" aria-hidden="true" data-f="ico"></span>
            <div class="ref-dash-today__txt">
              <div class="ref-dash-today__title" data-f="title" aria-live="polite"></div>
              <div class="ref-dash-today__desc" data-f="desc"></div>
            </div>
          </div>
          <div class="ref-dash-today__slot" data-f="slot"></div>
          <button type="button" class="ref-dash-today__next" data-f="next" hidden></button>
        </div>
        <div class="ref-dash-today__list" data-f="list" hidden></div>
      </section>

      <section class="ref-dash-feed-wrap">
        <div class="ref-sec-title"><span>${i18n.t('v4_home_feed_title')}</span></div>
        <div class="ref-feed" data-f="feed"></div>
      </section>
    `
    const f = <T extends HTMLElement = HTMLElement>(name: string): T => {
      const node = this.el.querySelector<T>(`[data-f="${name}"]`)
      if (!node) throw new Error(`dashboard: missing ${name}`)
      return node
    }
    this.loginEl = f('login')
    this.nwEl = f('nw')
    this.incEl = f('inc')
    this.firmsEl = f<HTMLButtonElement>('firms')
    this.repEl = f('rep')
    this.goalEl = f('goal')
    this.goalNameEl = f('goal-name')
    this.goalPctEl = f('goal-pct')
    this.goalBarEl = f('goal-bar')
    this.goalMetaEl = f('goal-meta')
    this.dotsEl = f('dots')
    this.countEl = f('count')
    this.toggleEl = f<HTMLButtonElement>('toggle')
    this.todayCardEl = f('card')
    this.todayIcoEl = f('ico')
    this.todayTitleEl = f('title')
    this.todayDescEl = f('desc')
    this.slotEl = f('slot')
    this.nextEl = f<HTMLButtonElement>('next')
    this.listEl = f('list')
    this.feedEl = f('feed')
    this.nwTick = new Ticker(this.nwEl, (n) => fmtMoney(n))
    this.incTick = new Ticker(this.incEl, (n) => `${signed(n)}${i18n.t('v4_home_income_unit')}`)
    this.nextEl.setAttribute('data-nba', '1')

    this.el.addEventListener('click', (e) => this.onClick(e))
    // Günlük giriş ödülü, oyuncu oynarken uygun hâle gelebilir (oynama süresi): ucuz bir yoklama yeter.
    // Sayfa oturum boyunca önbellekte kalır; yoklama tek bir aralıktır ve yalnız bu sayfanın kartını yeniler.
    window.setInterval(() => {
      if (this.state && this.el.isConnected) this.renderLogin(this.state)
    }, 1000)

    if (state) this.refresh(state)
    else this.renderHeroMock(d)
  }

  // ── Etkileşim ──────────────────────────────────────────────────────────────

  private onClick(e: MouseEvent): void {
    const t = e.target as HTMLElement
    const sheet = t.closest<HTMLElement>('[data-sheet]')
    if (sheet) { this.openSheet(sheet.dataset.sheet as SheetKind); return }
    const go = t.closest<HTMLElement>('[data-go]')
    if (go) { if (this.tapOk('go:' + go.dataset.go)) this.navigate(go.dataset.go as RefNavTab); return }
    if (t.closest('[data-today="list"]')) { this.toggleList(); return }
    if (t.closest('[data-login="claim"]')) { this.claimLogin(); return }
    const nba = t.closest<HTMLElement>('[data-nba]')
    if (nba) {
      const a = this.coachActions[Number(nba.dataset.nba)]
      if (!a || Date.now() < this.busyUntil || !this.tapOk('nba:' + a.id)) return
      this.performAction(a)
      return
    }
    const act = t.closest<HTMLElement>('[data-action]')
    if (act) this.handleDailyClick(act)
  }

  /** false → aynı eylem 300 ms içinde zaten işlendi. */
  private tapOk(key: string): boolean {
    const now = Date.now()
    if (key === this.lastTapKey && now - this.lastTapAt < TAP_GUARD_MS) return false
    this.lastTapKey = key
    this.lastTapAt = now
    return true
  }

  private navigate(tab: RefNavTab, sub?: string): void {
    // Alt sekme isteniyorsa sözleşme yolu (ref-nav + sub); aksi halde RefApp callback'i.
    if (!sub && this.onNavigate) this.onNavigate(tab)
    else this.el.dispatchEvent(new CustomEvent('ref-nav', { bubbles: true, detail: sub ? { tab, sub } : { tab } }))
  }

  /** Kısa sayaç/düğme geri bildirimi: öğe bir kez "pop" yapar (azaltılmış harekette yok). */
  private pop(el: HTMLElement | null | undefined): void {
    if (!el || reduceMotion()) return
    el.classList.remove('is-pop')
    void el.offsetWidth
    el.classList.add('is-pop')
  }

  private toggleList(): void {
    this.listOpen = !this.listOpen
    this.listEl.hidden = !this.listOpen
    this.toggleEl.setAttribute('aria-expanded', String(this.listOpen))
    setText(this.toggleEl, i18n.t(this.listOpen ? 'v4_home_list_hide' : 'v4_home_list_show'))
  }

  // ── Bugün bloğu: tek birincil eylem ────────────────────────────────────────

  private performAction(a: NextAction): void {
    const t = a.target
    const s = this.state
    const ack = this.coachAckKey(a)
    if (ack) this.coachAcked.add(ack)
    switch (t.kind) {
      case 'tab': this.navigate(t.tab, t.sub); break
      // Alt sekmeyi (ref-nav) önce seç; ardından kart kaydırma davranışı callback'te.
      case 'openCity':
        this.navigate('empire', 'city')
        this.onQuickOpenCity?.()
        break
      case 'open': this.el.dispatchEvent(new CustomEvent('ref-open', { bubbles: true, detail: { page: t.page } })); break
      // Aşağıdakiler sayfa değiştirmeden YERİNDE yapılır (aynı motor çağrıları).
      case 'careerAll': this.doChores(); break
      case 'claimAll': this.doClaimAll(); break
      case 'buy': this.doBuy(t.producerId, t.count ?? 1); break
      case 'branchBatch': this.doBranchBatch(t.cityId, t.moves); break
      case 'level': this.doLevel(t.producerId); break
      case 'upgrade': this.doUpgrade(t.upgradeId); break
      case 'unlockCity': this.doUnlockCity(t.cityId, t.quote); break
      case 'branch': this.doBranch(t.producerId, t.cityId as CityId, t.quote, t.upgrade); break
      case 'rest': this.doRest(t.activityId); break
      case 'treat': this.doTreat(t.diseaseId); break
    }
    if (s) {
      this.refresh(s)
      this.pop(this.todayCardEl)
    }
  }

  /**
   * "Hepsini yap" ve "Hepsini al" ile alınacak ödüllerin anlık görüntüsü. Önizleme (koç metni) ve talep aynı
   * görüntüyü kullanır: gösterilen tutar kredilenen tutarla eşleşir. Kariyer hamlelerinin yeni açacağı ödüller
   * bu dokunuşta alınmaz; bir sonraki dokunuşta görünür.
   */
  private choreRewards(s: GameState): ChoreRewards {
    const taskIds = readyDailyTaskIds(s)
    const plan = s.dailyPlan
    const bonus = !!plan && plan.taskIds.length === 4 && !plan.completionBonusClaimed
      && plan.taskIds.every((i) => plan.claimed.includes(i) || taskIds.includes(i))
    const bonusAmount = bonus && plan ? dailyCompletionBonusAmount(plan.taskIds) : 0
    const taskAmount = taskIds.reduce((a, id) => a + (TASK_DEFS.find((d) => d.id === id)?.reward ?? 0), 0)
    const hub = buildRewardRows(s).filter((r) => r.ready && r.collectAll)
    const hubTotal = collectAllTotal(hub, s)
    const boostIds = (s.pendingBoosts ?? []).map((b) => b.id)
    const chestN = s.chestTickets + (s.luckyChestReady ? 1 : 0)
    return {
      taskIds, bonus, bonusAmount, hub, boostIds, chestN,
      dailyAmount: taskAmount + bonusAmount,
      hubAmount: hubTotal.total,
      count: taskIds.length + (bonus ? 1 : 0) + hubTotal.count + boostIds.length + chestN,
    }
  }

  /** Anlık görüntüdeki ödülleri alır (günlük görevler, günün bonusu, ödül merkezi). Kredilenen taban tutarı döndürür. */
  private claimChoreRewards(s: GameState, snap: ChoreRewards): number {
    let credited = 0
    for (const id of snap.taskIds) {
      const def = TASK_DEFS.find((d) => d.id === id)
      if (def && s.claimDailyTask(id)) {
        credited += def.reward
        refToastGain(def.reward, fmt('v4_home_task_toast_fmt', { amount: fmtMoney(def.reward), task: taskLabel(def) }), i18n.t('v4_rw_unit_default'))
      }
    }
    if (snap.bonus && s.claimDailyCompletionBonus()) {
      credited += snap.bonusAmount
      refToastGain(snap.bonusAmount, fmt('v4_home_bonus_toast_fmt', { amount: fmtMoney(snap.bonusAmount) }), i18n.t('v4_rw_unit_default'))
    }
    const out: ClaimAllResult = { count: 0, base: 0, achMoney: 0, achievements: [] }
    for (const row of snap.hub) {
      for (let i = 0; i < row.repeat; i++) {
        const res = row.claim()
        if (!res) break
        out.count++
        out.base += res.base
        out.achMoney += res.achMoney
        out.achievements.push(...res.achievements)
      }
    }
    if (out.count > 0) claimAllToast(out)
    // Güçlendirmeler etkinleşir, sandıklar açılır (sayaçtaki her öğe gerçekten alınır).
    let boosts = 0
    for (const id of snap.boostIds) if (s.activatePendingBoost(id)) boosts++
    let chests = 0
    let chestMoney = 0
    for (let i = 0; i < snap.chestN + 20 && (s.chestTickets > 0 || s.luckyChestReady) && chests < snap.chestN; i++) {
      const r = openOneChest(s)
      if (!r) break
      chests++
      chestMoney += r.loot.money
    }
    if (boosts > 0) refToast(fmt('chk_fin_boosts_on_fmt', { n: boosts }), 'ok')
    if (chests > 0) refToastGain(chestMoney, fmt('chk_fin_chests_open_fmt', { n: chests, amount: fmtMoney(chestMoney) }), i18n.t('v4_rw_unit_default'))
    return credited + out.base + chestMoney
  }

  /** Kariyer hamlelerini yapar; görüntüdeki ödülleri de alır. Kazanç tek satırda birleşir ("+₺X · N hamle"). */
  private doChores(): void {
    const s = this.state
    if (!s) return
    const snap = this.choreRewards(s)
    const m0 = s.money
    const res = runRemainingCareerChores(s)
    if (res.n > 0 && res.toast) {
      refToastGain(Math.round(s.money - m0), res.toast, i18n.t('v4_rw_unit_default'))
      if (snap.count > 0) this.claimChoreRewards(s, snap)
      this.onPersist?.()
    } else refToast('⚠️ ' + i18n.t('ref_career_toast_action_used'), 'err')
  }

  /** Günlük görev ödülleri + günün bonusu + ödül merkezi: hepsini tek dokunuşla al. Hiçbiri alınamazsa ödül sayfasını aç. */
  private doClaimAll(): void {
    const s = this.state
    if (!s) return
    const snap = this.choreRewards(s)
    if (snap.count > 0) {
      this.claimChoreRewards(s, snap)
      this.onPersist?.()
    } else {
      this.el.dispatchEvent(new CustomEvent('ref-open', { bubbles: true, detail: { page: 'achievements' } }))
    }
  }

  /** Koç metnine eklenen ödül satırı: "Hepsini yap" ve "Hepsini al" kendi ödüllerini ve toplamı söyler. */
  private rewardNote(a: NextAction): string {
    if (a.id !== 'career_actions' && a.id !== 'claim_all') return ''
    const s = this.state
    if (!s) return ''
    const snap = this.choreRewards(s)
    if (snap.count <= 0) return ''
    const total = fmtMoney(snap.dailyAmount + snap.hubAmount)
    return ' ' + fmt(a.id === 'career_actions' ? 'v4_home_chores_rewards_fmt' : 'v4_home_claim_total_fmt', { n: String(snap.count), amount: total })
  }

  /** En iyi hamle: 1 adet satın al (tek adet → Firmalar sayfasındaki gibi onay yok; çoklu alım orada onaylı kalır). */
  private doBuy(producerId: string, count = 1): void {
    const s = this.state
    const def = PRODUCERS.find((p) => p.id === producerId)
    if (!s || !def) return
    this.busyUntil = Date.now() + 600
    if (s.buyProducer(def.id, count)) {
      refToast(`${def.emoji} ${fmt('firms_toast_bought_fmt', { name: producerName(def), qty: String(count) })}`, 'ok')
      this.onPersist?.()
    } else refToast(i18n.t('firms_toast_buy_failed'), 'err')
  }

  /** Aynı şehirde kartta söylenen tüm şube hamlelerini sırayla yapar (her biri gösterilen bedelle); bitince toplam özet. */
  private doBranchBatch(cityId: CityId, moves: { producerId: string; upgrade: boolean; quote: number }[]): void {
    const s = this.state
    if (!s) return
    this.busyUntil = Date.now() + 600
    const i0 = s.baselineIncomePerDay()
    const m0 = s.money
    let n = 0
    for (const mv of moves) {
      const ok = mv.upgrade ? s.upgradeBranch(mv.producerId, cityId, mv.quote) : s.openBranch(mv.producerId, cityId, mv.quote)
      if (ok) n++
    }
    if (n > 0) {
      refToast(fmt('bal_toast_branch_batch', { n, city: cityLabel(cityId), cost: fmtMoney(m0 - s.money), gain: fmtMoney(Math.round(s.baselineIncomePerDay() - i0)) }), 'ok')
      this.onPersist?.()
    } else refToast(i18n.t('firms_insufficient'), 'err')
  }

  /** Şube açar/yükseltir (Empire › Şehir ile aynı motor çağrıları; gösterilen bedel `quote` tahsil edilir). */
  private doBranch(producerId: string, cityId: CityId, quote: number, upgrade: boolean): void {
    const s = this.state
    const def = PRODUCERS.find((p) => p.id === producerId)
    if (!s || !def) return
    this.busyUntil = Date.now() + 600
    const i0 = s.baselineIncomePerDay()
    const ok = upgrade ? s.upgradeBranch(producerId, cityId, quote) : s.openBranch(producerId, cityId, quote)
    if (ok) {
      const gain = fmtMoneyTrim(s.baselineIncomePerDay() - i0)
      refToast(upgrade
        ? fmt('city2_t_upgrade', { firm: producerName(def), city: cityLabel(cityId), level: s.branchOf(producerId, cityId)?.level ?? 1, gain })
        : fmt('city2_t_branch', { firm: producerName(def), city: cityLabel(cityId), gain }), 'ok')
      this.onPersist?.()
    } else if (!s.canAfford(quote)) refToast(i18n.t('firms_insufficient'), 'err')
    else {
      const pv = upgrade ? 'upgrade' : 'open'
      refToast(i18n.t(s.branchPreview(producerId, cityId).status === pv ? 'v4_emp_price_changed' : 'ref_action_failed'), 'err')
    }
  }

  /** Sıradaki şehri açar (Empire › Şehir ile aynı motor çağrısı; gösterilen bedel `quote` tahsil edilir). */
  private doUnlockCity(cityId: CityId, quote: number): void {
    const s = this.state
    if (!s) return
    this.busyUntil = Date.now() + 600
    const cost = s.cityUnlockStatus(cityId).cost
    if (s.unlockCity(cityId, quote)) {
      refToast(fmt('city2_unlock_done_toast', { city: cityLabel(cityId), cost: fmtMoney(quote) }), 'ok')
      this.onPersist?.()
    } else refToast(i18n.t(quote !== cost ? 'v4_emp_price_changed' : 'ref_empire_city_failed'), 'err')
  }

  /** Genel yükseltme (Empire › Yönetim ile aynı motor çağrısı); gerçek gelir farkı tostta gösterilir. */
  private doUpgrade(upgradeId: string): void {
    const s = this.state
    const def = UPGRADES.find((u) => u.id === upgradeId)
    if (!s || !def) return
    this.busyUntil = Date.now() + 600
    const i0 = s.baselineIncomePerDay()
    const cost = s.upgradeCostFor(def)
    if (s.buyUpgrade(def.id)) {
      const d = s.baselineIncomePerDay() - i0
      const text = d > 0.5
        ? fmt('ref_empire_bought_income_fmt', { name: upgradeName(def), cost: fmtMoney(cost), amount: fmtMoney(Math.round(d)) })
        : fmt('ref_empire_bought_fmt', { name: upgradeName(def), cost: fmtMoney(cost) })
      refToast(`⬆️ ${text}`, 'ok')
      this.onPersist?.()
    } else refToast(i18n.t(s.canAfford(cost) ? 'ref_action_failed' : 'firms_insufficient'), 'err')
  }

  private doLevel(producerId: string): void {
    const s = this.state
    const def = PRODUCERS.find((p) => p.id === producerId)
    if (!s || !def) return
    this.busyUntil = Date.now() + 600
    if (s.levelUpFirm(def.id)) {
      refToast(`⬆️ ${def.emoji} ${fmt('firms_toast_levelup_fmt', { name: producerName(def), level: String(s.producerLevel(def.id)) })}`, 'ok')
      this.onPersist?.()
    } else {
      const r = s.firmLevelUpStatus(def).reason
      refToast(r === 'insufficient' ? i18n.t('firms_insufficient') : i18n.t('firms_toast_levelup_failed'), 'err')
    }
  }

  /** Hastalık tedavisi: bedel + günlük sağlık kaybı önizlemesiyle onay, sonra motorun treatDisease'i (Kariyer > Sağlık ile aynı). */
  private doTreat(id: string): void {
    const s = this.state
    const def = DISEASES.find((d) => d.id === id)
    if (!s || !def) return
    if (!s.canAfford(def.treatCost)) { refToast('💸 ' + i18n.t('ref_career_toast_insufficient_funds'), 'err'); return }
    openConfirmSheet({
      title: `${def.emoji} ${diseaseName(def)}`,
      rows: [
        { label: i18n.t('firms_stat_cost'), value: fmtMoney(def.treatCost), strong: true },
        { label: i18n.t('ref_career_health_score_label'), value: `−${def.dailyHealthDamage} ${i18n.t('ref_career_health_per_day_unit')}` },
        { label: i18n.t('firmx_cash_after'), value: fmtMoney(Math.max(0, s.money - def.treatCost)) },
      ],
      confirmLabel: `${i18n.t('ref_career_treat_button')} · ${fmtMoney(def.treatCost)}`,
      onConfirm: () => {
        const ok = s.treatDisease(def.id)
        refToast(ok ? '💊 ' + i18n.t('ref_career_toast_treatment_done') : '💸 ' + i18n.t('ref_career_toast_insufficient_funds'), ok ? 'ok' : 'err')
        if (ok) this.onPersist?.()
        this.refresh(s)
      },
    })
  }

  /** Stres tedavisi: para harcar → önce gerçek bedel + stres önizlemesiyle onay sayfası (Kariyer > Sağlık ile aynı kural/çağrı). */
  private doRest(id: WellbeingActivityId): void {
    const s = this.state
    const act = WELLBEING_ACTIVITIES.find((x) => x.id === id)
    if (!s || !act) return
    const ws = s.wellbeingStatus(id)
    if (!ws.canBuy) { refToast(ws.reason === 'cost' ? i18n.t('ref_career_toast_insufficient_funds') : i18n.t('ref_career_well_active_btn'), 'err'); return }
    const from = Math.round(s.career.stress)
    const to = Math.max(0, from - act.stressReduction)
    openConfirmSheet({
      title: `${act.emoji} ${wellbeingName(act)}`,
      rows: [
        { label: i18n.t('firms_stat_cost'), value: fmtMoney(ws.cost), strong: true },
        { label: i18n.t('ref_career_stress_label'), value: fmt('ref_career_stress_to_fmt', { from: String(from), to: String(to) }) },
        { label: i18n.t('firmx_cash_after'), value: fmtMoney(Math.max(0, s.money - ws.cost)) },
      ],
      note: fmt('ref_career_well_duration_fmt', { days: String(act.durationDays) }),
      confirmLabel: `${wellbeingName(act)} · ${fmtMoney(ws.cost)}`,
      onConfirm: () => {
        if (buyWellbeingWithToast(s, id)) this.onPersist?.()
        this.refresh(s)
      },
    })
  }

  private actionParams(a: NextAction): Record<string, string | number> {
    const p: Record<string, string | number> = { ...a.params }
    for (const [k, v] of Object.entries(a.money)) p[k] = fmtMoney(v)
    // Kariyer maaşı: Kariyer sayfasıyla aynı hesap (arka plan prim bonusu dahil; koçun ortak önizlemesi bunu içermez).
    if (a.id === 'career_actions' && this.state) {
      const s = this.state
      p.pay = fmtMoney(remainingCareerActions(s).reduce((sum, id) => sum + careerPayWithBg(s, id), 0))
    }
    // Firma kilidinin GERÇEK kuralı (hamle VEYA kariyer geliri): koç metni ikisini de söyler.
    if (this.state) p.incomeNeed = fmtMoneyTrim(this.state.firmsPurchaseLockStatus().incomeNeeded)
    // Stres önizlemesi: eşik aşılıyorsa gelir cezası uyarısı
    if ('penaltyPct' in p) p.warn = Number(p.penaltyPct) > 0 ? ` ⚠ ${fmt('ref_career_penalty_now_fmt', { pct: String(p.penaltyPct) })}` : ''
    return p
  }

  /**
   * Süreli dış olaylar için "açıldı" işareti: koç kartı oyuncuyu olayın sayfasına BİR kez götürür;
   * döndükten sonra aynı olay kartı yeniden önermez (aksi halde koçu izleyen oyuncu aynı karta dokunup geri dönerek döngüye girer).
   */
  private coachAckKey(a: NextAction): string | null {
    if (a.id !== 'rival_event' && a.id !== 'rival_offer') return null
    return `${a.id}:${a.params.name ?? ''}:${a.params.headline ?? ''}`
  }

  /** Eksik olan şey: para/ETA, ilerleme çubuğu veya bekleme süresi. */
  private missingBlock(m: NbaMissing): string {
    if (m.kind === 'progress') {
      const pct = m.need > 0 ? Math.max(0, Math.min(100, Math.round((m.cur / m.need) * 100))) : 0
      return `<div class="ref-dash-today__need"><span class="ref-dash-today__need-bar"><span style="width:${pct}%"></span></span><span>${escapeHtml(fmt('ref_dash_nba_progress', { cur: m.cur, need: m.need }))}</span></div>`
    }
    if (m.kind === 'money') {
      const eta = m.etaDays == null ? '' : ` · ${m.etaDays <= 1 ? i18n.t('ref_dash_nba_eta_soon') : fmt('ref_dash_nba_eta', { days: m.etaDays })}`
      return `<div class="ref-dash-today__need"><span>${escapeHtml(`${fmt('ref_dash_nba_missing_money', { amount: fmtMoney(m.amount) })}${eta}`)}</span></div>`
    }
    return `<div class="ref-dash-today__need"><span>${escapeHtml(fmt('ref_dash_nba_wait_in', { sec: m.seconds }))}</span></div>`
  }

  /** Yapılacak hamle yokken: sıradaki hedef (boş metin yerine). */
  private nextGoalBlock(): string {
    const g = this.lastGoals[1] ?? this.lastGoals[0]
    if (!g) return ''
    return `<div class="ref-dash-today__goal">
      <span class="ref-dash-today__goal-lbl">${escapeHtml(i18n.t('v4_home_goal_next_lbl'))}</span>
      <span class="ref-dash-today__goal-name">${escapeHtml(`${g.ico} ${g.name}`)}</span>
      <span class="ref-dash-today__goal-bar"><span style="width:${g.pct}%"></span></span>
      <span class="ref-dash-today__goal-meta">${escapeHtml(g.metaA)}</span>
    </div>`
  }

  private renderToday(s: GameState): void {
    const list = computeNextActions(s)
      .filter((a) => { const k = this.coachAckKey(a); return !k || !this.coachAcked.has(k) })
      .slice(0, 3)
    this.coachActions = list
    const [top, next] = list

    // Önerilen firma alımı/yükseltmesi: o firmanın ikonu; diğerleri emoji.
    const tg = top?.target
    const firmId = tg && (tg.kind === 'buy' || tg.kind === 'level' || tg.kind === 'branch') ? tg.producerId : ''
    if (firmId) setHtml(this.todayIcoEl, artImg({ group: 'firmalar', id: firmId, kind: 'icon', size: 40, fallback: top?.emoji ?? '🧭' }))
    else { htmlCache.delete(this.todayIcoEl); setText(this.todayIcoEl, top?.emoji ?? '🧭') }
    if (top) {
      const p = this.actionParams(top)
      // "Hepsini al": başlıktaki sayı = tek dokunuşla ALINACAK öğe sayısı (kartın altındaki toplamla aynı). Toplu alınamayanlar ayrıca söylenir.
      let extra = ''
      if (top.id === 'claim_all' && 'n' in p) {
        const snap = this.choreRewards(s)
        const engineN = Number(p.n)
        if (snap.count > 0) p.n = snap.count
        if (engineN > snap.count) extra = ' ' + fmt('hfix_claim_manual_fmt', { n: engineN - snap.count })
      }
      setText(this.todayTitleEl, fmt(top.titleKey, p))
      // Kariyer hamleleri: maaş + prim + XP (prim engine'de rastgele; Kariyer sayfasıyla aynı dil).
      const descKey: Key = top.id === 'career_actions' ? 'v4_home_chores_desc_fmt' : top.id === 'career_unlock' ? 'hfix_nba_unlock_d' : top.descKey
      setText(this.todayDescEl, fmt(descKey, p) + this.rewardNote(top) + extra)
    } else {
      setText(this.todayTitleEl, '')
      setText(this.todayDescEl, '')
    }

    // Tek birincil eylem: hazırsa büyük düğme; değilse eksik olan şey, o da yoksa sıradaki hedef.
    let slot: string
    // Toplu alınacak hiçbir şey yoksa (hepsi tek tek alınır) düğme "Ödül merkezini aç" der; "Hepsini al" yalan olmaz.
    const ctaKey = top?.id === 'claim_all' && this.choreRewards(s).count === 0 ? 'hfix_claim_open_cta' : top?.ctaKey
    if (top?.ready) slot = `<button type="button" class="ref-btn ref-dash-coach__cta ref-dash-today__cta" data-nba="0">${escapeHtml(i18n.t((ctaKey ?? top.ctaKey) as Key))}</button>`
    else if (top?.missing) slot = this.missingBlock(top.missing)
    else slot = this.nextGoalBlock()
    setHtml(this.slotEl, slot)

    if (next) {
      const p2 = this.actionParams(next)
      setHtml(this.nextEl, `<span class="ref-dash-today__next-lbl">${escapeHtml(i18n.t('v4_home_next_lbl'))}</span>`
        + `<span class="ref-dash-today__next-txt">${escapeHtml(fmt(next.titleKey, p2))}</span>`
        + `<span class="ref-dash-today__next-go" aria-hidden="true">›</span>`)
      this.nextEl.hidden = false
    } else {
      this.nextEl.hidden = true
    }
  }

  // ── Günlük giriş ödülü kartı ───────────────────────────────────────────────

  /**
   * Kart üç hâlde: claim (bugünkü ödül, tutar `dailyLoginRewardPreview()` ile — motorun kredileyeceği tutar),
   * got (bugün alındı; tutar sayarak gösterilir, gün bitene kadar kalır), hidden (uygun değil).
   * Kapatma düğmesi yok: ödül bu sayfada alınana kadar kalır.
   */
  private renderLogin(s: GameState): void {
    const gate = s.canShowDailyRewardPrompt()
    const receipt = this.loginReceipt
    if (!s.canClaimDaily() && receipt && s.dailyLastClaim === receipt.day) {
      this.setLoginMode('got')
      this.loginEl.hidden = false
      return
    }
    if (!gate || !s.canClaimDaily()) {
      this.setLoginMode('hidden')
      this.loginEl.hidden = true
      return
    }
    // Günlük ödül Ana Sayfa'da TEK yerde görünür: "Yapılacaklar" şeridindeki satır (yerinde Al). Kart yalnız alındıktan sonra
    // (makbuz) görünür; aksi halde aynı ödül üç yerde (şerit, kart, "Sonra" satırı) tekrar ediyordu.
    this.setLoginMode('hidden')
    this.loginEl.hidden = true
    return
  }

  private setLoginMode(mode: 'hidden' | 'claim' | 'got'): void {
    if (mode === this.loginMode) return
    this.loginMode = mode
    this.loginTick = null
    // Kabuk "Git" hedefi: yalnız alınabilir günlük giriş ödülü (data-att kontratı).
    if (mode === 'claim') this.loginEl.setAttribute('data-att', 'reward_daily')
    else this.loginEl.removeAttribute('data-att')
    if (mode === 'claim') {
      this.loginEl.className = 'ref-dash-login'
      setHtml(this.loginEl, `
        <div class="ref-dash-login__main">
          <span class="ref-dash-login__ico" aria-hidden="true">🎁</span>
          <div class="ref-dash-login__txt">
            <div class="ref-dash-login__kicker" data-f="kicker"></div>
            <div class="ref-dash-login__amt" data-f="amt"></div>
            <div class="ref-dash-login__note" data-f="note"></div>
          </div>
        </div>
        <button type="button" class="ref-btn ref-dash-login__btn" data-login="claim">${escapeHtml(i18n.t('v4_home_login_claim'))}</button>`)
    } else if (mode === 'got') {
      this.loginEl.className = 'ref-dash-login ref-dash-login--got'
      setHtml(this.loginEl, `
        <div class="ref-dash-login__main">
          <span class="ref-dash-login__ico" aria-hidden="true">✅</span>
          <div class="ref-dash-login__txt">
            <div class="ref-dash-login__kicker">${escapeHtml(i18n.t('v4_home_login_got_kicker'))}</div>
            <div class="ref-dash-login__amt" data-f="amt"></div>
            <div class="ref-dash-login__note" data-f="note"></div>
          </div>
        </div>`)
      const r = this.loginReceipt
      const amt = this.loginEl.querySelector<HTMLElement>('[data-f="amt"]')
      const noteEl = this.loginEl.querySelector<HTMLElement>('[data-f="note"]')
      if (r && amt) {
        // Alınan tutar sayarak görünür (ilk yazımda 0'dan).
        this.loginTick = new Ticker(amt, (n) => `+${fmtMoney(n)}`)
        this.loginTick.set(0)
        this.loginTick.set(r.amount)
      }
      if (r && noteEl) setText(noteEl, fmt('v4_home_login_next_fmt', { n: Math.min(30, r.streak + 1) }))
    } else {
      this.loginEl.className = 'ref-dash-login'
      setHtml(this.loginEl, '')
    }
  }

  private claimLogin(): void {
    const s = this.state
    if (!s || !this.tapOk('login')) return
    const got = s.claimDailyReward()
    if (got <= 0) {
      refToast(i18n.t('v4_home_login_already'), 'err')
      this.renderLogin(s)
      return
    }
    this.loginReceipt = { amount: got, day: s.dailyLastClaim ?? '', streak: s.dailyStreak }
    refToastGain(got, fmt('v4_home_login_toast_fmt', { amount: fmtMoney(got), day: String(s.dailyStreak) }), i18n.t('v4_rw_unit_default'))
    this.onPersist?.()
    this.loginMode = 'hidden'
    this.renderLogin(s)
    this.pop(this.loginEl)
  }

  // ── Hero ───────────────────────────────────────────────────────────────────

  private renderHero(s: GameState): void {
    const wealth = netWorthOf(s)
    this.nwTick.set(wealth)
    this.incTick.set(dailyNetIncomeOf(s))
    // Firma / birim: Firmalar sekmesi ve Profil ile AYNI tanım (tüm sahip olunan firmalar).
    const { firms, units } = ownedFirmCounts(s)
    setText(this.firmsEl, fmt('v4_home_firms_fmt', { firms, units }))
    setText(this.repEl, `⭐ ${Math.round(s.reputation)}`)

    this.lastGoals = orderGoals(buildGoals(s, wealth))
    const g = this.lastGoals[0]
    this.goalEl.hidden = !g
    if (g) {
      setText(this.goalNameEl, `${g.ico} ${g.name}`)
      setText(this.goalPctEl, fmt('hfix_pct_fmt', { n: g.pct }))
      this.goalBarEl.style.width = `${g.pct}%`
      setText(this.goalMetaEl, g.metaA)
    }
  }

  private renderHeroMock(d: RefDashboardVM): void {
    setText(this.nwEl, fmtMoney(d.netWorth))
    setText(this.incEl, `${signed(d.dailyIncome)}${i18n.t('v4_home_income_unit')}`)
    setText(this.firmsEl, fmt('v4_home_firms_fmt', { firms: d.firmCount, units: d.firmCount }))
    setText(this.repEl, `⭐ ${d.reputation}`)
    this.goalEl.hidden = true
    this.dotsEl.textContent = ''
    setText(this.countEl, '')
    this.listEl.innerHTML = `<div class="ref-daily-empty">${i18n.t('ref_dash_loading_ellipsis')}</div>`
  }

  // ── Günlük plan (liste + noktalar) ────────────────────────────────────────

  private taskUiState(plan: DailyPlanState, taskId: DailyTaskId): TaskUiState {
    if (plan.claimed.includes(taskId)) return 'claimed'
    const prereqId = TASK_SEQUENTIAL_DEPS[taskId]
    if (prereqId && plan.taskIds.includes(prereqId)) {
      const prereqDef = TASK_DEFS.find((d) => d.id === prereqId)
      if (prereqDef && (plan.progress[prereqId] ?? 0) < prereqDef.target) return 'blocked_by_previous'
    }
    const def = TASK_DEFS.find((d) => d.id === taskId)
    if (!def) return 'in_progress'
    return (plan.progress[taskId] ?? 0) >= def.target ? 'ready_to_claim' : 'in_progress'
  }

  private computeDailySig(plan: DailyPlanState | null): string {
    if (!plan) return 'null'
    return [
      plan.dayKey,
      plan.taskIds.join(','),
      plan.taskIds.map(id => plan.progress[id] ?? 0).join(','),
      plan.claimed.join(','),
      plan.completionBonusClaimed ? '1' : '0',
    ].join('|')
  }

  private refreshDailyPanel(s: GameState): void {
    const plan = s.dailyPlan
    const sig = this.computeDailySig(plan)
    if (sig === this.lastDailySig) return
    this.lastDailySig = sig
    if (!plan) {
      this.dotsEl.textContent = ''
      setText(this.countEl, '')
      setHtml(this.listEl, `<div class="ref-daily-empty">${i18n.t('ref_dash_loading_ellipsis')}</div>`)
      return
    }
    const total = plan.taskIds.length
    const states = plan.taskIds.map((id) => this.taskUiState(plan, id))
    const done = states.filter((st) => st === 'claimed').length
    setHtml(this.dotsEl, states.map((st) => {
      const cls = st === 'claimed' ? 'is-claimed' : st === 'ready_to_claim' ? 'is-ready' : ''
      return `<i class="ref-dash-today__dot ${cls}"></i>`
    }).join(''))
    setText(this.countEl, fmt('v4_home_today_count_fmt', { done, total }))

    const rows = plan.taskIds.map((taskId, idx) => {
      const def = TASK_DEFS.find((d) => d.id === taskId)
      if (!def) return ''
      const uiState = states[idx]
      let btnHtml = ''
      if (uiState === 'claimed') {
        btnHtml = `<button class="ref-btn ref-daily-btn ref-daily-btn--done" disabled>${i18n.t('ref_daily_btn_claimed')}</button>`
      } else if (uiState === 'ready_to_claim') {
        btnHtml = `<button class="ref-btn ref-daily-btn ref-daily-btn--claim" data-action="daily-claim:${taskId}">${fmt('ref_daily_claim_reward_fmt', { reward: String(def.reward) })}</button>`
      } else {
        const nt = DAILY_TASK_NAV_TARGETS[taskId]
        btnHtml = `<button class="ref-btn ref-daily-btn ref-daily-btn--go" data-action="daily-go:${nt.tab}:${nt.sub ?? ''}">${i18n.t('ref_daily_go_button')}</button>`
      }
      const prereqDef = TASK_DEFS.find((d) => d.id === TASK_SEQUENTIAL_DEPS[taskId])
      const blockedNote = uiState === 'blocked_by_previous'
        ? `<div class="ref-daily-task-blocked">${i18n.t('ref_daily_blocked_prefix')} ${prereqDef ? escapeHtml(taskLabel(prereqDef)) : ''}</div>`
        : ''
      // İpucu cümlesi GERÇEK duruma göre: firma gerektiren görevler firma yokken/kilitliyken doğru nedeni söyler.
      let hintKey: Key | undefined = uiState === 'in_progress' ? DAILY_TASK_HINTS[taskId] : undefined
      if (hintKey && (taskId === 'buy_firm') && !s.firmsPurchaseUnlocked()) hintKey = 'hfix_hint_firms_locked'
      else if (hintKey && (taskId === 'upgrade_firm' || taskId === 'hire_manager') && !s.anyProducerOwned()) hintKey = 'hfix_hint_need_firm'
      const hint = hintKey ? `<div class="ref-daily-task-hint">${escapeHtml(i18n.t(hintKey))}</div>` : ''
      return `
        <div class="ref-daily-task-row ref-daily-task-row--${uiState}"${uiState === 'ready_to_claim' ? ` data-att="reward_daily_task" data-att-sub="${taskId}"` : ''}>
          <span class="ref-daily-task-icon">${uiState === 'claimed' ? '✅' : def.icon}</span>
          <div class="ref-daily-task-info">
            <div class="ref-daily-task-name">${escapeHtml(taskLabel(def))}</div>
            <div class="ref-daily-task-desc">${escapeHtml(taskDesc(def))}</div>
            ${hint}
            ${blockedNote}
          </div>
          <div class="ref-daily-task-action">${btnHtml}</div>
        </div>`
    }).join('')

    const allClaimed = plan.taskIds.every(id => plan.claimed.includes(id))
    const bonusAmt = dailyCompletionBonusAmount(plan.taskIds)
    const bonusText = fmt('ref_daily_bonus_all_fmt', { amount: String(bonusAmt), rep: String(DAILY_BONUS_REPUTATION) })
    const bonusHtml = `
      <div class="ref-daily-bonus-row"${allClaimed && !plan.completionBonusClaimed ? ' data-att="reward_daily_bonus"' : ''}>
        <span class="ref-daily-bonus-label"><b>${bonusText}</b></span>
        ${allClaimed
          ? plan.completionBonusClaimed
            ? `<button class="ref-btn ref-daily-btn ref-daily-btn--done" disabled>${i18n.t('ref_daily_bonus_claimed_btn')}</button>`
            : `<button class="ref-btn ref-daily-btn ref-daily-btn--claim" data-action="daily-bonus">${i18n.t('ref_daily_bonus_action_btn')}</button>`
          : `<button class="ref-btn ref-daily-btn ref-daily-btn--done" disabled title="${escapeHtml(bonusText)}">${done}/${total}</button>`
        }
      </div>`
    setHtml(this.listEl, rows + bonusHtml)
  }

  /** Günlük görev / bonus düğmesi: önce gerçek kredi, sonra tek tip geri bildirim (tutar + toast). */
  private handleDailyClick(target: HTMLElement): void {
    const s = this.state
    if (!s) return
    const action = target.dataset.action ?? ''
    if (!this.tapOk('daily:' + action)) return
    if (action === 'daily-bonus') {
      const plan = s.dailyPlan
      const amount = plan ? dailyCompletionBonusAmount(plan.taskIds) : 0
      if (s.claimDailyCompletionBonus()) {
        refToastGain(amount, fmt('v4_home_bonus_toast_fmt', { amount: fmtMoney(amount) }), i18n.t('v4_rw_unit_default'))
        this.onPersist?.()
      }
    } else if (action.startsWith('daily-claim:')) {
      const taskId = action.slice('daily-claim:'.length) as DailyTaskId
      const def = TASK_DEFS.find((d) => d.id === taskId)
      if (def && s.claimDailyTask(taskId)) {
        refToastGain(def.reward, fmt('v4_home_task_toast_fmt', { amount: fmtMoney(def.reward), task: taskLabel(def) }), i18n.t('v4_rw_unit_default'))
        this.onPersist?.()
      }
    } else if (action.startsWith('daily-go:')) {
      const [tab, sub] = action.slice('daily-go:'.length).split(':') as [RefNavTab, string | undefined]
      this.navigate(tab, sub || undefined)
      return
    }
    this.refresh(s)
    this.pop(this.todayCardEl)
  }

  // ── Akış ───────────────────────────────────────────────────────────────────

  private renderFeed(): void {
    const rows = buildFeed(this.state)
    if (rows.length === 0) {
      // Günlük gelir/maaş zaten yatıyorsa "para hareketi yok" yanlış olur: gerçek durumu söyle.
      const paid = (this.state?.moneyTransactions?.length ?? 0) > 0
      setHtml(this.feedEl, `<div class="ref-feed-empty"><span class="ref-feed-empty__ico" aria-hidden="true">🧾</span><span>${escapeHtml(i18n.t(paid ? 'hfix_feed_only_daily' : 'ref_dash_no_activity'))}</span></div>`)
      return
    }
    setHtml(this.feedEl, rows.map(f => `
      <div class="ref-feed-row">
        <span class="ref-feed-ico${f.hasArt ? ' has-art' : ''}">${f.ico}</span>
        <span class="ref-feed-main">
          <span class="ref-feed-txt ref-feed-txt--${f.cls}">${escapeHtml(f.txt)}</span>
          <span class="ref-feed-time">${escapeHtml(f.time)}</span>
        </span>
        ${f.amt ? `<span class="ref-feed-amt ref-feed-amt--${f.cls}">${escapeHtml(f.amt)}</span>` : ''}
      </div>
    `).join(''))
  }

  // ── Açılır katmanlar: net servet, gelir dökümü, hedefler ──────────────────

  private openSheet(kind: SheetKind): void {
    const s = this.state
    if (!s) return
    let title: string
    let body: HTMLElement
    if (kind === 'networth') { title = i18n.t('v4_home_networth_lbl'); body = this.netWorthBody(s) }
    else if (kind === 'income') { title = i18n.t('v4_home_income_lbl'); body = this.incomeBody(s) }
    else { title = i18n.t('v4_home_goals_title'); body = this.goalsBody(s) }

    const overlay = document.createElement('div')
    overlay.className = 'ref-trade-overlay ref-dash-sheet-ov'
    const sheet = document.createElement('div')
    sheet.className = 'ref-trade-sheet ref-dash-sheet'
    sheet.setAttribute('role', 'dialog')
    sheet.setAttribute('aria-label', title)
    sheet.innerHTML = `
      <div class="ref-trade-handle"></div>
      <div class="ref-trade-head">
        <div class="ref-trade-title">${escapeHtml(title)}</div>
        <button type="button" class="ref-trade-close" data-sheet-close aria-label="${escapeHtml(i18n.t('v4_home_sheet_close'))}">✕</button>
      </div>
      <div class="ref-dash-sheet__body"></div>`
    sheet.querySelector<HTMLElement>('.ref-dash-sheet__body')?.appendChild(body)
    overlay.appendChild(sheet)
    let cleanup: (() => void) | null = null
    const close = () => { overlay.remove(); cleanup?.(); cleanup = null }
    cleanup = registerSheetDismiss(close)
    overlay.addEventListener('click', (ev) => {
      const t = ev.target as HTMLElement
      if (t === overlay || t.closest('[data-sheet-close]')) close()
    })
    document.body.appendChild(overlay)
  }

  private netWorthBody(s: GameState): HTMLElement {
    const wrap = document.createElement('div')
    const rep = Math.round(s.reputation)
    const bd = s.netWorthBreakdown()
    const nw = Math.round(bd.total)
    const cash = Math.round(bd.cash)
    // Satırlar motorun netWorthBreakdown()'ından; toplamları üstteki toplama eşittir (yuvarlama artığı firma satırında).
    const rounded = { cash, deposit: Math.round(bd.deposit), bonds: Math.round(bd.bonds), stocks: Math.round(bd.stocks), commodities: Math.round(bd.commodities), debt: Math.round(bd.debt) }
    const firmsValue = nw - rounded.cash - rounded.deposit - rounded.bonds - rounded.stocks - rounded.commodities + rounded.debt
    const comp: { k: string; v: number }[] = [
      { k: 'v4_home_nw_cash', v: rounded.cash },
      { k: 'hfix_nw_deposit', v: rounded.deposit },
      { k: 'hfix_nw_bonds', v: rounded.bonds },
      { k: 'hfix_nw_stocks', v: rounded.stocks },
      { k: 'hfix_nw_commodities', v: rounded.commodities },
      { k: 'hfix_nw_firms', v: firmsValue },
      { k: 'hfix_nw_loan', v: -rounded.debt },
    ].filter((c) => c.v !== 0 || c.k === 'v4_home_nw_cash' || c.k === 'hfix_nw_firms')
    const compHtml = comp.map((c) => `<div class="ref-dash-sheet__row"><span>${escapeHtml(i18n.t(c.k as Key))}</span><b class="${c.v < 0 ? 'is-neg' : ''}">${c.v < 0 ? '−' : ''}${fmtMoney(Math.abs(c.v))}</b></div>`).join('')
    // Gerçek geçmiş: motorun kaydettiği net servet örnekleri (uydurma eğri yok). Yeterli kayıt yoksa grafik yerine açıklama.
    const hist = (s.netWorthHistory ?? []).slice(-10)
    const trend = hist.length >= 2 ? [...hist.slice(0, -1), nw] : []
    const chartHtml = trend.length >= 2
      ? `<div class="ref-dash-sheet__total-lbl">${escapeHtml(fmt('hfix_nw_chart_fmt', { n: trend.length }))}</div>
         <div class="ref-dash-sheet__chart">${areaChartSvg(trend, token('--r-teal', '#13B8A6'), 320, 70)}</div>`
      : `<p class="ref-dash-sheet__note">${escapeHtml(i18n.t('hfix_nw_chart_none'))}</p>`
    // Risk paneli yalnız anlamlıysa (yasa dışı iş ya da borç): aksi halde bilgi taşımaz.
    const illegal = PRODUCERS.some((p) => p.illegal && (s.producers[p.id] ?? 0) > 0)
    const indebted = (s.bank?.loan ?? 0) > 0
    let riskHtml = ''
    if (illegal || indebted) {
      const raidRisk = Math.max(8, Math.min(58, Math.round(58 - rep * 0.5)))
      const cashRatio = nw > 0 ? cash / nw : 1
      const liquidityRisk = Math.max(5, Math.min(55, Math.round(55 - cashRatio * 100)))
      const avgRisk = (raidRisk + liquidityRisk) / 2
      const badge = avgRisk < 25 ? { cls: 'ok', txt: i18n.t('ref_dash_low_risk_badge') }
                  : avgRisk < 42 ? { cls: 'warn', txt: i18n.t('ref_dash_medium_risk_badge') }
                  : { cls: 'danger', txt: i18n.t('ref_dash_high_risk_badge') }
      const fill = (v: number): string => v < 25 ? 'high' : v < 45 ? 'medium' : 'low'
      riskHtml = `
        <div class="ref-risk-panel">
          <div class="ref-risk-panel__head">
            <span>🛡️ ${i18n.t('ref_dash_risk_panel_title')} <span class="ref-est-tag">${i18n.t('ref_dash_estimated_tag')}</span></span>
            <span class="ref-risk-panel__badge ${badge.cls}">${badge.txt}</span>
          </div>
          <div class="ref-risk-bars">
            <div class="ref-risk-item">
              <div class="ref-risk-item__lbl"><span>${i18n.t('ref_dash_raid_risk_label')}</span><span>${raidRisk}%</span></div>
              <div class="ref-perf-track"><div class="ref-perf-fill ${fill(raidRisk)}" style="width:${raidRisk}%"></div></div>
            </div>
            <div class="ref-risk-item">
              <div class="ref-risk-item__lbl"><span>${i18n.t('ref_dash_liquidity_risk_label')}</span><span>${liquidityRisk}%</span></div>
              <div class="ref-perf-track"><div class="ref-perf-fill ${fill(liquidityRisk)}" style="width:${liquidityRisk}%"></div></div>
            </div>
          </div>
        </div>`
    }
    wrap.innerHTML = `
      <div class="ref-dash-sheet__total">
        <span class="ref-dash-sheet__total-lbl">${escapeHtml(i18n.t('v4_home_total'))}</span>
        <span class="ref-dash-sheet__total-val">${fmtMoney(nw)}</span>
      </div>
      <p class="ref-dash-sheet__note">${escapeHtml(i18n.t('ref_dash_wealth_sub'))}</p>
      <div class="ref-dash-sheet__rows">${compHtml}</div>
      <p class="ref-dash-sheet__note">${escapeHtml(i18n.t('v4_home_nw_rep'))}: ${rep} · ${escapeHtml(reputationLabel(rep))} (${escapeHtml(i18n.t('hfix_nw_rep_note'))})</p>
      ${chartHtml}
      ${riskHtml}`
    return wrap
  }

  private incomeBody(s: GameState): HTMLElement {
    const wrap = document.createElement('div')
    const b = s.dailySettlementBreakdown()
    const total = Math.round(b.total)
    const lines = b.lines.filter((l) => Math.round(l.value) !== 0)
    const positives = lines.filter((l) => l.value > 0)
    const gross = positives.reduce((a, l) => a + l.value, 0)
    const palette = [token('--r-teal', '#13B8A6'), token('--r-gold', '#F6A609'), token('--r-accent', '#2563EB'), token('--r-fill', '#0F766E'), token('--r-muted', '#64748B')]
    const labelOf = (key: string) => i18n.t(key as Key)
    const donut = positives.length
      ? `<div class="ref-dash-sheet__donut">
          ${donutSvg(positives.map((l, i) => ({ value: l.value, color: palette[i % palette.length] })), 96, 16)}
          <div class="ref-dash-sheet__leg">${positives.map((l, i) => `
            <div class="ref-dash-sheet__leg-row">
              <span class="ref-dash-sheet__leg-dot" style="background:${palette[i % palette.length]}"></span>
              <span class="ref-dash-sheet__leg-lbl">${escapeHtml(labelOf(l.labelKey))}</span>
              <span class="ref-dash-sheet__leg-val">${gross > 0 ? Math.round((l.value / gross) * 100) : 0}%</span>
            </div>`).join('')}
          </div>
        </div>`
      : ''
    const rows = lines.map((l) => `
      <div class="ref-dash-sheet__row"><span>${escapeHtml(labelOf(l.labelKey))}</span><b class="${l.value > 0 ? 'is-pos' : 'is-neg'}">${signed(l.value)}</b></div>`).join('')
    const unit = i18n.t('v4_home_income_unit')
    // UI-FIX 8: gelirin açıklaması — etkin süreli bonuslar (engine activeTimedMultipliers) kalan süreleriyle.
    const timed = s.activeTimedMultipliers()
    const timedHtml = timed.length
      ? `<div class="ref-dash-sheet__total-lbl">${escapeHtml(i18n.t('v4_tm_title'))}</div>`
        + timed.map((t) => `<div class="ref-dash-sheet__row"><span>${escapeHtml(i18n.t(`v4_tm_${t.id}` as Key))} ×${Number(t.factor.toFixed(2))}</span><b class="is-pos">${fmtRemain(t.remainingMs)}</b></div>`).join('')
      : ''
    // Dönemsel kalemler (aylık gider, kira, faiz…): günlüğe ÇEVRİLMİŞ karşılığıyla ayrı bölüm; toplama dahil DEĞİL.
    const periodic = b.periodic.filter((x) => Math.round(x.value) !== 0)
    const periodicHtml = periodic.length
      ? `<div class="ref-dash-sheet__total-lbl">${escapeHtml(i18n.t('hfix_periodic_title'))}</div>`
        + periodic.map((x) => `<div class="ref-dash-sheet__row"><span>${escapeHtml(labelOf(x.labelKey))}</span><b class="${x.value > 0 ? 'is-pos' : 'is-neg'}">${signed(x.value)} <small>(≈ ${signed(x.perDay)}${unit})</small></b></div>`).join('')
        + `<p class="ref-dash-sheet__note">${escapeHtml(i18n.t('hfix_periodic_note'))}</p>`
      : ''
    // Üstteki toplam = ana sayfadaki sayının aynısı; kalemler bu toplama eşittir (dailySettlementBreakdown).
    wrap.innerHTML = `
      <div class="ref-dash-sheet__total">
        <span class="ref-dash-sheet__total-lbl">${escapeHtml(i18n.t('v4_home_total'))}</span>
        <span class="ref-dash-sheet__total-val ${total > 0 ? 'is-pos' : total < 0 ? 'is-neg' : ''}">${signed(total)}${unit}</span>
      </div>
      ${lines.length ? `${donut}<div class="ref-dash-sheet__rows">${rows}</div>` : `<p class="ref-dash-sheet__empty">${escapeHtml(i18n.t('v4_home_inc_empty'))}</p>`}
      ${periodicHtml}
      ${timedHtml}
      <p class="ref-dash-sheet__note">${escapeHtml(i18n.t('v4_home_inc_note'))}</p>`
    return wrap
  }

  private goalsBody(s: GameState): HTMLElement {
    const wrap = document.createElement('div')
    const goals = orderGoals(buildGoals(s, netWorthOf(s)))
    wrap.innerHTML = goals.length
      ? goals.map((g) => `
          <div class="ref-dash-sheet__goal">
            <div class="ref-dash-sheet__goal-top">
              <span class="ref-dash-sheet__goal-name">${escapeHtml(`${g.ico} ${g.name}`)}</span>
              <span class="ref-dash-sheet__goal-pct">${fmt('hfix_pct_fmt', { n: g.pct })}</span>
            </div>
            <span class="ref-dash-sheet__goal-bar"><span style="width:${g.pct}%"></span></span>
            <span class="ref-dash-sheet__goal-meta">${escapeHtml(g.metaA)}</span>
          </div>`).join('')
      : `<p class="ref-dash-sheet__empty">—</p>`
    return wrap
  }

  // ── Yenileme ───────────────────────────────────────────────────────────────

  /** Canlı GameState'ten tüm bloğu tazeler (DOM'u gereksiz yere kurmadan). */
  refresh(state: GameState): void {
    this.state = state
    state.ensureDailyPlan()
    this.renderHero(state)
    this.renderLogin(state)
    this.refreshDailyPanel(state)
    this.renderToday(state)
    this.renderFeed()
  }

  onShow(): void {
    if (this.state) this.refresh(this.state)
  }
}
