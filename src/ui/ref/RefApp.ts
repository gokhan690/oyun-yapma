import './ref-ui.css'
// Sayfaya özel stiller — ref-ui.css'ten SONRA yüklenir ki sayfa kuralları temel kuralları ezebilsin.
import './pages/chrome.css'
import './pages/dashboard.css'
import './pages/firms.css'
import './pages/firm-detail.css'
import './pages/managers.css'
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
import './pages/art.css'
// v4 dikkat şeridi ve ortak hareket sınıfları (en son: önceki kuralları bilerek geçersiz kılabilsin).
import './pages/attention.css'
import './pages/motion.css'
import { RefHeader, type HeaderData } from './RefHeader'
import { RefTimeCard } from './RefTimeCard'
import { RefBottomNav, isRefNavTab, type RefNavTab } from './RefBottomNav'
import { attentionSummary, type AttRow, type AttSummary } from './refAttention'
import { RefAttentionStrip, type AttStripMode } from './RefAttentionStrip'
import { describeAtt, runAtt, type AttHost } from './refAttentionActions'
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

/** Dikkat özeti: oyun-zamanı olayları (saniyede çok) en fazla 1/sn; diğer olaylar 120 ms'de birleşir (eylem sonrası hızlı). */
const ATT_TICK_MS = 1000
const ATT_EVENT_MS = 120
/** Bu olaylar saniyede defalarca gelir: yalnız tick hızında yeniden hesaplanır. */
const ATT_TICK_EVENTS: ReadonlySet<string> = new Set(['game_time', 'money_changed', 'passive_income'])

/** Yalnız "Haber" (dünya/rakip/piyasa/kriz/takvim) bildirimi okunmamış sayılır; oyuncunun kendi eylem kayıtları değil. */
const NEWS_SEEN_KEY = 'v4_gazette_seen'

function readNewsSeen(): string | null {
  try { return localStorage.getItem(NEWS_SEEN_KEY) } catch { return null }
}

function writeNewsSeen(id: string): void {
  try { localStorage.setItem(NEWS_SEEN_KEY, id) } catch { /* depolama yok: yalnız oturum içinde */ }
}

/**
 * Oyuncunun kendi eyleminden doğan (kategori 'player' olmayan, ama bir dokunuşun hemen ardından yazılan) haber
 * kimlikleri. Zil bunları saymaz; yenilemede de hatırlanır. Kayıt en çok 40 kimlik tutar.
 */
const OWN_NEWS_KEY = 'v4_gazette_own'
const OWN_NEWS_MAX = 40

function readOwnNews(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(OWN_NEWS_KEY) || '[]') as unknown
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

function writeOwnNews(ids: Set<string>): void {
  try { localStorage.setItem(OWN_NEWS_KEY, JSON.stringify([...ids].slice(-OWN_NEWS_MAX))) } catch { /* yalnız oturum içinde */ }
}

function prefersReducedMotion(): boolean {
  return document.documentElement.classList.contains('reduced-motion')
    || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
}

const PLAYER: HeaderData = {
  name: 'Mert Karahan',
  title: 'Holding YK Başkanı',
  age: 34,
  city: 'İstanbul',
  avatarEmoji: '👤',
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
  /** Dikkat özeti (nav rozetleri, 🏆, şerit) için tek zamanlayıcı; son hesap zamanı ve bekleyen vade. */
  private attSummary?: AttSummary
  private attTimer: number | null = null
  private attDue = 0
  private lastAttAt = 0
  /** Son görülen haberin kimliği (bellek kopyası; kalıcı kopya localStorage'da). null = henüz kurulmadı. */
  private newsSeen: string | null = null
  /** Oyuncunun kendi dokunuşu/kararının hemen ardından yazılan haberler: zili yakmaz (kalıcı kopya localStorage'da). */
  private ownNews: Set<string> = readOwnNews()
  /**
   * Bir tıklama işleyicisi çalışırken true: o sırada yazılan haber oyuncunun kendi kararının/eyleminin sonucudur.
   * Belge yakalamada açılır, bir sonraki makro görevde kapanır (zamanlayıcının yazdığı dünya haberi buna girmez).
   */
  private inTapDispatch = false
  private readonly handleTapCapture = (): void => {
    this.inTapDispatch = true
    window.setTimeout(() => { this.inTapDispatch = false }, 0)
  }
  /** Şerit: ana sayfa/sekme/gizli. Kapsam her sekme geçişinde mountBody'de belirlenir. */
  private strip!: RefAttentionStrip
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

    // ── CustomEvent sözleşmeleri (ajanlar arası): ref-nav / ref-open ──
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

    // ── Shared header (gerçek veri varsa oyuncudan) ──
    const vm = this.vm
    this.header = new RefHeader({
      ...PLAYER,
      ...(vm ? { name: vm.player.name, title: vm.player.title, age: vm.player.age, city: vm.player.city, avatarGender: vm.player.avatarGender } : {}),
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

    // ── Dikkat şeridi: sayfa gövdesinin en üstü (mountBody her sekmede kapsamı belirler) ──
    this.strip = new RefAttentionStrip((row) => this.runAttention(row), () => this.gameState)
    // Bildirimler > Yapılacaklar aynı satır bileşenini kullanır; dokunuş aynı uygulayıcıya gelir.
    this.el.addEventListener('ref-att-act', (e) => {
      const row = (e as CustomEvent<{ row?: AttRow }>).detail?.row
      if (row) this.runAttention(row)
    })

    // ── Shared bottom nav ──
    this.nav = new RefBottomNav(initial)
    this.nav.onChange((tab) => this.onNavTap(tab))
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
      // Haber rozeti oturum başında da doğru olmalı (yenileme sonrası okunmamış haber kaybolmaz).
      this.initNewsSeen(this.gameState)
      this.header.setNewsCount(this.unreadNews(this.gameState))
      this.updateAttention(this.gameState)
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
        this.scheduleAttention(st, ATT_TICK_EVENTS.has(ev.type))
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
          // 🔔: yalnız dünya haberleri sayılır. Oyuncunun kendi kararının/eyleminin sonucu (kategori 'player', ya da
          // bir dokunuşun hemen ardından yazılan satır) zili yakmaz.
          const own = ev.category === 'player' || this.inTapDispatch
          if (own && ev.category !== 'player') this.rememberOwnNews(st)
          if (this.mounted === this.notifs) { this.notifs?.refresh(st); this.markNewsSeen(st) }
          else this.header.setNewsCount(this.unreadNews(st))
        }
      })
      document.addEventListener('visibilitychange', this.handleVisibilityChange)
    }
    window.addEventListener('popstate', this.handlePopState)
    // Tıklama bağlamı (karar modalları dahil): belge yakalamada; bkz. gazette_headline.
    document.addEventListener('click', this.handleTapCapture, true)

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

  /**
   * Dikkat özetini (nav rozetleri, 🏆, şerit) yeniden hesaplar. Vade: olay tipine göre.
   *  - oyun-zamanı olayları (tick): en fazla 1/sn;
   *  - diğer olaylar (satın alma, ödül, karar…): ~120 ms içinde (eylemden sonra 300 ms kuralı).
   * Bekleyen bir hesap daha erken bir vadeyle birleşir; böylece bir burst tek hesap olur.
   */
  private scheduleAttention(st: GameState, tick: boolean): void {
    const now = performance.now()
    const due = tick ? Math.max(now, this.lastAttAt + ATT_TICK_MS) : now + ATT_EVENT_MS
    if (this.attTimer !== null) {
      if (this.attDue <= due) return
      window.clearTimeout(this.attTimer)
    }
    this.attDue = due
    this.attTimer = window.setTimeout(() => {
      this.attTimer = null
      this.updateAttention(st)
    }, Math.max(0, due - now))
  }

  /** Özeti hesaplar ve nav rozetlerine, 🏆 sayacına ve (açıksa) şeride dağıtır. */
  private updateAttention(st: GameState): void {
    this.lastAttAt = performance.now()
    try {
      this.attSummary = attentionSummary(st)
    } catch (err) {
      console.warn('dikkat özeti başarısız:', err)
      return
    }
    const sum = this.attSummary
    this.nav.setCounts(sum.tabs)
    this.header.setClaimables(sum.claimTotal)
    this.strip.update(sum)
  }

  /** Nav dokunuşu: DECIDE varsa o öğenin alt sekmesini açar (ör. saldırı → Rakipler), yoksa yalnız sekmeyi. */
  private onNavTap(tab: RefNavTab): void {
    const decide = this.attSummary?.tabs[tab]?.decide
    if (decide?.sub) this.navigate(tab, decide.sub)
    else this.show(tab)
  }

  /**
   * Yapılacaklar satırı dokunuşu (şerit + Bildirimler): işi OLDUĞU YERDE yapar (ödül al, karar ver, günlük hamleler,
   * tek satın alma). Yalnız oyuncunun başka sayfada seçim yapması gerekiyorsa `goAttention` ile gider.
   */
  private attLockUntil = 0
  private runAttention(row: AttRow): void {
    const st = this.gameState
    if (!st) return
    // Çift dokunuş: ilk dokunuş satırı kaldırınca altındaki satır yukarı kayar; ikinci dokunuş ONA gitmesin.
    const now = performance.now()
    if (now < this.attLockUntil) return
    // Açık bir karar/ödül kartı veya sheet varken (klavye ya da gecikmiş dokunuş) satır hiçbir şey yapmaz.
    if (document.querySelector('.ref-decision-overlay, .ref-reward-overlay, .ref-trade-overlay')) return
    this.attLockUntil = now + 380
    const view = describeAtt(st, [row]).get(row.id)
    if (!view) return
    runAtt(this.attHost(st), row, view)
  }

  private attHostCache?: AttHost
  private attHost(st: GameState): AttHost {
    return this.attHostCache ??= {
      state: st,
      navigate: (row, hint) => this.goAttention(row, hint),
      openRewardCard: (id) => this.rewardQueue?.openNow(id) ?? false,
      openDecision: (kind, id) => this.notifBridge?.openAttentionDecision(kind, id) ?? false,
      done: (claimed) => {
        this.refreshActive(st)
        this.updateAttention(st)
        this.onPersist?.()
        if (claimed) this.el.dispatchEvent(new CustomEvent('ref-reward-claimed', { bubbles: true }))
      },
    }
  }

  /**
   * Hedef sekmeye/alt sekmeye gider (ödüller: ödül kutusu), öğeyi bulup ortalar, vurgular ve tek satır ipucu verir.
   * Öğe yoksa yalnız sekme/katman açılır.
   */
  private goAttention(row: AttRow, hint?: string): void {
    if (row.target.layer === 'achievements') {
      this.show(row.target.tab)
      this.showAchievements()
    } else {
      this.navigate(row.target.tab, row.target.sub)
    }
    if (hint) this.showHint(hint)
    requestAnimationFrame(() => this.flashAttention(row))
  }

  private hintEl: HTMLElement | null = null
  private hintTimer: number | null = null
  /** Varış ipucu: başlık altında kısa süre duran tek satır ("Bir iş seç"); bir sonraki ipucu ya da süre onu kaldırır. */
  private showHint(text: string): void {
    this.hintEl?.remove()
    if (this.hintTimer !== null) window.clearTimeout(this.hintTimer)
    const el = document.createElement('div')
    el.className = 'v4-att-hint'
    el.setAttribute('role', 'status')
    el.textContent = text
    const bar = this.timeBar.el.getBoundingClientRect()
    el.style.top = `${Math.round(bar.bottom + 8)}px`
    this.el.appendChild(el)
    this.hintEl = el
    this.hintTimer = window.setTimeout(() => { el.remove(); if (this.hintEl === el) this.hintEl = null }, 3800)
  }

  /**
   * `data-att` öğesini bulur (sırayla: tür + alt kimlik, alt kimlik, yalnız tür), ortalar ve ~2,6 sn vurgular.
   * Alt kimlik yedeği: bir firma kartı aynı anda "satın al" ve "yükselt" öğesi olabilir; kart tek `data-att` taşır,
   * yani yükseltme satırı kartın alım türüyle eşleşir (aynı firma, aynı kart). Sayfa geç çizilirse bir kez yeniden dener.
   */
  private flashAttention(row: AttRow, retry = true): void {
    const kind = CSS.escape(row.kind)
    const sub = row.dataSub ? CSS.escape(row.dataSub) : ''
    const el = (sub
      ? this.content.querySelector<HTMLElement>(`[data-att="${kind}"][data-att-sub="${sub}"]`)
        ?? this.content.querySelector<HTMLElement>(`[data-att][data-att-sub="${sub}"]`)
      : null)
      ?? this.content.querySelector<HTMLElement>(`[data-att="${kind}"]`)
    if (!el) {
      if (retry) window.setTimeout(() => this.flashAttention(row, false), 260)
      return
    }
    el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    el.classList.remove('v4-flash')
    void el.offsetWidth
    el.classList.add('v4-flash', 'v4-att-target')
    window.setTimeout(() => el.classList.remove('v4-flash', 'v4-att-target'), 2600)
  }

  /**
   * Görülen-haber işareti: kurulumda bir kez belirlenir (yoksa mevcut en yeni haber taban olur; böylece
   * oturum içinde gelen ilk dünya haberi de sayılır). Bellekte de tutulur: depolama yoksa da rozet çalışır.
   */
  private initNewsSeen(st: GameState): void {
    const stored = readNewsSeen()
    if (stored !== null) { this.newsSeen = stored; return }
    this.setNewsSeen(st.latestGazetteHeadlines(1)[0]?.id ?? '')
  }

  private setNewsSeen(id: string): void {
    this.newsSeen = id
    writeNewsSeen(id)
  }

  /** Okunmamış haber sayısı: görülen haberden bu yana gelen, oyuncu-dışı haberler. */
  private unreadNews(st: GameState): number {
    const entries = st.latestGazetteHeadlines(40)
    if (entries.length === 0) return 0
    const seen = this.newsSeen ?? ''
    const idx = seen === '' ? -1 : entries.findIndex((e) => e.id === seen)
    const fresh = idx === -1 ? entries : entries.slice(0, idx)
    return fresh.filter((e) => e.category !== 'player' && !this.ownNews.has(e.id)).length
  }

  /** Dokunuştan hemen sonra yazılan haberin kimliğini kaydeder (en yeni satır: olay emit edilirken zaten eklenmiş). */
  private rememberOwnNews(st: GameState): void {
    const id = st.latestGazetteHeadlines(1)[0]?.id
    if (!id || this.ownNews.has(id)) return
    this.ownNews.add(id)
    if (this.ownNews.size > OWN_NEWS_MAX) this.ownNews = new Set([...this.ownNews].slice(-OWN_NEWS_MAX))
    writeOwnNews(this.ownNews)
  }

  /** Bildirimler açıldı: en yeni haber görüldü → rozet söner ve kalıcı işaret güncellenir. */
  private markNewsSeen(st: GameState): void {
    this.setNewsSeen(st.latestGazetteHeadlines(1)[0]?.id ?? '')
    this.header.setNewsCount(0)
  }

  /** Aktif (görünür) sayfanın canlı değerlerini tazele + header player bilgisini güncelle. */
  private refreshActive(st: GameState): void {
    this.mounted?.refresh?.(st)
    this.updateCash(st, true)
    this.scheduleAttention(st, false)
    const p = playerVMFromState(st)
    this.header.updatePlayer(p.name, p.title, p.age, p.city, p.avatarGender)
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
    // Görüldü → rozet söner, en yeni haber kalıcı olarak işaretlenir (yenilemede geri gelmez).
    if (this.gameState) this.markNewsSeen(this.gameState)
    else this.header.setNewsCount(0)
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
    // Dikkat şeridi sayfa gövdesinin en üstünde; yardımcı ekranlarda (profil/ayarlar…) gizli.
    this.strip.setMode(this.stripModeFor(page))
    this.content.appendChild(this.strip.el)
    this.content.appendChild(page.el)
    this.content.scrollTop = 0
    this.header.setTitle(page.title, page.titleDeco ?? '⭐')
    page.onShow?.()
    // Sekme değişiminde önbellekli sayfa bayat para/KPI gösterebilir → anında tazele.
    if (this.gameState) page.refresh?.(this.gameState)
    if (this.gameState) this.updateAttention(this.gameState)
  }

  /**
   * Şerit kapsamı: ana sekme sayfasıysa o sekme (ana sayfa → tüm sekmelerin ilk üçü), yardımcı ekranlarda null.
   * Sayfanın hangi sekmeye ait olduğu önbellek haritasından bulunur (show() active'i mount'tan sonra set eder).
   */
  private stripModeFor(page: RefPage): AttStripMode | null {
    if (page === this.profile || page === this.achievements || page === this.notifs || page === this.settings) return null
    let tab: RefNavTab | undefined
    this.pages.forEach((p, t) => { if (p === page) tab = t })
    if (!tab) return null
    return tab === 'home' ? { kind: 'home' } : { kind: 'tab', tab }
  }

  mount(target: HTMLElement): void {
    target.appendChild(this.el)
    // Dil değişimi sonrası yeniden yükleme: Ayarlar katmanını geri aç.
    try {
      if (sessionStorage.getItem('ref_reopen') === 'settings') {
        sessionStorage.removeItem('ref_reopen')
        window.setTimeout(() => this.el.dispatchEvent(new CustomEvent('ref-open', { bubbles: true, detail: { page: 'settings' } })), 600)
      }
    } catch { /* noop */ }
  }

  /** Overlay kapanınca çağrılır: tüm GameState aboneliklerini bırak (sızıntı önleme). */
  destroy(): void {
    document.removeEventListener('visibilitychange', this.handleVisibilityChange)
    document.removeEventListener('click', this.handleTapCapture, true)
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
    if (this.attTimer !== null) {
      window.clearTimeout(this.attTimer)
      this.attTimer = null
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
