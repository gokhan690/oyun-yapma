import { backRow, refToast } from './refShared'
import type { RefPage } from './RefApp'
import type { GameState } from '../../game/GameState'
import type { SaveManager } from '../../security/SaveManager'
import { i18n, fmt, tRaw, PRODUCTION_LANGS, type LangCode } from '../../i18n'
import { LANG_META } from '../../i18n'
import { applyDocumentTheme } from '../../utils/themeApply'
import { THEMES } from '../../game/Themes'
import { rescheduleFromPrefs } from '../../notifications/NotificationManager'

/** Tema adı: önce yerel metin (v4_theme_<id>), yoksa motordaki ad (eski/bilinmeyen kimlikler). */
function themeName(theme: (typeof THEMES)[number]): string {
  return tRaw(`v4_theme_${theme.id}`) ?? theme.name
}

// Ses tercihleri (GameState'e alan eklenmez). Anahtar/olay adı extras/feedback.ts ile aynıdır.
const FEEL_PREFS_KEY = 'ii_feel_prefs_v1'
interface FeelPrefs { sfx: boolean; volume: number; ambient: boolean }
function readFeelPrefs(): FeelPrefs {
  const d: FeelPrefs = { sfx: true, volume: 0.7, ambient: false }
  try {
    const raw = JSON.parse(localStorage.getItem(FEEL_PREFS_KEY) || '{}') as Partial<FeelPrefs>
    if (typeof raw.sfx === 'boolean') d.sfx = raw.sfx
    if (typeof raw.ambient === 'boolean') d.ambient = raw.ambient
    if (typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= 1) d.volume = raw.volume
  } catch { /* varsayılan */ }
  return d
}
function writeFeelPrefs(p: FeelPrefs, commit: boolean): void {
  if (commit) {
    try { localStorage.setItem(FEEL_PREFS_KEY, JSON.stringify(p)) } catch { /* noop */ }
  }
  window.dispatchEvent(new CustomEvent('ii-feel-prefs', { detail: { ...p, commit } }))
}

interface RefSettingsPageOpts {
  state: GameState
  saveManager: SaveManager
  onBack: () => void
  onPersist: () => void
  onResetConfirmed?: () => void
}

export class RefSettingsPage implements RefPage {
  readonly el: HTMLElement
  get title() { return i18n.t('ref_settings_title') }
  readonly titleDeco = '⚙️'

  private opts: RefSettingsPageOpts

  constructor(opts: RefSettingsPageOpts) {
    this.opts = opts
    this.el = document.createElement('div')
    this.el.className = 'ref-page ref-settings-page'
    this.build()
  }

  private build(): void {
    const { state, saveManager, onBack } = this.opts

    this.el.appendChild(backRow(() => onBack()))

    // V4 LS-22: başlık üst çubuktadır; burada yalnız açıklama satırı (aynı başlık iki kez yazılmaz).
    const title = document.createElement('div')
    title.className = 'ref-settings-header'
    title.innerHTML = `<p class="ref-settings-subtitle">${i18n.t('ref_settings_subtitle')}</p>`
    this.el.appendChild(title)

    // ── Section 1: Language ──
    this.el.appendChild(this.buildSection(i18n.t('ref_settings_lang_title'), this.buildLangSection(), '🌐'))

    // ── Section 2: Appearance ──
    this.el.appendChild(this.buildSection(i18n.t('ref_settings_appearance_title'), this.buildAppearanceSection(state), '🎨'))

    // ── Section 3: Notifications ──
    this.el.appendChild(this.buildSection(i18n.t('ref_settings_notif_title'), this.buildNotifSection(state), '🔔'))

    // ── Section 4: Game Data ──
    this.el.appendChild(this.buildSection(i18n.t('ref_settings_data_title'), this.buildDataSection(state, saveManager), '💾'))

    // ── Reset (danger zone) — only when callback is provided ──
    if (this.opts.onResetConfirmed) {
      this.el.appendChild(this.buildResetSection())
    }

    // ── Nasıl oynanır / sözlük (COMFORT-17/20) — V4 LS-22: ayarların sonunda, ayarlardan önce değil ──
    this.el.appendChild(this.buildHelp())

    // ── Version ──
    const ver = document.createElement('p')
    ver.className = 'ref-settings-version'
    const pkg = (typeof __APP_VERSION__ !== 'undefined') ? __APP_VERSION__ : ''
    ver.textContent = pkg ? `${i18n.t('ref_settings_version')}: ${pkg}` : ''
    this.el.appendChild(ver)
  }

  /** Oyunun terimlerini sade dille açıklayan, her zaman erişilebilir yardım bölümü. Metinler i18n'den. */
  private buildHelp(): HTMLElement {
    const det = document.createElement('details')
    det.className = 'ref-settings-section ref-help'
    const sum = document.createElement('summary')
    sum.className = 'ref-settings-section-title ref-help__sum'
    sum.textContent = `❓  ${i18n.t('ref_settings_help_title')}`
    det.appendChild(sum)
    const intro = document.createElement('p')
    intro.className = 'ref-help__intro'
    intro.textContent = i18n.t('ref_help_intro')
    det.appendChild(intro)
    const ol = document.createElement('ol')
    ol.className = 'ref-help__steps'
    for (const k of ['ref_help_step1', 'ref_help_step2', 'ref_help_step3', 'ref_help_step4'] as const) {
      const li = document.createElement('li')
      li.textContent = i18n.t(k)
      ol.appendChild(li)
    }
    det.appendChild(ol)
    const dl = document.createElement('dl')
    dl.className = 'ref-help__terms'
    const terms = [
      'ref_gl_income', 'ref_gl_networth', 'ref_gl_payback', 'ref_gl_level', 'ref_gl_xp', 'ref_gl_tier',
      'ref_gl_heat', 'ref_gl_ipo', 'ref_gl_torpil', 'ref_gl_prim', 'ref_gl_franchise', 'ref_gl_synergy',
      'ref_gl_finance', 'ref_gl_dynasty', 'ref_gl_reputation', 'ref_gl_stress',
    ] as const
    for (const k of terms) {
      const raw = i18n.t(k)
      const i = raw.indexOf('|')
      const dt = document.createElement('dt')
      dt.textContent = i < 0 ? raw : raw.slice(0, i).trim()
      const dd = document.createElement('dd')
      dd.textContent = i < 0 ? '' : raw.slice(i + 1).trim()
      dl.append(dt, dd)
    }
    det.appendChild(dl)
    return det
  }

  /** Yıkıcı ayar eylemleri için ortak onay penceresi (sıfırlama modalıyla aynı görünüm). */
  private confirmAction(body: string, onYes: () => void): void {
    const ov = document.createElement('div')
    ov.className = 'ref-reset-modal-overlay'
    ov.style.display = 'flex'
    ov.setAttribute('role', 'alertdialog')
    const card = document.createElement('div')
    card.className = 'ref-reset-modal-card'
    const p = document.createElement('p')
    p.className = 'ref-reset-modal-body'
    p.textContent = body
    const acts = document.createElement('div')
    acts.className = 'ref-reset-modal-actions'
    const yes = document.createElement('button')
    yes.type = 'button'; yes.className = 'ref-reset-modal-confirm'
    yes.textContent = i18n.t('ref_settings_confirm_yes')
    const no = document.createElement('button')
    no.type = 'button'; no.className = 'ref-reset-modal-cancel'
    no.textContent = i18n.t('ref_settings_reset_cancel')
    no.addEventListener('click', () => ov.remove())
    yes.addEventListener('click', () => { yes.disabled = true; ov.remove(); onYes() })
    acts.append(no, yes)
    card.append(p, acts)
    ov.appendChild(card)
    this.el.appendChild(ov)
  }

  private buildSection(heading: string, content: HTMLElement, icon = ''): HTMLElement {
    const section = document.createElement('div')
    section.className = 'ref-settings-section'
    const h = document.createElement('div')
    h.className = 'ref-settings-section-title'
    h.textContent = icon ? `${icon}  ${heading}` : heading
    section.appendChild(h)
    section.appendChild(content)
    return section
  }

  private buildLangSection(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'ref-settings-lang-btns'
    const current = i18n.getLang()
    for (const code of PRODUCTION_LANGS) {
      const meta = LANG_META[code as LangCode]
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'ref-settings-lang-btn' + (code === current ? ' active' : '')
      btn.textContent = meta.nativeLabel
      btn.setAttribute('aria-pressed', String(code === current))
      btn.addEventListener('click', async () => {
        if (code === i18n.getLang()) return
        this.opts.onPersist()
        await i18n.setLang(code as LangCode)
        // Dil değişince sayfa yeniden yüklenir; oyuncu Ayarlar'da kalsın (ana sayfaya atılmasın).
        try { sessionStorage.setItem('ref_reopen', 'settings') } catch { /* noop */ }
        location.reload()
      })
      wrap.appendChild(btn)
    }
    return wrap
  }

  private buildAppearanceSection(state: GameState): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'ref-settings-appearance'

    // Theme selector
    const themeWrap = document.createElement('div')
    themeWrap.className = 'ref-settings-theme-wrap'
    const themeLabel = document.createElement('div')
    themeLabel.className = 'ref-settings-item-label'
    themeLabel.textContent = i18n.t('ref_settings_theme_title')
    themeWrap.appendChild(themeLabel)
    const themeRow = document.createElement('div')
    themeRow.className = 'ref-settings-theme-row'
    const themeNote = document.createElement('div')
    themeNote.className = 'ref-settings-theme-note'
    themeNote.setAttribute('role', 'status')
    themeNote.setAttribute('aria-live', 'polite')
    const reqText = (theme: (typeof THEMES)[number]): string =>
      theme.ipoRequired
        ? fmt('ref_settings_theme_ipo_fmt', { n: String(theme.ipoRequired) })
        : fmt('ref_settings_theme_tier_fmt', { tier: String(theme.unlockTier) })
    const buttons: Array<{ id: string; btn: HTMLButtonElement }> = []
    const syncLocks = (): void => {
      for (const { id, btn } of buttons) {
        const on = id === state.activeTheme
        btn.classList.toggle('active', on)
        btn.setAttribute('aria-pressed', String(on))
      }
    }
    for (const theme of THEMES) {
      const locked = !state.unlockedThemes.has(theme.id)
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'ref-settings-theme-btn'
        + (theme.id === state.activeTheme ? ' active' : '')
        + (locked ? ' locked' : '')
      const label = locked ? `${themeName(theme)} — ${i18n.t('ref_settings_theme_locked')}: ${reqText(theme)}` : themeName(theme)
      btn.title = label
      btn.setAttribute('aria-label', label)
      btn.setAttribute('aria-pressed', String(theme.id === state.activeTheme))
      if (locked) btn.setAttribute('aria-disabled', 'true')
      // V4 LS-09: ad ve (kilitliyse) gereksinim her karoda görünür; yalnız emoji değil.
      const sw = document.createElement('span')
      sw.className = 'ref-settings-theme-btn__sw'
      sw.setAttribute('aria-hidden', 'true')
      sw.textContent = theme.emoji ?? ''
      // Tema rengi veri kaynaklı (Themes.ts); yoksa token rengi
      sw.style.background = (theme.colors?.[1]) ?? 'var(--r-muted-lt)'
      const nm = document.createElement('span')
      nm.className = 'ref-settings-theme-btn__name'
      nm.textContent = themeName(theme)
      btn.append(sw, nm)
      if (locked) {
        const req = document.createElement('span')
        req.className = 'ref-settings-theme-btn__req'
        req.textContent = `🔒 ${reqText(theme)}`
        btn.appendChild(req)
      }
      btn.addEventListener('click', () => {
        if (!state.unlockedThemes.has(theme.id)) {
          // Kilitli: hiçbir şey değişmez, yalnız gereksinim açıklanır.
          themeNote.textContent = `🔒 ${themeName(theme)}: ${reqText(theme)}`
          themeNote.classList.add('show')
          return
        }
        state.setActiveTheme(theme.id)
        if (state.activeTheme !== theme.id) return
        applyDocumentTheme(theme.id)
        this.opts.onPersist()
        themeNote.textContent = themeName(theme)
        themeNote.classList.add('show')
        syncLocks()
      })
      buttons.push({ id: theme.id, btn })
      themeRow.appendChild(btn)
    }
    themeWrap.appendChild(themeRow)
    themeWrap.appendChild(themeNote)
    wrap.appendChild(themeWrap)

    // Reduced motion toggle
    wrap.appendChild(this.buildToggle(
      i18n.t('ref_settings_reduced_motion'),
      state.reducedMotion,
      (val) => {
        state.reducedMotion = val
        document.documentElement.classList.toggle('reduced-motion', val)
        this.opts.onPersist()
      },
    ))

    // Haptics toggle
    wrap.appendChild(this.buildToggle(
      i18n.t('ref_settings_haptic'),
      state.hapticsEnabled,
      (val) => {
        state.hapticsEnabled = val
        this.opts.onPersist()
        if (val && typeof navigator.vibrate === 'function') {
          try { navigator.vibrate(12) } catch { /* noop */ }
        }
      },
    ))

    // Ses: tercihler localStorage'da; feedback eklentisi 'ii-feel-prefs' olayıyla uygular.
    // V4 LS-08: ses efektleri kapalıyken fon sesi ve ses düzeyi çalışmaz → devre dışı ve açıklamalı (değer korunur).
    const prefs = readFeelPrefs()
    const soundNote = document.createElement('p')
    soundNote.className = 'ref-settings-sound-note'
    soundNote.textContent = i18n.t('ref_settings_sound_needed')
    const sfxRow = this.buildToggle(
      i18n.t('ref_settings_sound'),
      prefs.sfx,
      (val) => { prefs.sfx = val; writeFeelPrefs(prefs, true); syncSoundDeps() },
    )
    const volRow = this.buildSlider(
      i18n.t('ref_settings_volume'),
      prefs.volume,
      (val, commit) => { prefs.volume = val; writeFeelPrefs(prefs, commit) },
    )
    const ambRow = this.buildToggle(
      i18n.t('ref_settings_ambient'),
      prefs.ambient,
      (val) => { prefs.ambient = val; writeFeelPrefs(prefs, true) },
    )
    const syncSoundDeps = (): void => {
      for (const row of [volRow, ambRow]) {
        row.classList.toggle('is-disabled', !prefs.sfx)
        row.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input').forEach((c) => { c.disabled = !prefs.sfx })
      }
      soundNote.hidden = prefs.sfx
    }
    wrap.append(sfxRow, soundNote, volRow, ambRow)
    syncSoundDeps()

    return wrap
  }

  private buildNotifSection(state: GameState): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'ref-settings-notifs'

    const prefs = state.notificationPrefs
    wrap.appendChild(this.buildToggle(
      i18n.t('ref_settings_notif_daily'),
      prefs.dailyReward,
      (val) => {
        state.notificationPrefs.dailyReward = val
        this.opts.onPersist()
        void rescheduleFromPrefs(state.notificationPrefs)
      },
    ))
    wrap.appendChild(this.buildToggle(
      i18n.t('ref_settings_notif_income'),
      prefs.passiveIncome,
      (val) => {
        state.notificationPrefs.passiveIncome = val
        this.opts.onPersist()
        void rescheduleFromPrefs(state.notificationPrefs)
      },
    ))
    wrap.appendChild(this.buildToggle(
      i18n.t('ref_settings_notif_goal'),
      prefs.goalNear,
      (val) => {
        state.notificationPrefs.goalNear = val
        this.opts.onPersist()
        void rescheduleFromPrefs(state.notificationPrefs)
      },
    ))

    return wrap
  }

  private buildDataSection(state: GameState, saveManager: SaveManager): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'ref-settings-data'

    // Export
    const exportWrap = document.createElement('div')
    exportWrap.className = 'ref-settings-data-item'
    const exportLabel = document.createElement('div')
    exportLabel.className = 'ref-settings-item-label'
    exportLabel.textContent = i18n.t('ref_settings_export')
    exportWrap.appendChild(exportLabel)
    const exportBtn = document.createElement('button')
    exportBtn.type = 'button'
    exportBtn.className = 'ref-settings-action-btn'
    exportBtn.textContent = i18n.t('ref_settings_export_copy_btn')
    exportBtn.addEventListener('click', () => {
      try {
        const code = saveManager.exportLegacyCode(state)
        navigator.clipboard.writeText(code).then(() => {
          refToast(i18n.t('ref_settings_export_copied'), 'ok')
        }).catch(() => {
          // Fallback: textarea select
          const ta = document.createElement('textarea')
          ta.value = code
          ta.style.position = 'fixed'
          ta.style.top = '-9999px'
          document.body.appendChild(ta)
          ta.select()
          document.execCommand('copy')
          ta.remove()
          refToast(i18n.t('ref_settings_export_copied'), 'ok')
        })
      } catch {
        refToast(i18n.t('ref_settings_restore_fail'), 'err')
      }
    })
    exportWrap.appendChild(exportBtn)
    wrap.appendChild(exportWrap)

    // Import
    const importWrap = document.createElement('div')
    importWrap.className = 'ref-settings-data-item'
    const importLabel = document.createElement('div')
    importLabel.className = 'ref-settings-item-label'
    importLabel.textContent = i18n.t('ref_settings_import')
    importWrap.appendChild(importLabel)
    const importTa = document.createElement('textarea')
    importTa.className = 'ref-settings-import-ta'
    importTa.placeholder = i18n.t('ref_settings_import_placeholder')
    importTa.rows = 3
    importWrap.appendChild(importTa)
    const importMsg = document.createElement('div')
    importMsg.className = 'ref-settings-import-msg'
    importMsg.style.display = 'none'
    importWrap.appendChild(importMsg)
    const importBtn = document.createElement('button')
    importBtn.type = 'button'
    importBtn.className = 'ref-settings-action-btn'
    importBtn.textContent = i18n.t('ref_settings_import_btn')
    importBtn.addEventListener('click', () => {
      const code = importTa.value.trim()
      if (!code) return
      this.confirmAction(i18n.t('ref_settings_import_confirm'), () => {
        const result = saveManager.importLegacyCode(state, code)
        if (result.ok) {
          importMsg.textContent = i18n.t('ref_settings_import_ok')
          importMsg.className = 'ref-settings-import-msg ok'
          importMsg.style.display = 'block'
          setTimeout(() => location.reload(), 800)
        } else {
          const reasonKey: Record<string, Parameters<typeof i18n.t>[0]> = {
            empty: 'hp_imp_empty', invalid: 'fl1_imp_invalid', corrupt: 'fl1_imp_corrupt', unverified: 'fl1_imp_unverified',
            unreadable: 'fl1_imp_unreadable', newer: 'fl1_imp_newer', apply: 'fl1_imp_apply',
          }
          importMsg.textContent = result.reason && reasonKey[result.reason] ? i18n.t(reasonKey[result.reason]!) : i18n.t('ref_settings_restore_fail')
          importMsg.className = 'ref-settings-import-msg err'
          importMsg.style.display = 'block'
        }
      })
    })
    importWrap.appendChild(importBtn)
    wrap.appendChild(importWrap)

    // Restore backup
    const restoreWrap = document.createElement('div')
    restoreWrap.className = 'ref-settings-data-item'
    const hasBackup = saveManager.hasBackup()
    const restoreBtn = document.createElement('button')
    restoreBtn.type = 'button'
    restoreBtn.className = 'ref-settings-action-btn'
    restoreBtn.disabled = !hasBackup
    if (!hasBackup) restoreBtn.title = i18n.t('ref_settings_no_backup')
    restoreBtn.textContent = hasBackup
      ? i18n.t('ref_settings_restore_backup')
      : i18n.t('ref_settings_no_backup')
    if (hasBackup) {
      const restoreMsg = document.createElement('div')
      restoreMsg.className = 'ref-settings-import-msg'
      restoreMsg.style.display = 'none'
      restoreBtn.addEventListener('click', () => this.confirmAction(i18n.t('ref_settings_restore_confirm'), () => {
        saveManager.setSaveEnabled(true)
        const ok = saveManager.tryRestoreBackup(state)
        if (ok) {
          location.reload()
        } else {
          saveManager.setSaveEnabled(false)
          restoreMsg.textContent = i18n.t('ref_settings_restore_fail')
          restoreMsg.className = 'ref-settings-import-msg err'
          restoreMsg.style.display = 'block'
        }
      }))
      restoreWrap.appendChild(restoreBtn)
      restoreWrap.appendChild(restoreMsg)
    } else {
      restoreWrap.appendChild(restoreBtn)
    }
    wrap.appendChild(restoreWrap)

    return wrap
  }

  private buildResetSection(): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'ref-settings-reset-zone'

    const resetBtn = document.createElement('button')
    resetBtn.type = 'button'
    resetBtn.className = 'ref-settings-reset-btn'
    resetBtn.textContent = `⚠️  ${i18n.t('ref_settings_reset_btn')}`

    // Modal overlay (hidden initially)
    const modal = document.createElement('div')
    modal.className = 'ref-reset-modal-overlay'
    modal.style.display = 'none'
    modal.innerHTML = `
      <div class="ref-reset-modal-card">
        <h3 class="ref-reset-modal-title">${i18n.t('ref_settings_reset_title')}</h3>
        <p class="ref-reset-modal-body">${i18n.t('ref_settings_reset_body')}</p>
        <div class="ref-reset-modal-actions">
          <button type="button" class="ref-reset-modal-confirm">${i18n.t('ref_settings_reset_confirm')}</button>
          <button type="button" class="ref-reset-modal-cancel">${i18n.t('ref_settings_reset_cancel')}</button>
        </div>
      </div>
    `

    resetBtn.addEventListener('click', () => {
      modal.style.display = 'flex'
    })
    modal.querySelector('.ref-reset-modal-cancel')!.addEventListener('click', () => {
      modal.style.display = 'none'
    })
    modal.querySelector('.ref-reset-modal-confirm')!.addEventListener('click', () => {
      modal.style.display = 'none'
      this.opts.onResetConfirmed?.()
    })

    wrap.appendChild(resetBtn)
    wrap.appendChild(modal)
    return wrap
  }

  private buildSlider(label: string, initial: number, onChange: (val: number, commit: boolean) => void): HTMLElement {
    const row = document.createElement('div')
    row.className = 'ref-settings-toggle-row ref-settings-slider-row'
    const lbl = document.createElement('label')
    lbl.className = 'ref-settings-toggle-label'
    lbl.textContent = label
    const input = document.createElement('input')
    input.type = 'range'
    input.className = 'ref-settings-slider'
    input.min = '0'
    input.max = '100'
    input.step = '5'
    input.value = String(Math.round(initial * 100))
    input.setAttribute('aria-label', label)
    lbl.htmlFor = (input.id = 'ref-settings-vol-' + Math.random().toString(36).slice(2, 7))
    input.addEventListener('input', () => onChange(Number(input.value) / 100, false))
    input.addEventListener('change', () => onChange(Number(input.value) / 100, true))
    row.appendChild(lbl)
    row.appendChild(input)
    return row
  }

  private buildToggle(label: string, initial: boolean, onChange: (val: boolean) => void): HTMLElement {
    const row = document.createElement('div')
    row.className = 'ref-settings-toggle-row'
    const lbl = document.createElement('span')
    lbl.className = 'ref-settings-toggle-label'
    lbl.textContent = label
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'ref-settings-toggle' + (initial ? ' on' : '')
    btn.setAttribute('role', 'switch')
    btn.setAttribute('aria-checked', String(initial))
    btn.setAttribute('aria-label', label)
    // Dokunma alanı 44px yükseklikte; görünen hap içteki iz öğesidir.
    const track = document.createElement('span')
    track.className = 'ref-settings-toggle__track'
    track.setAttribute('aria-hidden', 'true')
    btn.appendChild(track)
    let state = initial
    btn.addEventListener('click', () => {
      state = !state
      btn.classList.toggle('on', state)
      btn.setAttribute('aria-checked', String(state))
      onChange(state)
    })
    row.appendChild(lbl)
    row.appendChild(btn)
    return row
  }

  destroy(): void {
    // No subscriptions to clean up
  }
}

// Declare __APP_VERSION__ to avoid TS error; injected by Vite
declare const __APP_VERSION__: string | undefined
