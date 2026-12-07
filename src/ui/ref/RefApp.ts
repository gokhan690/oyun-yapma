import './ref-ui.css'
// Sayfaya özel stiller — ref-ui.css'ten SONRA yüklenir ki sayfa kuralları temel kuralları ezebilsin.
import './pages/chrome.css'
import './pages/dashboard.css'
import './pages/firms.css'
import './pages/firm-detail.css'
import './pages/career.css'
import './pages/market.css'
import './pages/empire.css'
import './pages/life.css'
import './pages/profile.css'
import './pages/achievements.css'
import './pages/notifs.css'
import './pages/settings.css'
import './pages/onboarding.css'
import './pages/decision.css'
import { RefHeader, type HeaderData } from './RefHeader'
import { RefTimeCard } from './RefTimeCard'
import { RefBottomNav, computeNavBadges, isRefNavTab, type RefNavTab } from './RefBottomNav'
import { RefFirmDetailPage } from './RefFirmDetailPage'
import { type FirmData } from './RefCard'
import { RefFirmsPage } from './RefFirmsPage'
import { RefDashboardPage } from './RefDashboardPage'
import { RefCareerPage } from './RefCareerPage'
import { RefMarketPage } from './RefMarketPage'
import { RefEmpirePage } from './RefEmpirePage'
import { RefLifePage } from './RefLifePage'
import { RefAchievementsPage } from './RefAchievementsPage'
import { RefProfilePage } from './RefProfilePage'
import { RefNotifsPage } from './RefNotifsPage'
import { RefSettingsPage } from './RefSettingsPage'
import type { RefViewModel } from './refAppDataAdapter'
import { playerVMFromState } from './refAppDataAdapter'
import type { GameState } from '../../game/GameState'
import type { AdManager } from '../../ads/AdManager'
import type { SaveManager } from '../../security/SaveManager'
import type { DailyEvent } from '../../game/DailyPlan'
import { RefRewardQueue } from './RefRewardQueue'
import { RefNotificationBridge } from './RefNotificationBridge'
import { refToast, fmtMoney, dailyNetIncomeOf } from './refShared'
import { fmt } from '../../i18n'

// Tab → DailyEvent map (here so DailyPlan.ts stays UI-free)
const DAILY_VISIT_EVENTS: Partial<Record<RefNavTab, DailyEvent>> = {
  career: 'career_viewed',
  firms:  'firms_viewed',
  market: 'market_viewed',
  empire: 'empire_viewed',
  life:   'life_viewed',
}

/** Tüm ref sayfalarının ortak arayüzü: header + nav RefApp tarafından sağlanır. */
export interface RefPage {
  /** Sayfa gövdesi (scroll edilebilir .ref-body içine yerleştirilir). */
  readonly el: HTMLElement
  /** Header'da gösterilecek sayfa başlığı. */
  readonly title: string
  readonly titleDeco?: string
  /** Sayfa görünür olunca çağrılır. */
  onShow?(): void
  /**
   * Canlı para/gelir/KPI değerlerini DOM'u yeniden kurmadan tazeler.
   * RefApp tek aboneliğinden (yalnız aktif sayfa için) çağrılır.
   */
  refresh?(state: GameState): void
  /**
   * Alt-sekme derin bağlantısı (ref-nav detail.sub): ilgili alt sekmeye geç ve içeriği başa kaydır.
   * Bilinmeyen id yok sayılır.
   */
  openSub?(sub: string): void
  /** Overlay kapanınca abonelik/timer temizliği. */
  destroy?(): void
}

/** Arka planda en az bu kadar (ms) kalındıysa geri dönüşte çevrimdışı kazanç hesaplanır. */
const AWAY_CREDIT_MIN_MS = 30_000

const PLAYER: HeaderData = {
  name: 'Mert Karahan',
  title: 'Holding YK Başkanı',
  age: 34,
  city: 'İstanbul',
  avatarEmoji: '👤',
  avatarAsset: '/assets/ref-v2/avatars/avatar_main_businessman.png',
  notifCount: 0,
}

export interface RefAppOptions {
  initial?: RefNavTab
  /** Test/overlay modunda header'da kapat butonu gösterir ve bunu çağırır. */
  onExit?: () => void
  /** Gerçek GameState'ten türetilmiş view-model (salt okunur). Yoksa mock. */
  data?: RefViewModel
  /** Canlı GameState — zaman kontrolü ve işletme satın alma için gerekli. */
  state?: GameState
  /** Ödüllü reklam yöneticisi — reward kuyruğu (offline/comeback/bankruptcy) için. */
  ads?: AdManager
  /** Başarılı claim sonrası anlık kayıt (reload çift-ödeme koruması). */
  onPersist?: () => void
  /** SaveManager — settings sayfasında kayıt işlemleri için. */
  saveManager?: SaveManager
  /** Oyun sıfırlama onayı: main.ts tarafından sağlanır, reset sequansını yönetir. */
  onResetConfirmed?: () => void
}

export class RefApp {
  readonly el: HTMLElement
  private header: RefHeader
  private timeBar: RefTimeCard
  private content: HTMLElement
  private nav: RefBottomNav
  private detail: RefFirmDetailPage
  /** Tembel önbellek: sayfa yalnızca ilk ziyarette kurulur, sonra saklanır. */
  private pages = new Map<RefNavTab, RefPage>()
  private achievements?: RefAchievementsPage
  private profile?: RefProfilePage
  private notifs?: RefNotifsPage
  /** Şu an gövdede görünen sayfa (profil/başarımlar tab haritasında yok). */
  private mounted?: RefPage
  private vm?: RefViewModel
  private gameState?: GameState
  private active: RefNavTab
  /** Ziyaret takibi için ayrı alan — null başlangıç, ilk show'da set edilir. */
  private currentTab: RefNavTab | null = null
  /** Tek GameState aboneliği (canlı para/KPI refresh) + throttle timer. */
  private unsub?: () => void
  private refreshTimer: number | null = null
  /** Reward kuyruğu (offline/comeback/daily/bankruptcy) — canlı state + ads varsa. */
  private rewardQueue?: RefRewardQueue
  /** Bildirim köprüsü (toast/aktivite) — tek abonelikten beslenir. */
  private notifBridge?: RefNotificationBridge
  private settings?: RefSettingsPage
  private saveManager?: SaveManager
  private onPersist?: () => void
  private onResetConfirmed?: () => void
  private badgeTimer: number | null = null
  private lastBadgeAt = 0
  private lastCashAt = 0
  /**
   * SHELL-18: üst katman yığını (firma detayı, profil, başarımlar, bildirimler, ayarlar). Her katman bir tarayıcı
   * geçmişi girdisi açar → cihaz/tarayıcı "geri" jesti uygulamadan çıkmak yerine EN ÜSTTEKİ katmanı kapatır.
   */
  private layers: Array<'detail' | 'profile' | 'achievements' | 'notifs' | 'settings'> = []
  private suppressPops = 0
  private readonly handlePopState = (): void => {
    if (this.suppressPops > 0) { this.suppressPops--; return }
    if (this.layers.length === 0) return
    this.layers.pop()
    this.renderTopLayer()
  }

  private pushLayer(name: 'detail' | 'profile' | 'achievements' | 'notifs' | 'settings'): void {
    const top = this.layers[this.layers.length - 1]
    if (top === name) return
    if (top === 'detail') {
      // Detay üzerine başka sayfa açılırsa detay girdisi o sayfayla değiştirilir (geri → liste).
      this.layers[this.layers.length - 1] = name
      try { history.replaceState({ refLayer: name }, '') } catch { /* noop */ }
      return
    }
    this.layers.push(name)
    try { history.pushState({ refLayer: name }, '') } catch { /* noop */ }
  }

  /** Arayüzdeki "‹ Geri" düğmeleri de aynı yoldan gider (geçmiş ile katman yığını senkron kalır). */
  private goBack(): void {
    if (this.layers.length > 0) { try { history.back(); return } catch { /* aşağı düş */ } }
    this.layers = []
    this.renderTopLayer()
  }

  /** Tüm katmanları kapat (sekme değişimi): geçmiş girdilerini sessizce geri sar. */
  private collapseLayers(): void {
    const n = this.layers.length
    if (n === 0) return
    this.layers = []
    this.suppressPops++
    try { history.go(-n) } catch { this.suppressPops-- }
  }

  private renderTopLayer(): void {
    const top = this.layers[this.layers.length - 1]
    if (top === 'detail') return
    if (!top) {
      if (this.mounted === this.getPage(this.active)) this.detail.hide()
      else this.mountBody(this.getPage(this.active))
      this.syncNavActive(); return
    }
    if (top === 'profile') this.mountProfile()
    else if (top === 'achievements') this.mountAchievements()
    else if (top === 'notifs') this.mountNotifs()
    else if (top === 'settings') this.mountSettings()
  }

  private syncNavActive(): void { this.nav.setActive(this.active) }

  /** SHELL-20: sekme gizlendiği an (duvar saati + oyun saati). */
  private hiddenAt: { wall: number; game: number } | null = null
  private readonly handleVisibilityChange = (): void => {
    const st = this.gameState
    if (document.hidden) {
      if (st && !this.hiddenAt) this.hiddenAt = { wall: Date.now(), game: st.gameTimeMs }
      return
    }
    if (!st) return
    this.creditAwayTime(st)
    st.ensureDailyPlan()
    // daily_plan_updated emitted → subscription calls refreshActive automatically
    // Self-heal: if tick stopped (e.g. after long background) restart it
    if (st.isIntroFlowReady() && !st.isTicking() && !st.isPaused()) {
      st.startTick()
    }
  }

  /**
   * SHELL-20: sekme arka plandayken oyun saati ilerlemez (kare aralığı ≥ 2 sn → gameDt 0) ve eskiden yalnız
   * sayfa yenilemesi çevrimdışı kazanç verirdi. Geri dönünce motorun KENDİ offline mantığı (applyOfflineEarnings →
   * bekleyen ödül penceresi) çalışır. Arka planda yine de oyun saati ilerlediyse (kısıtlı ama çalışan kare) o süre
   * düşülür → çift ödeme yok. Bekleyen ödül kayda yazılır; yenilemede applyOfflineEarnings bekleyeni tekrar hesaplamaz.
   */
  private creditAwayTime(st: GameState): void {
    const h = this.hiddenAt
    this.hiddenAt = null
    if (!h || !st.isIntroFlowReady() || st.isPaused() || !st.isTicking()) return
    const away = Date.now() - h.wall
    const ticked = Math.max(0, st.gameTimeMs - h.game)
    const uncredited = away - ticked
    if (uncredited < AWAY_CREDIT_MIN_MS) return
    const before = st.pendingOfflineEarnings
    st.applyOfflineEarnings(Date.now() - uncredited)
    if (st.pendingOfflineEarnings > before) {
      this.onPersist?.()
      // Açık bir karar modalı varsa kuyruk kendisi bekler (mustWait + yeniden deneme); burada atlanırsa ödül yalnız sonraki açılışta gelirdi.
      this.rewardQueue?.start()
    }
  }

  /** Ana oyuna bağlandığında geri/çıkış için (standalone'da kullanılmaz). */
  onExit?: () => void

  constructor(opts: RefAppOptions = {}) {
    const initial = opts.initial ?? 'firms'
    this.onExit = opts.onExit
    this.active = initial
    this.vm = opts.data
    this.gameState = opts.state
    this.saveManager = opts.saveManager
    this.onPersist = opts.onPersist
    this.onResetConfirmed = opts.onResetConfirmed

    // ── Shell ──
    this.el = document.createElement('div')
    this.el.className = 'ref-shell'

    // ── CustomEvent sözleşmeleri (ajanlar arası): ref-nav / ref-open / ref-claimables ──
    this.el.addEventListener('ref-nav', (e) => {
      const d = (e as CustomEvent<{ tab?: unknown; sub?: unknown }>).detail
      if (isRefNavTab(d?.tab)) this.navigate(d.tab, typeof d.sub === 'string' ? d.sub : undefined)
    })
    this.el.addEventListener('ref-open', (e) => {
      const page = (e as CustomEvent<{ page?: unknown }>).detail?.page
      if (page === 'achievements') this.showAchievements()
      else if (page === 'profile') this.showProfile()
      else if (page === 'notifs') this.showNotifs()
      else if (page === 'settings') this.showSettings()
    })
    this.el.addEventListener('ref-claimables', (e) => {
      this.header.setClaimables((e as CustomEvent<{ count?: number }>).detail?.count ?? 0)
    })

    // ── Shared header (gerçek veri varsa oyuncudan) ──
    const vm = this.vm
    this.header = new RefHeader({
      ...PLAYER,
      ...(vm ? { name: vm.player.name, title: vm.player.title, age: vm.player.age, city: vm.player.city, avatarAsset: vm.player.avatarAsset } : {}),
      onClose: opts.onExit ? () => this.onExit?.() : undefined,
      onProfile: () => this.showProfile(),
      onAchievements: () => this.showAchievements(),
      onNotifs: () => this.showNotifs(),
    })
    this.el.appendChild(this.header.el)

    // ── Sabit zaman çubuğu (her sayfada görünür; tek kaynak gameTimeMs) ──
    this.timeBar = new RefTimeCard(this.gameState)
    this.el.appendChild(this.timeBar.el)

    // ── Content (scroll) ──
    this.content = document.createElement('div')
    this.content.className = 'ref-body'
    this.el.appendChild(this.content)

    // ── Shared bottom nav ──
    this.nav = new RefBottomNav(initial)
    this.nav.onChange((tab) => this.show(tab))
    this.el.appendChild(this.nav.el)

    // ── Firma detay overlay (boş; yalnızca firma açılınca render eder) ──
    this.detail = new RefFirmDetailPage()
    this.detail.onBack = () => this.goBack()
    this.el.appendChild(this.detail.el)

    // Yalnızca açılış sekmesi kurulur; diğerleri ilk tıklamada (perf).
    // ensureDailyPlan önce çağrılır; show() mount sırasında plan hazır olsun.
    this.gameState?.ensureDailyPlan()
    this.show(initial)
    if (this.gameState) {
      this.updateCash(this.gameState, true)
      this.updateBadges(this.gameState)
    }

    // ── Tek GameState aboneliği: yalnız AKTİF sayfanın para/KPI metnini tazeler ──
    // game_time → timeBar kendi aboneliğiyle güncellenir (tüm sayfa rerender ETME).
    // money_changed/passive_income → throttle; purchase → anında.
    const st = this.gameState
    if (st) {
      // Bildirim köprüsü — tek abonelik içinden beslenir (ayrı listener AÇMAZ).
      const onPersistNotif = opts.onPersist
      this.notifBridge = new RefNotificationBridge(st, () => {
        this.refreshActive(st)
        onPersistNotif?.()
      }, {
        canShowDecision: () => st.isIntroFlowReady() && !this.rewardQueue?.isOpen(),
      })
      this.unsub = st.subscribe((ev) => {
        this.notifBridge?.handle(ev)
        // Kalıcı nakit + sekme rozetleri: ucuz, kendi throttle'ları var.
        if (ev.type === 'game_time' || ev.type === 'money_changed' || ev.type === 'passive_income' || ev.type === 'purchase' || ev.type === 'day_settled') {
          this.updateCash(st, ev.type !== 'game_time')
        }
        if (ev.type === 'purchase' || ev.type === 'career_day_reset' || ev.type === 'day_settled' || ev.type === 'daily_plan_updated') this.scheduleBadges(st, 0)
        else if (ev.type === 'game_time' || ev.type === 'money_changed' || ev.type === 'passive_income') this.scheduleBadges(st, 900)
        if (ev.type === 'purchase') this.refreshActive(st)
        else if (ev.type === 'health_changed' || ev.type === 'fame_changed' || ev.type === 'dynasty_update') this.refreshActive(st)
        else if (ev.type === 'money_changed' || ev.type === 'passive_income') this.scheduleRefresh(st)
        else if (ev.type === 'career_day_reset') this.refreshActive(st)
        else if (ev.type === 'day_settled') {
          // Gün değişimi bildirimi: gerçekten ödenen toplamı (çok günlü yakalamada
          // kaç gün için ödendiğini) göster.
          // COMFORT-12: sıradan günlük yerleşim toast ile BÖLÜNMEZ (her 12 sn'de bir sayfanın altını örtüyordu);
          // header gelir satırı sessizce vurgulanır. Toast yalnız olağandışı: çok günlü yakalama veya net zarar.
          if (ev.days > 1 || ev.total < 0) {
            const amount = fmtMoney(ev.total)
            refToast(
              ev.days > 1
                ? fmt('ref_day_settled_multi', { amount, days: String(ev.days) })
                : fmt('ref_day_settled', { amount }),
              ev.total < 0 ? 'err' : 'ok',
            )
          } else {
            this.header.pulseIncome()
          }
        }
        else if (ev.type === 'daily_plan_updated') this.refreshActive(st)
        else if (ev.type === 'gazette_headline') {
          // 🔔 rozeti + açıksa bildirim sayfasını tazele
          if (this.mounted === this.notifs) this.notifs?.refresh(st)
          else this.header.setNotifBadge(true)
        }
      })
      document.addEventListener('visibilitychange', this.handleVisibilityChange)
    }
    window.addEventListener('popstate', this.handlePopState)

    // ── Reward kuyruğu: pending offline/comeback/daily/bankruptcy ödülleri ──
    // Canlı state + AdManager varsa kur. Shell mount edildikten sonra (ilk
    // paint) göster ki modal görünür shell üzerine binsin.
    if (st && opts.ads) {
      const onPersist = opts.onPersist
      this.rewardQueue = new RefRewardQueue(
        st,
        opts.ads,
        () => { this.refreshActive(st); onPersist?.() },
        // Reward kuyruğu boşalınca karar modalı on-load kontrolünü çalıştır
        // (aynı anda tek modal kuralı: önce ödüller, sonra kritik durumlar).
        () => this.notifBridge?.start(),
        (open) => { if (!open) this.notifBridge?.notifyExternalModalClosed() },
      )
      requestAnimationFrame(() => this.rewardQueue?.start())
    } else if (st) {
      // ads yoksa reward kuyruğu kurulmaz; karar modalı on-load kontrolünü yine çalıştır.
      requestAnimationFrame(() => this.notifBridge?.start())
    }
  }

  /** Header'daki kalıcı nakit/gün-geliri. game_time'da ~250ms'e throttle (gelir hesabı pahalı olabilir). */
  private updateCash(st: GameState, force = false): void {
    const now = performance.now()
    if (!force && now - this.lastCashAt < 250) return
    this.lastCashAt = now
    // COMFORT-15/16: başlıktaki "/gün" = "Günlük net gelir" (motorun GERÇEKTEN yatırdığı: işletmeler + maaş − yönetici maaşları).
    this.header.setCash(st.money, dailyNetIncomeOf(st))
  }

  /** Alt nav rozetleri: ≤ ~1/sn hesaplanır; delay=0 hemen (bir sonraki mikro-turda). */
  private scheduleBadges(st: GameState, delay: number): void {
    if (this.badgeTimer !== null) return
    const wait = delay === 0 ? 0 : Math.max(0, delay - (performance.now() - this.lastBadgeAt))
    this.badgeTimer = window.setTimeout(() => {
      this.badgeTimer = null
      this.updateBadges(st)
    }, wait)
  }

  private updateBadges(st: GameState): void {
    this.lastBadgeAt = performance.now()
    try {
      this.nav.setBadges(computeNavBadges(st))
    } catch (err) {
      console.warn('nav badge hesabı başarısız:', err)
    }
  }

  /** Aktif (görünür) sayfanın canlı değerlerini tazele + header player bilgisini güncelle. */
  private refreshActive(st: GameState): void {
    this.mounted?.refresh?.(st)
    this.updateCash(st, true)
    this.scheduleBadges(st, 0)
    const p = playerVMFromState(st)
    this.header.updatePlayer(p.name, p.title, p.age, p.city)
  }

  /** money_changed/passive_income için ~600ms throttle (her tikte rebuild olmasın). */
  private scheduleRefresh(st: GameState): void {
    if (this.refreshTimer !== null) return
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null
      this.refreshActive(st)
    }, 600)
  }

  /**
   * Sayfayı tembel kur ve önbelleğe al. Açılışta yalnızca aktif sekme
   * kurulur; ağır SVG/görsel içeren diğer sayfalar DOM/bellekten uzak kalır.
   */
  private getPage(tab: RefNavTab): RefPage {
    let page = this.pages.get(tab)
    if (!page) {
      page = this.createPage(tab)
      this.pages.set(tab, page)
    }
    return page
  }

  private createPage(tab: RefNavTab): RefPage {
    const vm  = this.vm
    const st  = this.gameState
    switch (tab) {
      case 'home': {
        const dashboard = new RefDashboardPage(vm?.dashboard, st, this.onPersist)
        dashboard.onOpenAchievements = () => this.showAchievements()
        dashboard.onNavigate = (tab) => this.show(tab)
        dashboard.onQuickNewFirm = () => {
          this.navigate('firms', 'normal')
          requestAnimationFrame(() => {
            const card = this.pages.get('firms')?.el.querySelector('.ref-prod-card.available')
              ?? this.pages.get('firms')?.el.querySelector('.ref-prod-card')
            card?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          })
        }
        dashboard.onQuickOpenCity = () => {
          this.navigate('empire', 'city')
          requestAnimationFrame(() => {
            const sec = this.pages.get('empire')?.el.querySelector('.ref-cities-journey')
              ?? this.pages.get('empire')?.el.querySelector('.ref-cities-kpi')
            sec?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          })
        }
        return dashboard
      }
      case 'firms': {
        // hasRealData=!!vm: gerçek (ama boş) GameState'i saf-önizleme mock'undan
        // ayır → 0 firmalı oyuncuda dashboard ₺0 ile firmalar listesi çelişmez.
        const firms = new RefFirmsPage(vm?.firms, !!vm, st)
        firms.onOpenFirm = (f: FirmData, live) => {
          this.detail.show(f, live ? { ...live, onPersist: this.onPersist } : live)
          if (this.layers[this.layers.length - 1] !== 'detail') {
            this.layers.push('detail')
            try { history.pushState({ refLayer: 'detail' }, '') } catch { /* noop */ }
          }
        }
        return firms
      }
      case 'career': return new RefCareerPage(vm?.career, st, this.onPersist)
      case 'market': return new RefMarketPage(st)
      case 'empire': return new RefEmpirePage(st)
      case 'life':   return new RefLifePage(st)
    }
  }

  /** Sekmeyi göster; sayfa `openSub` destekliyorsa alt sekmeyi tam bir kez aç. */
  navigate(tab: RefNavTab, sub?: string): void {
    this.show(tab)
    if (sub) {
      const page = this.pages.get(tab)
      try { page?.openSub?.(sub) } catch (err) { console.warn('openSub başarısız:', err) }
    }
  }

  /** Aktif nav sekmesini değiştir. */
  show(tab: RefNavTab): void {
    const previousTab = this.currentTab
    this.collapseLayers()
    // Mount first — if it throws, active/currentTab stay unchanged and no visit event fires.
    this.mountBody(this.getPage(tab))
    this.active = tab
    this.nav.setActive(tab)
    this.currentTab = tab
    if (previousTab !== null && tab !== previousTab) {
      const visitEvent = DAILY_VISIT_EVENTS[tab]
      if (visitEvent && this.gameState) this.gameState.recordDailyEvent(visitEvent)
    }
  }

  private showAchievements(): void { this.pushLayer('achievements'); this.mountAchievements() }
  private showProfile(): void { this.pushLayer('profile'); this.mountProfile() }
  private showSettings(): void {
    if (!this.gameState || !this.saveManager) return
    this.pushLayer('settings'); this.mountSettings()
  }
  private showNotifs(): void { this.pushLayer('notifs'); this.mountNotifs() }

  private mountAchievements(): void {
    if (!this.achievements) {
      this.achievements = new RefAchievementsPage(this.gameState)
      this.achievements.onPersist = this.onPersist
      this.achievements.onBack = () => this.goBack()
    }
    this.mountBody(this.achievements)
  }

  private mountProfile(): void {
    if (!this.profile) {
      this.profile = new RefProfilePage(this.vm, this.gameState)
      this.profile.onBack = () => this.goBack()
      this.profile.onOpenAchievements = () => this.showAchievements()
      this.profile.onSettings = () => this.showSettings()
    }
    this.mountBody(this.profile)
  }

  private mountSettings(): void {
    if (!this.settings) {
      const st = this.gameState
      const sm = this.saveManager
      if (!st || !sm) return
      this.settings = new RefSettingsPage({
        state: st,
        saveManager: sm,
        onBack: () => this.goBack(),
        onPersist: () => sm.save(st),
        onResetConfirmed: this.onResetConfirmed,
      })
    }
    if (this.settings) this.mountBody(this.settings)
  }

  /** Toast mesajı göster. */
  showToast(message: string, kind: 'ok' | 'err' = 'ok'): void {
    refToast(message, kind)
  }

  private mountNotifs(): void {
    if (!this.notifs) {
      this.notifs = new RefNotifsPage(this.gameState)
      this.notifs.onBack = () => this.goBack()
    }
    this.mountBody(this.notifs)
    // Görüldü → rozet söner
    this.header.setNotifBadge(false)
  }

  private mountBody(page: RefPage): void {
    if (this.settings && page !== this.settings && this.mounted === this.settings) {
      this.settings.destroy()
      this.settings = undefined
    }
    this.mounted = page
    // Utility ekranlarda (Profil/Başarımlar/Bildirimler) bottom nav gizlenir.
    const isUtility = page === this.profile || page === this.achievements || page === this.notifs || page === this.settings
    this.el.classList.toggle('ref-shell--utility', isUtility)
    this.nav.setActive(isUtility ? null : this.active)
    // Sayfa değişiminde açık firma detay overlay'ini kapat
    if (this.layers[this.layers.length - 1] !== 'detail') this.detail.hide()
    // Görseller tembel yüklensin (aynı anda onlarca asset decode etmesin)
    page.el.querySelectorAll<HTMLImageElement>('img:not([loading])').forEach((img) => {
      img.loading = 'lazy'
      img.decoding = 'async'
    })
    this.content.innerHTML = ''
    this.content.appendChild(page.el)
    this.content.scrollTop = 0
    this.header.setTitle(page.title, page.titleDeco ?? '⭐')
    page.onShow?.()
    // Sekme değişiminde önbellekli sayfa bayat para/KPI gösterebilir → anında tazele.
    if (this.gameState) page.refresh?.(this.gameState)
  }

  mount(target: HTMLElement): void {
    target.appendChild(this.el)
  }

  /** Overlay kapanınca çağrılır: tüm GameState aboneliklerini bırak (sızıntı önleme). */
  destroy(): void {
    document.removeEventListener('visibilitychange', this.handleVisibilityChange)
    window.removeEventListener('popstate', this.handlePopState)
    this.rewardQueue?.destroy()
    this.rewardQueue = undefined
    this.notifBridge?.destroy()
    this.notifBridge = undefined
    this.unsub?.()
    this.unsub = undefined
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer)
      this.refreshTimer = null
    }
    this.timeBar.destroy()
    this.header.destroy()
    if (this.badgeTimer !== null) {
      window.clearTimeout(this.badgeTimer)
      this.badgeTimer = null
    }
    for (const page of this.pages.values()) {
      ;(page as { destroy?: () => void }).destroy?.()
    }
    ;(this.profile as { destroy?: () => void } | undefined)?.destroy?.()
    ;(this.achievements as { destroy?: () => void } | undefined)?.destroy?.()
    ;(this.notifs as { destroy?: () => void } | undefined)?.destroy?.()
    this.settings?.destroy()
    this.settings = undefined
    this.el.remove()
  }
}
