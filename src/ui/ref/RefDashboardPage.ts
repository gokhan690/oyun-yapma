import './pages/dashboard.css'
import { RefKpiStrip, type KpiItem } from './RefKpiStrip'
import { sectionTitle, ua, areaChartSvg, donutSvg, fmtMoney, fmtMoneyTrim, refToast } from './refShared'
import { REF_ASSETS_V2_GENERIC } from './refAssetsV2Generic'
import { reputationLabel } from '../../game/Reputation'
import { i18n, fmt } from '../../i18n'
import type { RefDashboardVM } from './refAppDataAdapter'
import type { RefPage } from './RefApp'
import type { RefNavTab } from './RefBottomNav'
import type { GameState } from '../../game/GameState'
import { moneySourceLabelKey, type MoneyTransaction, type MoneySource } from '../../game/MoneyLedger'
import { PRODUCERS, producerName } from '../../game/Economy'
import { computeNextActions, readyDailyTaskIds, type NextAction, type NbaMissing } from '../../game/NextBestAction'
import { runRemainingCareerChores, buyWellbeingWithToast } from './RefCareerPage'
import { openConfirmSheet } from './RefFirmDetailPage'
import { claimAllReady } from './extras/opportunities'
import { WELLBEING_ACTIVITIES, wellbeingName, type WellbeingActivityId } from '../../game/Lifestyle'
import { DISEASES, diseaseName } from '../../game/Diseases'
import { buildRefViewModel } from './refAppDataAdapter'
import {
  TASK_DEFS, TASK_SEQUENTIAL_DEPS,
  type DailyPlanState, type DailyTaskId,
  DAILY_BONUS_REPUTATION, dailyCompletionBonusAmount,
  taskLabel, taskDesc,
} from '../../game/DailyPlan'

/** Yan ayrıntılar (donut/risk/KPI/grafik) ve hedefler için VM yeniden kurma aralığı. */
const VM_REFRESH_MS = 1500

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

/** Aynı düğmeye 300 ms içinde ikinci dokunuş yok sayılır (çift dokunuş koruması). */
const TAP_GUARD_MS = 300

/**
 * Gerçek servet (motorun tanımı): nakit + hisse + banka − borç (`financeNetWorth`) + firmaların
 * alış bedeli. Firma alımı nakitten düşeni firma kalemine ekler → yatırım yapınca değer DÜŞMEZ.
 * (Seviye/yükseltme harcamaları gider sayılır.) Motor ileride tek fonksiyon sunarsa o kullanılır.
 */
function wealthOf(state: GameState): number {
  const eng = (state as unknown as { empireNetWorth?: () => number }).empireNetWorth
  if (typeof eng === 'function') return Math.round(eng.call(state))
  let firms = 0
  for (const p of PRODUCERS) {
    const owned = state.producers[p.id] ?? 0
    if (owned > 0) firms += state.producerCostFor(p, 0, owned)
  }
  return Math.round(state.financeNetWorth() + firms)
}

/** "Günlük net gelir": motorun günlük yerleşimde KREDİLEDİĞİ tutar (başlıktakiyle aynı kaynak: dailySettlementBreakdown().total). */
function dailyNetIncome(state: GameState): number {
  try { return Math.round(state.dailySettlementBreakdown().total) } catch { return Math.round(state.incomePerDay()) }
}

const WEALTH_MILESTONES = [1_000, 10_000, 100_000, 1_000_000, 10_000_000, 100_000_000, 1_000_000_000, 10_000_000_000, 100_000_000_000, 1_000_000_000_000]

/** Ana sayfa hedefleri: gerçek servetten, kullanıcıya görünen biçimle (adaptör hedeflerinin yerine). */
function buildGoals(state: GameState, wealth: number): RefDashboardVM['goals'] {
  const goals: RefDashboardVM['goals'] = []
  const nextMs = WEALTH_MILESTONES.find((m) => wealth < m)
  if (nextMs) {
    goals.push({
      ico: '💎',
      name: fmt('ref_goal_wealth_fmt', { amount: fmtMoneyTrim(nextMs) }),
      pct: Math.min(100, Math.round((wealth / nextMs) * 100)),
      metaA: `${fmtMoneyTrim(wealth)} / ${fmtMoneyTrim(nextMs)}`,
    })
  }
  const cities = state.cities?.unlocked.length ?? 1
  if (cities < 5) {
    goals.push({
      ico: '🏙️', name: i18n.t('ref_goal_city_unlock'),
      pct: Math.min(100, Math.round((cities / 5) * 100)),
      metaA: (i18n.tRaw('ref_goal_cities_meta') ?? '{count} / 5').replace('{count}', String(cities)),
    })
  }
  // Kariyer / ilk firma hedefi: yalnız kilit hâlâ kapalıysa (zengin oyuncu işten ayrılınca çıkmaz).
  if (!state.career.isEntrepreneur) {
    const lock = state.firmsPurchaseLockStatus()
    if (lock.locked) {
      if (!lock.jobSelected) {
        goals.push({ ico: '💼', name: i18n.t('ref_goal_pick_job'), pct: 0, metaA: i18n.t('ref_goal_pick_job_meta') })
      } else {
        const a = Math.min(100, Math.round((lock.actions / lock.actionsNeeded) * 100))
        const i = Math.min(100, Math.round((lock.income / lock.incomeNeeded) * 100))
        goals.push({
          ico: '🏢', name: i18n.t('ref_goal_first_firm'), pct: Math.max(a, i),
          metaA: a >= i
            ? `${lock.actions} / ${lock.actionsNeeded} ${i18n.t('ref_goal_first_firm_actions_unit')}`
            : `${fmtMoneyTrim(lock.income)} / ${fmtMoneyTrim(lock.incomeNeeded)}`,
        })
      }
    }
  }
  return goals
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

type QuickAct = 'new_firm' | 'open_city' | 'market' | 'achievements'
function buildQuickActions(): { asset: string; label: string; act: QuickAct }[] {
  return [
    { asset: REF_ASSETS_V2_GENERIC.upgrades.franchise,      label: i18n.t('ref_dash_new_firm_button'),     act: 'new_firm' },
    { asset: REF_ASSETS_V2_GENERIC.upgrades.cityExpansion,  label: i18n.t('ref_dash_open_city_button'),    act: 'open_city' },
    { asset: REF_ASSETS_V2_GENERIC.upgrades.marketAnalysis, label: i18n.t('ref_dash_market_button'),       act: 'market' },
    { asset: REF_ASSETS_V2_GENERIC.achievements.cupGold,    label: i18n.t('ref_dash_achievements_button'), act: 'achievements' },
  ]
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

/** Tek bir para hareketini görsel feed satırına çevirir. */
function feedRowFromTx(tx: MoneyTransaction) {
  const sign = tx.direction === 'credit' ? '+' : '-'
  const amount = `${sign}${fmtMoney(Math.abs(tx.amount))}`
  let label = i18n.t(moneySourceLabelKey(tx.source) as Parameters<typeof i18n.t>[0])
  // Okunabilir bir ayrıntı varsa ekle (yalnızca gerçek metadata'dan; uydurma yok).
  const md = tx.metadata
  let detail = ''
  if (md) {
    if (typeof md.firm === 'string') {
      const def = PRODUCERS.find((p) => p.id === md.firm)
      if (def) detail = producerName(def)
    } else if (md.kind === 'daily_task' && typeof md.id === 'string') {
      const def = TASK_DEFS.find((d) => d.id === md.id)
      if (def) detail = taskLabel(def)
    }
  }
  if (detail) label = `${label} · ${detail}`
  return {
    ico: FEED_SOURCE_ICON[tx.source] ?? (tx.direction === 'credit' ? '💰' : '💸'),
    cls: tx.direction === 'credit' ? 'up' : 'down',
    amt: amount,
    txt: label,
    time: `${i18n.t('game_day')} ${tx.gameDay}`,
  }
}

// Bu kaynaklar HER oyun gününde (12 gerçek saniyede bir) otomatik yazılır:
// pasif iş geliri ve maaş ayarlaması. Akışta bırakılırsa 8 satırlık pencere
// birkaç dakikada tamamen bunlarla dolup gerçek eylemleri (firma alımı,
// yükseltme, kariyer aksiyonu...) dışarı iter — "son aktivitelerde her şey
// yazmıyor" şikayetinin sebebi buydu. Toplamları zaten dailySettlementBreakdown
// + 'day_settled' toast'ında görünüyor; bu akış GERÇEK eylemler için.
const RECURRING_SETTLEMENT_SOURCES: ReadonlySet<MoneySource> = new Set([
  'daily_business_income', 'career_salary', 'manager_salary',
])

/* Aktivite akışı — canlı GameState para hareketi geçmişinden (son işlemler önce). */
function buildFeed(state?: GameState) {
  const txs = state?.moneyTransactions?.filter((t) => !RECURRING_SETTLEMENT_SOURCES.has(t.source))
  if (!txs || txs.length === 0) {
    return [{ ico: '🏆', cls: 'muted', amt: '', txt: i18n.t('ref_dash_no_activity'), time: '—' }]
  }
  return txs.slice(-8).reverse().map(feedRowFromTx)
}

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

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

  private kpi!: RefKpiStrip
  private heroValEl?: HTMLElement
  private heroMetaEl?: HTMLElement
  private heroRepEl?: HTMLElement
  private state?: GameState
  private dailyPanelEl: HTMLElement | null = null
  private lastDailyPanelSig = ''
  private feedEl: HTMLElement | null = null
  private coachEl!: HTMLElement
  private coachSig = ''
  private coachActions: NextAction[] = []
  private goalEl!: HTMLElement
  private detailsEl!: HTMLDetailsElement
  private detailsBody!: HTMLElement
  private lastVmAt = 0
  private lastGoalSig = ''
  private vmTimer = 0
  private lastTapKey = ''
  private lastTapAt = 0
  /** Harcamalı yerinde eylemden sonra kısa süre ikinci dokunuş yok sayılır (liste yeniden kurulunca aynı düğmeye kazara basmayı önler). */
  private busyUntil = 0

  constructor(vm?: RefDashboardVM, state?: GameState, onPersist?: () => void) {
    this.state = state
    this.onPersist = onPersist
    const d = vm ?? buildMockDashboard()
    this.el = document.createElement('div')
    this.el.className = 'ref-page ref-dash-page'

    // "Sıradaki hamle" koç kartı — sayfanın en üstü
    this.coachEl = document.createElement('section')
    this.coachEl.className = 'ref-dash-coach'
    this.coachEl.setAttribute('aria-live', 'polite')
    this.el.appendChild(this.coachEl)
    this.coachEl.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-nba]')
      if (!btn) return
      const a = this.coachActions[Number(btn.dataset.nba)]
      if (Date.now() < this.busyUntil) return
      if (a && this.tapOk('nba:' + a.id)) this.performAction(a)
    })

    // Kompakt hero: servet + günlük gelir + nakit
    const hero = document.createElement('div')
    hero.className = 'ref-dash-hero'
    hero.innerHTML = `
      <div class="ref-dash-hero__lbl">${i18n.t('ref_dash_wealth_lbl')}</div>
      <div class="ref-dash-hero__val">${fmtMoney(state ? wealthOf(state) : d.netWorth)}</div>
      <div class="ref-dash-hero__sub">${i18n.t('ref_dash_wealth_sub')}</div>
      <div class="ref-dash-hero__row">
        <span class="ref-dash-hero__chip ref-dash-hero__chip--rep">⭐ ${d.reputation}</span>
        <span class="ref-dash-hero__chip ref-dash-hero__chip--meta">${fmt('ref_dash_firms_cities_fmt', { firms: String(d.firmCount), cities: String(d.cityCount) })}</span>
      </div>
    `
    this.el.appendChild(hero)
    this.heroValEl = hero.querySelector<HTMLElement>('.ref-dash-hero__val') ?? undefined
    this.heroMetaEl = hero.querySelector<HTMLElement>('.ref-dash-hero__chip--meta') ?? undefined
    this.heroRepEl = hero.querySelector<HTMLElement>('.ref-dash-hero__chip--rep') ?? undefined

    // Bugünün Hamleleri paneli — title only inside panel (no external sectionTitle)
    this.dailyPanelEl = document.createElement('div')
    this.dailyPanelEl.className = 'ref-daily-panel ref-card-soft'
    this.el.appendChild(this.dailyPanelEl)
    this.el.addEventListener('click', (e) => this.handleDailyClick(e))

    // Hızlı işlemler
    this.el.appendChild(sectionTitle(i18n.t('ref_dash_quick_actions_title')))
    const quick = document.createElement('div')
    quick.className = 'ref-quick-grid'
    for (const q of buildQuickActions()) {
      const tile = document.createElement('button')
      tile.className = 'ref-quick-tile'
      tile.type = 'button'
      tile.title = q.label
      tile.setAttribute('aria-label', q.label)
      tile.innerHTML = `<img src="${ua(q.asset)}" alt="" class="ref-quick-tile__img"><span>${q.label}</span>`
      tile.addEventListener('click', () => {
        if (!this.tapOk('quick:' + q.act)) return
        // Gerçek navigasyon — RefApp callback'leri üzerinden (sahte DOM click yok).
        switch (q.act) {
          case 'new_firm':     if (this.onQuickNewFirm) this.onQuickNewFirm(); else this.navigate('firms'); break
          case 'open_city':    if (this.onQuickOpenCity) this.onQuickOpenCity(); else this.navigate('empire'); break
          case 'market':       this.navigate('market'); break
          case 'achievements': this.onOpenAchievements?.(); break
        }
      })
      quick.appendChild(tile)
    }
    this.el.appendChild(quick)

    // Sıradaki hedefler (gerçek ilerleme — refresh'te tazelenir)
    this.goalEl = document.createElement('div')
    this.goalEl.className = 'ref-card-soft ref-dash-goal'
    this.el.appendChild(this.goalEl)
    this.renderGoals(state ? buildGoals(state, wealthOf(state)) : d.goals)

    // Aktivite akışı (canlı para hareketi geçmişi)
    this.el.appendChild(sectionTitle(i18n.t('ref_dash_recent_activities_title')))
    const feed = document.createElement('div')
    feed.className = 'ref-feed'
    this.feedEl = feed
    this.renderFeed()
    this.el.appendChild(feed)

    // Detaylar (katlanır): KPI, net değer grafiği, gelir kaynakları, risk
    this.detailsEl = document.createElement('details')
    this.detailsEl.className = 'ref-dash-details'
    const summary = document.createElement('summary')
    summary.className = 'ref-dash-details__sum'
    summary.textContent = `📊 ${i18n.t('ref_dash_nba_details_title')}`
    this.detailsEl.appendChild(summary)
    this.detailsBody = document.createElement('div')
    this.detailsBody.className = 'ref-dash-details__body'
    this.detailsEl.appendChild(this.detailsBody)
    this.el.appendChild(this.detailsEl)
    this.kpi = new RefKpiStrip(this.kpiItems(d))
    this.renderDetails(d)
    this.detailsEl.addEventListener('toggle', () => {
      if (this.detailsEl.open && this.state) this.refreshVm(this.state, true)
    })

    if (state) this.renderCoach(state)
    else this.renderCoachEmpty()
  }

  // ── Koç kartı ──────────────────────────────────────────────────────────────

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

  private performAction(a: NextAction): void {
    const t = a.target
    const s = this.state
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
      case 'buy': this.doBuy(t.producerId); break
      case 'level': this.doLevel(t.producerId); break
      case 'rest': this.doRest(t.activityId); break
      case 'treat': this.doTreat(t.diseaseId); break
    }
    if (s) {
      this.lastDailyPanelSig = ''
      this.refreshDailyPanel()
      this.renderCoach(s)
      this.renderFeed()
    }
  }

  /** Alınabilir günlük görev ödülleri (+ hepsi alınınca günün bonusu): bedelsiz, karar gerektirmez. Kaç ödül alındığını döndürür. */
  private claimReadyDaily(s: GameState): number {
    let n = 0
    for (let guard = 0; guard < 8; guard++) {
      const id = readyDailyTaskIds(s)[0]
      if (!id || !s.claimDailyTask(id)) break
      n++
    }
    const plan = s.dailyPlan
    if (plan && plan.taskIds.length === 4 && !plan.completionBonusClaimed && plan.taskIds.every((i) => plan.claimed.includes(i))) {
      if (s.claimDailyCompletionBonus()) n++
    }
    return n
  }

  /**
   * Bugün kalan kariyer hamlelerinin hepsi (Kariyer sayfasındaki "Kalan N aksiyonu yap" ile aynı yardımcı).
   * Hamleler biter bitmez bekleyen ödüller (günlük görevler, günün bonusu, ödül merkezi) de aynı dokunuşta alınır: bedelsiz,
   * karar gerektirmeyen "Al" dokunuşları ayrı bir adım olmaz.
   */
  private doChores(): void {
    const s = this.state
    if (!s) return
    const res = runRemainingCareerChores(s)
    if (res.n > 0 && res.toast) {
      let claimed = this.claimReadyDaily(s)
      try { claimed += claimAllReady(s) } catch { /* ödül merkezi okunamadı */ }
      refToast(claimed > 0 ? `${res.toast} · 🎁 ×${claimed}` : res.toast, 'ok')
      this.onPersist?.()
    } else refToast('⚠️ ' + i18n.t('ref_career_toast_action_used'), 'err')
  }

  /** Günlük görev ödülleri + günün bonusu + ödül merkezi: hepsini tek dokunuşta al. Hiçbiri alınamazsa ödül sayfasını aç. */
  private doClaimAll(): void {
    const s = this.state
    if (!s) return
    const m0 = s.money
    let n = this.claimReadyDaily(s)
    try { n += claimAllReady(s) } catch { /* ödül merkezi okunamadı */ }
    if (n > 0) {
      const gain = Math.round(s.money - m0)
      refToast(fmt('ref_rw_claimed_toast_fmt', { reward: gain > 0 ? `×${n} · +${fmtMoney(gain)}` : `×${n}` }), 'ok')
      this.onPersist?.()
    } else {
      this.el.dispatchEvent(new CustomEvent('ref-open', { bubbles: true, detail: { page: 'achievements' } }))
    }
  }

  /** En iyi hamle: 1 adet satın al (tek adet → Firmalar sayfasındaki gibi onay yok; çoklu alım orada onaylı kalır). */
  private doBuy(producerId: string): void {
    const s = this.state
    const def = PRODUCERS.find((p) => p.id === producerId)
    if (!s || !def) return
    this.busyUntil = Date.now() + 600
    if (s.buyProducer(def.id, 1)) {
      refToast(`${def.emoji} ${fmt('firms_toast_bought_fmt', { name: producerName(def), qty: '1' })}`, 'ok')
      this.onPersist?.()
    } else refToast(i18n.t('firms_toast_buy_failed'), 'err')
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
        this.lastDailyPanelSig = ''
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
        this.lastDailyPanelSig = ''
        this.refresh(s)
      },
    })
  }

  private actionParams(a: NextAction): Record<string, string | number> {
    const p: Record<string, string | number> = { ...a.params }
    for (const [k, v] of Object.entries(a.money)) p[k] = fmtMoney(v)
    // Stres önizlemesi: eşik aşılıyorsa gelir cezası uyarısı
    if ('penaltyPct' in p) p.warn = Number(p.penaltyPct) > 0 ? ` ⚠ ${fmt('ref_career_penalty_now_fmt', { pct: String(p.penaltyPct) })}` : ''
    return p
  }

  private missingHtml(m: NbaMissing | undefined): string {
    if (!m) return ''
    if (m.kind === 'money') {
      const eta = m.etaDays == null ? '' : ` · ${m.etaDays <= 1 ? i18n.t('ref_dash_nba_eta_soon') : fmt('ref_dash_nba_eta', { days: m.etaDays })}`
      return esc(`${fmt('ref_dash_nba_missing_money', { amount: fmtMoney(m.amount) })}${eta}`)
    }
    if (m.kind === 'progress') {
      const pct = Math.max(0, Math.min(100, Math.round((m.cur / m.need) * 100)))
      return `<span class="ref-dash-coach__prog"><span style="width:${pct}%"></span></span><span>${esc(fmt('ref_dash_nba_progress', { cur: m.cur, need: m.need }))}</span>`
    }
    return esc(fmt('ref_dash_nba_wait_in', { sec: m.seconds }))
  }

  private renderCoachEmpty(): void {
    this.coachEl.innerHTML = ''
  }

  /** Öneri listesini state'ten kurar; yapı değişmediyse DOM'u yeniden kurmadan metinleri tazeler. */
  private renderCoach(s: GameState): void {
    const list = computeNextActions(s).slice(0, 3)
    this.coachActions = list
    const sig = list.map((a) => `${a.id}|${a.ready ? 1 : 0}|${a.inPlace ? 1 : 0}|${a.ctaKey}|${a.missing?.kind ?? ''}`).join(';')
    if (sig !== this.coachSig) {
      this.coachSig = sig
      const [p, ...rest] = list
      if (!p) { this.renderCoachEmpty(); return }
      this.coachEl.innerHTML = `
        <div class="ref-dash-coach__kicker">${i18n.t('ref_dash_nba_title')}</div>
        <div class="ref-dash-coach__main">
          <span class="ref-dash-coach__ico" aria-hidden="true">${p.emoji}</span>
          <div class="ref-dash-coach__txt">
            <div class="ref-dash-coach__title" data-f="title0"></div>
            <div class="ref-dash-coach__desc" data-f="desc0"></div>
            <div class="ref-dash-coach__need" data-f="need0"></div>
          </div>
        </div>
        ${p.ready
          ? `<button type="button" class="ref-btn ref-dash-coach__cta" data-nba="0">${esc(i18n.t(p.ctaKey))}</button>`
          : `<div class="ref-dash-coach__wait" role="status">⏳ ${esc(i18n.t('ref_dash_nba_waiting'))}</div>`}
        ${rest.length ? `<div class="ref-dash-coach__then">${i18n.t('ref_dash_nba_next_up')}</div>` : ''}
        ${rest.map((a, i) => {
          const act = a.inPlace && a.ready
          return `
          <button type="button" class="ref-dash-coach__row${act ? ' is-act' : ''}" data-nba="${i + 1}">
            <span class="ref-dash-coach__rico" aria-hidden="true">${a.emoji}</span>
            <span class="ref-dash-coach__rtxt">
              <span class="ref-dash-coach__rtitle" data-f="title${i + 1}"></span>
              ${act ? `<span class="ref-dash-coach__rdesc" data-f="desc${i + 1}"></span>` : ''}
              <span class="ref-dash-coach__rneed" data-f="need${i + 1}"></span>
            </span>
            ${act ? `<span class="ref-dash-coach__pill">${esc(i18n.t(a.ctaKey))}</span>` : '<span class="ref-dash-coach__go" aria-hidden="true">›</span>'}
          </button>`
        }).join('')}
      `
    }
    list.forEach((a, i) => {
      const q = (f: string) => this.coachEl.querySelector<HTMLElement>(`[data-f="${f}${i}"]`)
      const params = this.actionParams(a)
      const t = q('title'); if (t) t.textContent = fmt(a.titleKey, params)
      const d = q('desc'); if (d) d.textContent = fmt(a.descKey, params)
      const n = q('need')
      if (n) {
        const html = this.missingHtml(a.missing)
        if (n.innerHTML !== html) n.innerHTML = html
        n.hidden = !html
      }
    })
  }

  // ── Gövde ──────────────────────────────────────────────────────────────────

  private renderGoals(goals: RefDashboardVM['goals']): void {
    const sig = goals.map((g) => `${g.name}|${g.pct}|${g.metaA}`).join(';')
    if (sig === this.lastGoalSig) return
    this.lastGoalSig = sig
    this.goalEl.hidden = goals.length === 0
    this.goalEl.innerHTML = `
      <div class="ref-card-soft__title">${i18n.t('ref_dash_next_goals')}</div>
      ${goals.map((g) => `
        <div class="ref-goal-item">
          <div class="ref-goal-head"><span class="ref-goal-name">${g.ico} ${g.name}</span><span class="ref-goal-pct">%${g.pct}</span></div>
          <div class="ref-perf-track"><div class="ref-perf-fill ${g.pct >= 70 ? 'high' : 'medium'}" style="width:${g.pct}%"></div></div>
          <div class="ref-goal-meta">${g.metaA}</div>
        </div>`).join('')}
    `
  }

  /** Katlanır "Detaylar" bölümünü kurar: KPI + grafik + gelir kaynakları + (ilgiliyse) risk. */
  private renderDetails(d: RefDashboardVM): void {
    const body = this.detailsBody
    body.innerHTML = ''
    this.kpi.update(this.kpiItems(d))
    body.appendChild(this.kpi.el)

    const chart = document.createElement('div')
    chart.className = 'ref-card-soft ref-dash-chart'
    chart.innerHTML = `
      <div class="ref-card-soft__title">${i18n.t('ref_dash_income_trend')}</div>
      <div class="ref-dash-chart__svg">${areaChartSvg(d.netWorthTrend, 'currentColor', 320, 70)}</div>`
    body.appendChild(chart)

    const donutCard = document.createElement('div')
    donutCard.className = 'ref-card-soft ref-dash-donut'
    donutCard.innerHTML = `
      <div class="ref-card-soft__title-row">
        <span class="ref-card-soft__title">${i18n.t('ref_dash_income_sources')}</span>
        <span class="ref-dash-donut__total">${fmtMoney(this.state ? dailyNetIncome(this.state) : d.dailyIncome)} ${i18n.t('ref_dash_per_day_unit')}</span>
      </div>
      <div class="ref-dash-donut__body">
        ${donutSvg(d.incomeSources, 96, 17)}
        <div class="ref-donut-legend">
          ${d.incomeSources.map(s => `
            <div class="ref-legend-row">
              <span class="ref-legend-dot" style="background:${s.color}"></span>
              <span class="ref-legend-lbl">${s.label}</span>
              <span class="ref-legend-bar"><span style="width:${Math.min(100, s.value * 2)}%;background:${s.color}"></span></span>
              <span class="ref-legend-val">${fmt('ref_dash_percent_fmt', { value: String(s.value) })}</span>
            </div>`).join('')}
        </div>
      </div>`
    body.appendChild(donutCard)

    // Risk paneli — yalnız anlamlıysa: yasa dışı iş ya da borç varken. Aksi halde bilgi taşımaz.
    const s = this.state
    const illegal = s ? PRODUCERS.some((p) => p.illegal && (s.producers[p.id] ?? 0) > 0) : false
    const indebted = s ? (s.bank?.loan ?? 0) > 0 : false
    if (!s || illegal || indebted) {
      const raidRisk = Math.max(8, Math.min(58, Math.round(58 - d.reputation * 0.5)))
      const cashRatio = d.netWorth > 0 ? d.cash / d.netWorth : 1
      const liquidityRisk = Math.max(5, Math.min(55, Math.round(55 - cashRatio * 100)))
      const avgRisk = (raidRisk + liquidityRisk) / 2
      const riskBadge = avgRisk < 25 ? { cls: 'ok', txt: i18n.t('ref_dash_low_risk_badge') }
                      : avgRisk < 42 ? { cls: 'warn', txt: i18n.t('ref_dash_medium_risk_badge') }
                      : { cls: 'danger', txt: i18n.t('ref_dash_high_risk_badge') }
      const riskFill = (v: number): string => v < 25 ? 'high' : v < 45 ? 'medium' : 'low'
      const risk = document.createElement('div')
      risk.className = 'ref-risk-panel'
      risk.innerHTML = `
        <div class="ref-risk-panel__head">
          <span>🛡️ ${i18n.t('ref_dash_risk_panel_title')} <span class="ref-est-tag">${i18n.t('ref_dash_estimated_tag')}</span></span>
          <span class="ref-risk-panel__badge ${riskBadge.cls}">${riskBadge.txt}</span>
        </div>
        <div class="ref-risk-bars">
          <div class="ref-risk-item">
            <div class="ref-risk-item__lbl"><span>${i18n.t('ref_dash_raid_risk_label')}</span><span>${raidRisk}%</span></div>
            <div class="ref-perf-track"><div class="ref-perf-fill ${riskFill(raidRisk)}" style="width:${raidRisk}%"></div></div>
          </div>
          <div class="ref-risk-item">
            <div class="ref-risk-item__lbl"><span>${i18n.t('ref_dash_liquidity_risk_label')}</span><span>${liquidityRisk}%</span></div>
            <div class="ref-perf-track"><div class="ref-perf-fill ${riskFill(liquidityRisk)}" style="width:${liquidityRisk}%"></div></div>
          </div>
        </div>`
      body.appendChild(risk)
    }
  }

  /** Hedefler (+ açıksa detaylar) için VM'i throttle ederek yeniden kurar. */
  private refreshVm(state: GameState, force = false): void {
    const now = Date.now()
    // Hedefler ucuz ve her zaman günceldir (eskiden ~10 sn gecikiyordu).
    this.renderGoals(buildGoals(state, wealthOf(state)))
    if (!this.detailsEl.open) return
    if (!force && now - this.lastVmAt < VM_REFRESH_MS) {
      // Atlanan tazeleme kaybolmasın: son durum için bir kez daha dene.
      if (!this.vmTimer) this.vmTimer = window.setTimeout(() => { this.vmTimer = 0; if (this.state) this.refreshVm(this.state, true) }, VM_REFRESH_MS)
      return
    }
    this.lastVmAt = now
    let d: RefDashboardVM
    try { d = buildRefViewModel(state).dashboard } catch { return }
    this.renderDetails(d)
  }

  /** Para hareketi feed'ini canlı state'ten yeniden kurar (DOM içeriği yenilenir). */
  private renderFeed(): void {
    if (!this.feedEl) return
    this.feedEl.innerHTML = buildFeed(this.state).map(f => `
      <div class="ref-feed-row">
        <span class="ref-feed-ico">${f.ico}</span>
        <span class="ref-feed-main">
          <span class="ref-feed-txt ref-feed-txt--${f.cls}">${esc(f.txt)}</span>
          <span class="ref-feed-time">${f.time}</span>
        </span>
        ${f.amt ? `<span class="ref-feed-amt ref-feed-amt--${f.cls}">${f.amt}</span>` : ''}
      </div>
    `).join('')
  }

  onShow(): void {
    if (this.state) {
      this.state.ensureDailyPlan()
      this.refreshDailyPanel()
      this.renderCoach(this.state)
      this.refreshVm(this.state, true)
    }
  }

  private kpiItems(d: RefDashboardVM): KpiItem[] {
    return [
      { icon: '💎', label: i18n.t('ref_dash_wealth_lbl'), value: fmtMoney(this.state ? wealthOf(this.state) : d.netWorth), sub: i18n.t('ref_dash_net_worth_sub'), subDir: 'muted' },
      { icon: '💵', label: i18n.t('ref_dash_cash_label'),      value: fmtMoney(d.cash),     sub: i18n.t('ref_dash_cash_sub'),      subDir: 'muted' },
      { icon: '📈', label: i18n.t('ref_dash_total_daily_income_label'), value: fmtMoney(this.state ? dailyNetIncome(this.state) : d.dailyIncome), sub: i18n.t('ref_dash_income_sub'), subDir: 'up' },
      { icon: '⭐', label: i18n.t('ref_dash_reputation_label'), value: String(d.reputation), sub: d.reputationLabel, subDir: 'muted' },
    ]
  }

  /** Canlı GameState'ten para/servet/gelir/itibar değerlerini DOM kurmadan tazeler. */
  refresh(state: GameState): void {
    this.state = state
    const netWorth   = wealthOf(state)
    const cash       = Math.round(state.money)
    const income     = dailyNetIncome(state)
    const reputation = Math.round(state.reputation)
    const firmCount  = Object.values(state.producers).filter((c) => c > 0).length
    const cityCount  = state.cities?.unlocked.length ?? 0

    this.kpi.update([
      { icon: '💎', label: i18n.t('ref_dash_wealth_lbl'), value: fmtMoney(netWorth), sub: i18n.t('ref_dash_net_worth_sub'), subDir: 'muted' },
      { icon: '💵', label: i18n.t('ref_dash_cash_label'),      value: fmtMoney(cash),     sub: i18n.t('ref_dash_cash_sub'),      subDir: 'muted' },
      { icon: '📈', label: i18n.t('ref_dash_total_daily_income_label'), value: fmtMoney(income), sub: i18n.t('ref_dash_income_sub'), subDir: 'up' },
      { icon: '⭐', label: i18n.t('ref_dash_reputation_label'), value: String(reputation), sub: reputationLabel(reputation), subDir: 'muted' },
    ])
    if (this.heroValEl)    this.heroValEl.textContent = fmtMoney(netWorth)
    if (this.heroMetaEl)   this.heroMetaEl.textContent = fmt('ref_dash_firms_cities_fmt', { firms: String(firmCount), cities: String(cityCount) })
    if (this.heroRepEl)    this.heroRepEl.textContent = `⭐ ${reputation}`
    state.ensureDailyPlan()
    this.refreshDailyPanel()
    this.renderCoach(state)
    this.renderFeed()
    this.refreshVm(state)
  }

  // ── Günlük Plan panel ──────────────────────────────────────────────────────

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

  private refreshDailyPanel(): void {
    if (!this.dailyPanelEl || !this.state) return
    const plan = this.state.dailyPlan
    const sig = this.computeDailySig(plan)
    if (sig === this.lastDailyPanelSig) return
    this.lastDailyPanelSig = sig
    this.dailyPanelEl.innerHTML = this.buildDailyPanelHtml(plan)
  }

  private buildDailyPanelHtml(plan: DailyPlanState | null): string {
    if (!plan) return `<div class="ref-daily-empty">${i18n.t('ref_dash_loading_ellipsis')}</div>`

    const getTaskUIState = (taskId: DailyTaskId) => {
      if (plan.claimed.includes(taskId)) return 'claimed'
      const prereqId = TASK_SEQUENTIAL_DEPS[taskId]
      if (prereqId && plan.taskIds.includes(prereqId)) {
        const prereqDef = TASK_DEFS.find(d => d.id === prereqId)!
        if ((plan.progress[prereqId] ?? 0) < prereqDef.target) return 'blocked_by_previous'
      }
      const def = TASK_DEFS.find(d => d.id === taskId)!
      return (plan.progress[taskId] ?? 0) >= def.target ? 'ready_to_claim' : 'in_progress'
    }

    const doneCount = plan.taskIds.filter(id => {
      const s = getTaskUIState(id)
      return s === 'ready_to_claim' || s === 'claimed'
    }).length

    const taskRows = plan.taskIds.map(taskId => {
      const def = TASK_DEFS.find(d => d.id === taskId)!
      const uiState = getTaskUIState(taskId)

      let btnHtml = ''
      if (uiState === 'claimed') {
        btnHtml = `<button class="ref-btn ref-daily-btn ref-daily-btn--done" disabled>${i18n.t('ref_daily_btn_claimed')}</button>`
      } else if (uiState === 'ready_to_claim') {
        btnHtml = `<button class="ref-btn ref-daily-btn ref-daily-btn--claim" data-action="daily-claim:${taskId}">${fmt('ref_daily_claim_reward_fmt', { reward: String(def.reward) })}</button>`
      } else {
        const nt = DAILY_TASK_NAV_TARGETS[taskId]
        btnHtml = `<button class="ref-btn ref-daily-btn ref-daily-btn--go" data-action="daily-go:${nt.tab}:${nt.sub ?? ''}">${i18n.t('ref_daily_go_button')}</button>`
      }

      const prereqDef = TASK_DEFS.find(d => d.id === TASK_SEQUENTIAL_DEPS[taskId])
      const blockedNote = uiState === 'blocked_by_previous'
        ? `<div class="ref-daily-task-blocked">${i18n.t('ref_daily_blocked_prefix')} ${prereqDef ? taskLabel(prereqDef) : ''}</div>`
        : ''

      return `
        <div class="ref-daily-task-row ref-daily-task-row--${uiState}">
          <span class="ref-daily-task-icon">${uiState === 'claimed' ? '✅' : def.icon}</span>
          <div class="ref-daily-task-info">
            <div class="ref-daily-task-name">${taskLabel(def)}</div>
            <div class="ref-daily-task-desc">${taskDesc(def)}</div>
            ${blockedNote}
          </div>
          <div class="ref-daily-task-action">${btnHtml}</div>
        </div>`
    }).join('')

    const allClaimed = plan.taskIds.every(id => plan.claimed.includes(id))
    const bonusAmt = dailyCompletionBonusAmount(plan.taskIds)
    const bonusHtml = `
      <div class="ref-daily-bonus-row">
        <span class="ref-daily-bonus-label"><b>${fmt('ref_daily_bonus_all_fmt', { amount: String(bonusAmt), rep: String(DAILY_BONUS_REPUTATION) })}</b></span>
        ${allClaimed
          ? plan.completionBonusClaimed
            ? `<button class="ref-btn ref-daily-btn ref-daily-btn--done" disabled>${i18n.t('ref_daily_bonus_claimed_btn')}</button>`
            : `<button class="ref-btn ref-daily-btn ref-daily-btn--claim" data-action="daily-bonus">${i18n.t('ref_daily_bonus_action_btn')}</button>`
          : `<button class="ref-btn ref-daily-btn ref-daily-btn--done" disabled title="${fmt('ref_daily_bonus_all_fmt', { amount: String(bonusAmt), rep: String(DAILY_BONUS_REPUTATION) })}">${doneCount}/4</button>`
        }
      </div>`

    return `
      <div class="ref-daily-header">
        <span class="ref-card-soft__title">${i18n.t('ref_daily_today_moves_title')}</span>
        <span class="ref-daily-counter">${doneCount}/4</span>
      </div>
      <div class="ref-perf-track ref-daily-prog"><div class="ref-perf-fill high" style="width:${Math.min(100, Math.round(doneCount / 4 * 100))}%"></div></div>
      ${taskRows}
      ${bonusHtml}`
  }

  private handleDailyClick(e: MouseEvent): void {
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')
    if (!target || !this.state) return
    const action = target.dataset.action ?? ''
    if (!this.tapOk('daily:' + action)) return
    if (action === 'daily-bonus') {
      this.state.claimDailyCompletionBonus()
    } else if (action.startsWith('daily-claim:')) {
      const taskId = action.slice('daily-claim:'.length) as DailyTaskId
      this.state.claimDailyTask(taskId)
    } else if (action.startsWith('daily-go:')) {
      const [tab, sub] = action.slice('daily-go:'.length).split(':') as [RefNavTab, string | undefined]
      this.navigate(tab, sub || undefined)
    }
  }
}
