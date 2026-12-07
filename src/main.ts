import './ui/tokens.css'
import './ui/styles.css'
import './ui/responsive.css'
import { GameState } from './game/GameState'
import { SaveManager } from './security/SaveManager'
import { AdManager } from './ads/AdManager'
import { SoundManager } from './audio/SoundManager'
import { scheduleDailyReminder, registerServiceWorker } from './notifications/NotificationManager'
import { applyDocumentTheme } from './utils/themeApply'
import { applyCountry } from './game/Countries'
import { OnboardingOverlay, applyOnboardingToState } from './ui/components/OnboardingOverlay'
import { i18n, normalizeToProductionLang } from './i18n'
import { installGlobalCrashHandlers, reportCrash } from './utils/crashReport'
import { RefApp } from './ui/ref/RefApp'
import type { RefNavTab } from './ui/ref/RefBottomNav'
import { buildRefViewModel } from './ui/ref/refAppDataAdapter'

installGlobalCrashHandlers()

declare global {
  interface Window {
    __II_MARK_BOOTED__?: () => void
    __II_SHOW_BOOT_ERROR__?: (message: string, opts?: { resetSave?: boolean }) => void
  }
}

function showBootFailure(message: string, resetSave = true): void {
  if (typeof window.__II_SHOW_BOOT_ERROR__ === 'function') {
    window.__II_SHOW_BOOT_ERROR__(message, { resetSave })
    return
  }
  const bootErr = document.querySelector<HTMLDivElement>('#boot-error')
  if (bootErr) {
    bootErr.style.display = 'block'
    bootErr.textContent = message
  }
}

/** Oyuncunun düz ayna anahtarı (varsa tema/hareket seçimi zaten yapılmıştır). */
function hasThemeMirror(): boolean {
  try { return !!localStorage.getItem('ii_active_theme') } catch { return false }
}

/**
 * İlk açılış varsayılanları (COMFORT-08/09): kayıtlı hiçbir tercih yokken işletim sistemi koyu temadaysa
 * motorun kendi ayarlayıcısıyla koyu temayı SEÇ (kayda gider); OS "hareketi azalt" diyorsa oyun içi
 * ayarı da aç. Oyuncunun seçtiği tema (kayıt ya da ayna anahtarı) asla ezilmez.
 */
function applyFirstRunDefaults(s: GameState, mirrorBefore: boolean): void {
  try {
    if (!mirrorBefore && window.matchMedia('(prefers-color-scheme: dark)').matches) s.setActiveTheme('dark')
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) s.reducedMotion = true
  } catch { /* matchMedia yok */ }
  applyDocumentTheme(s.activeTheme)
  applyReducedMotion(s)
}

/** Azaltılmış hareket ayarını açılışta uygula (SHELL-06/COMFORT-09: sınıf yalnız ayar tıklanınca ekleniyordu). */
function applyReducedMotion(s: GameState): void {
  document.documentElement.classList.toggle('reduced-motion', !!s.reducedMotion)
}

/** SHELL-10: başka sekme kaydı değiştirdi → bu sekmeyi dondur, açık bir seçenek sun. */
function showTabConflict(saveManager: SaveManager, getState: () => GameState | null): void {
  getState()?.stopTick()
  const ov = document.createElement('div')
  ov.className = 'ref-tabconflict'
  ov.setAttribute('role', 'alertdialog')
  ov.setAttribute('aria-modal', 'true')
  const card = document.createElement('div')
  card.className = 'ref-tabconflict__card'
  const h = document.createElement('h2')
  h.textContent = i18n.t('ref_tab_conflict_title')
  const p = document.createElement('p')
  p.textContent = i18n.t('ref_tab_conflict_body')
  const reload = document.createElement('button')
  reload.type = 'button'
  reload.className = 'ref-tabconflict__primary'
  reload.textContent = i18n.t('ref_tab_conflict_reload')
  reload.addEventListener('click', () => location.reload())
  const keep = document.createElement('button')
  keep.type = 'button'
  keep.className = 'ref-tabconflict__secondary'
  keep.textContent = i18n.t('ref_tab_conflict_keep')
  keep.addEventListener('click', () => {
    const s = getState()
    if (s) { saveManager.takeOver(s); if (s.isIntroFlowReady()) s.startTick() }
    ov.remove()
  })
  card.append(h, p, reload, keep)
  ov.appendChild(card)
  document.body.appendChild(ov)
}

function hasMeaningfulProgress(state: GameState): boolean {
  return (
    state.playTimeMs > 0 ||
    state.totalEarned > 0 ||
    state.anyProducerOwned() ||
    state.characterProfile !== null
  )
}

function showRecoveryScreen(
  app: HTMLElement,
  state: GameState,
  saveManager: SaveManager,
): void {
  app.replaceChildren()
  app.style.display = 'flex'
  app.style.flexDirection = 'column'
  app.style.alignItems = 'center'
  app.style.justifyContent = 'center'
  app.style.minHeight = '100vh'
  app.style.padding = '24px'
  app.style.gap = '16px'
  app.style.background = '#0a1628'
  app.style.color = '#e2e8f0'
  app.style.textAlign = 'center'
  app.style.fontFamily = 'Outfit, system-ui, sans-serif'

  const title = document.createElement('h2')
  title.textContent = i18n.t('ref_recovery_title')
  title.style.cssText = 'margin:0;font-size:1.4rem;color:#fbbf24'
  app.appendChild(title)

  const body = document.createElement('p')
  body.textContent = i18n.t('ref_recovery_body')
  body.style.cssText = 'margin:0;max-width:360px;opacity:.85'
  app.appendChild(body)

  const btnRow = document.createElement('div')
  btnRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:12px;justify-content:center'

  const retryBtn = document.createElement('button')
  retryBtn.textContent = i18n.t('ref_recovery_retry')
  retryBtn.style.cssText =
    'padding:10px 18px;min-height:44px;border:none;border-radius:10px;background:#3b82f6;color:#fff;font-weight:700;cursor:pointer'
  retryBtn.addEventListener('click', () => location.reload())

  const restoreBtn = document.createElement('button')
  restoreBtn.textContent = i18n.t('ref_recovery_restore')
  restoreBtn.style.cssText =
    'padding:10px 18px;min-height:44px;border:none;border-radius:10px;background:#10b981;color:#fff;font-weight:700;cursor:pointer'
  restoreBtn.addEventListener('click', () => {
    saveManager.setSaveEnabled(true)
    const ok = saveManager.tryRestoreBackup(state)
    if (ok) {
      location.reload()
    } else {
      saveManager.setSaveEnabled(false)
      errMsg.textContent = i18n.t('ref_recovery_restore_fail')
      errMsg.style.display = 'block'
    }
  })

  const resetBtn = document.createElement('button')
  resetBtn.textContent = i18n.t('ref_recovery_reset')
  resetBtn.style.cssText =
    'padding:10px 18px;min-height:44px;border:1px solid #64748b;border-radius:10px;background:transparent;color:#e2e8f0;font-weight:600;cursor:pointer'

  let resetStep = 0
  resetBtn.addEventListener('click', () => {
    if (resetStep === 0) {
      resetStep = 1
      confirmMsg.style.display = 'block'
      resetBtn.textContent = i18n.t('ref_settings_reset_confirm')
      resetBtn.style.background = '#dc2626'
      resetBtn.style.border = 'none'
      resetBtn.style.color = '#fff'
    } else {
      saveManager.clear()
      localStorage.removeItem('baron_setup_done')
      location.reload()
    }
  })

  btnRow.appendChild(retryBtn)
  btnRow.appendChild(restoreBtn)
  btnRow.appendChild(resetBtn)
  app.appendChild(btnRow)

  const confirmMsg = document.createElement('p')
  confirmMsg.textContent = i18n.t('ref_recovery_reset_confirm')
  confirmMsg.style.cssText = 'display:none;margin:0;color:#fca5a5;font-size:.9rem'
  app.appendChild(confirmMsg)

  const errMsg = document.createElement('p')
  errMsg.style.cssText = 'display:none;margin:0;color:#fca5a5;font-size:.9rem'
  app.appendChild(errMsg)
}

/** Extras eklentilerine verilen bağlam (src/ui/ref/extras/*.ts → install(ctx)). */
interface RefExtrasContext {
  state: GameState
  /** .ref-shell elementi */
  root: HTMLElement
  sound: SoundManager | null
  persist: () => void
  navigate: (tab: RefNavTab) => void
}

type RefExtrasModule = { install?: (ctx: RefExtrasContext) => void }

// Boş dizin olsa da derlenir/çalışır (glob boş obje döner).
const REF_EXTRAS = import.meta.glob<RefExtrasModule>('./ui/ref/extras/*.ts', { eager: true })

/** Kabuk bağlandıktan sonra her extras modülünü bir kez, kendi try/catch'inde kurar. */
function installRefExtras(ctx: RefExtrasContext): void {
  for (const [path, mod] of Object.entries(REF_EXTRAS)) {
    if (!mod || typeof mod.install !== 'function') continue
    try {
      mod.install(ctx)
    } catch (err) {
      console.error(`Extras modülü kurulamadı (${path}):`, err)
    }
  }
}

let liveState: GameState | null = null

function mountProductionShell(
  app: HTMLElement,
  state: GameState,
  ads: AdManager,
  saveManager: SaveManager,
  sound: SoundManager | null = null,
): RefApp {
  ;(window as unknown as { __TEST_STATE__?: GameState }).__TEST_STATE__ = state
  liveState = state
  if (state.isIntroFlowReady() && !state.isTicking()) {
    state.startTick()
  }
  let data
  try {
    data = buildRefViewModel(state)
  } catch (e) {
    console.warn('RefApp data adapter hatası, mock fallback:', e)
  }
  const refApp = new RefApp({
    initial: 'home',
    data,
    state,
    ads,
    saveManager,
    onPersist: () => saveManager.save(state),
    onResetConfirmed: () => {
      saveManager.setSaveEnabled(false)
      saveManager.stopAutoSave()
      state.stopTick()
      refApp.destroy()
      saveManager.clear()
      location.reload()
    },
  })
  document.body.style.background = 'var(--r-sky-top, #3a8fd4)'
  app.replaceChildren()
  refApp.mount(app)
  installRefExtras({
    state,
    root: refApp.el,
    sound,
    persist: () => saveManager.save(state),
    navigate: (tab) => refApp.show(tab),
  })
  return refApp
}

async function bootstrap(): Promise<void> {
  const app = document.querySelector<HTMLDivElement>('#app')
  if (!app) return

  await i18n.init()
  await normalizeToProductionLang()
  document.title = i18n.t('notif_app_title')

  try {
    const state = new GameState()
    const saveManager = new SaveManager()
    const mirrorBefore = hasThemeMirror()
    saveManager.onConflict(() => showTabConflict(saveManager, () => liveState))
    const ads = new AdManager()
    const sound = new SoundManager()

    const finalizeBoot = (s: GameState): void => {
      document.addEventListener('click', () => sound.resume(), { once: true })
      void scheduleDailyReminder(s.notificationPrefs)
      void registerServiceWorker()
      window.__II_MARK_BOOTED__?.()
    }

    let loaded
    try {
      loaded = saveManager.load(state)
    } catch (loadErr) {
      console.error('Kayıt yükleme çökmesi:', loadErr)
      loaded = { ok: false, lastSaveTime: Date.now(), reason: 'load_crash' }
    }
    const saveLoaded = loaded.ok
    const lastSaveTime = loaded.lastSaveTime

    ads.syncRewardedCount(state.rewardedAdsToday, state.rewardedAdsDay)
    applyCountry(state.country)
    if (loaded.ok) {
      applyDocumentTheme(state.activeTheme)
      applyReducedMotion(state)
    } else {
      applyFirstRunDefaults(state, mirrorBefore)
    }

    if (saveLoaded) {
      // CASE 1: save loaded successfully
      const meaningful = hasMeaningfulProgress(state)

      if (!meaningful && !state.isIntroFlowReady()) {
        // Valid but empty save — treat as fresh start
        saveManager.setSaveEnabled(false)
        saveManager.stopAutoSave()
        localStorage.removeItem('baron_setup_done')
        const freshState = new GameState()
        liveState = freshState
        applyFirstRunDefaults(freshState, mirrorBefore)
        const onboarding = new OnboardingOverlay((country, profile) => {
          applyOnboardingToState(freshState, country, profile)
          localStorage.setItem('baron_setup_done', '1')
          saveManager.setSaveEnabled(true)
          saveManager.save(freshState)
          if (!freshState.isTicking()) freshState.startTick()
          mountProductionShell(app, freshState, ads, saveManager, sound)
          saveManager.startAutoSave(freshState)
        })
        onboarding.show()
        finalizeBoot(freshState)
        return
      }

      // Meaningful progress or intro already done: migrate intro flag if needed
      if (meaningful && !state.isIntroFlowReady()) {
        state.onboardingComplete = true
        // Note: tutorialDone handled internally by onboardingComplete
      }

      if (loaded.source === 'backup') {
        console.info('Yedekten otomatik kurtarıldı')
        // Toast will be shown after mount
      }

      const offlineAmount = state.applyOfflineEarnings(lastSaveTime)
      if (state.lastSaveTime !== lastSaveTime || offlineAmount > 0 || state.shouldPresentComeback()) {
        saveManager.save(state)
      }

      if (state.isIntroFlowReady()) {
        state.startTick()
      }

      const refApp = mountProductionShell(app, state, ads, saveManager, sound)
      saveManager.startAutoSave(state)

      if (loaded.source === 'backup') {
        // Show backup recovery toast after a brief delay for mount to settle
        setTimeout(() => {
          refApp.showToast?.(i18n.t('ref_settings_restore_ok'), 'ok')
        }, 800)
      }
    } else if (!saveManager.hasAnySaveSlot()) {
      // CASE 2: no save slots at all — fresh start
      localStorage.removeItem('baron_setup_done')
      liveState = state
      const onboarding = new OnboardingOverlay((country, profile) => {
        applyOnboardingToState(state, country, profile)
        localStorage.setItem('baron_setup_done', '1')
        saveManager.save(state)
        if (!state.isTicking()) state.startTick()
        mountProductionShell(app, state, ads, saveManager, sound)
        saveManager.startAutoSave(state)
      })
      onboarding.show()
    } else {
      // CASE 3: save slots exist but all failed to load
      saveManager.setSaveEnabled(false)
      showRecoveryScreen(app, state, saveManager)
    }

    finalizeBoot(state)
  } catch (err) {
    console.error('Bootstrap hatası:', err)
    reportCrash(err, 'bootstrap')
    showBootFailure(
      i18n.isReady() ? i18n.t('ref_boot_error') : 'Game failed to start. Please reload the page.',
      true,
    )
  }
}

void bootstrap().catch((err) => {
  console.error('Bootstrap failed:', err)
  reportCrash(err, 'bootstrap.catch')
  showBootFailure(
    i18n.isReady() ? i18n.t('ref_boot_error') : 'Game failed to start. Please reload the page.',
    true,
  )
})
