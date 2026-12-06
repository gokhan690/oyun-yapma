// Tema token katmanı (html.theme-* → --r-* geçersiz kılmaları). Tema uygulanan her yerde yüklensin.
import '../ui/ref/pages/themes.css'
import '../ui/ref/pages/comfort.css'
import { THEMES, themeDef, type ThemeId } from '../game/Themes'

const EXTRA_THEME_CLASSES = ['theme-light', 'theme-dark']

/** Kayıt şifreli olduğu için ilk boyamadan önce okunamaz; son uygulanan temayı düz anahtarla yansıtırız. */
const THEME_MIRROR_KEY = 'ii_active_theme'

function readMirror(): ThemeId | null {
  try {
    const v = localStorage.getItem(THEME_MIRROR_KEY)
    return v && THEMES.some((t) => t.id === v) ? (v as ThemeId) : null
  } catch {
    return null
  }
}

function writeMirror(id: ThemeId): void {
  try {
    localStorage.setItem(THEME_MIRROR_KEY, id)
  } catch {
    /* gizli mod / kota: yalnız ilk boyama iyileştirmesi, kritik değil */
  }
}

let originalThemeColor: string | null = null

/** Durum çubuğu rengi: açık/varsayılan temada index.html'deki özgün değer korunur. */
function syncThemeColorMeta(activeTheme: ThemeId): void {
  try {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) return
    if (originalThemeColor === null) originalThemeColor = meta.content
    if (activeTheme === 'default' || activeTheme === 'light') {
      meta.content = originalThemeColor
      return
    }
    const top = getComputedStyle(document.documentElement).getPropertyValue('--r-sky-top').trim()
    if (top) meta.content = top
  } catch {
    /* kozmetik */
  }
}

function setThemeClass(activeTheme: ThemeId): void {
  const html = document.documentElement
  for (const t of THEMES) {
    if (t.cssClass) html.classList.remove(t.cssClass)
  }
  for (const cls of EXTRA_THEME_CLASSES) {
    html.classList.remove(cls)
  }
  const def = themeDef(activeTheme)
  if (def.cssClass) html.classList.add(def.cssClass)
}

export function applyDocumentTheme(activeTheme: ThemeId): void {
  setThemeClass(activeTheme)
  writeMirror(activeTheme)
  syncThemeColorMeta(activeTheme)
}

// Modül yüklenir yüklenmez (kayıt okunmadan ve arayüz kurulmadan önce) son temayı uygula:
// kayıtlı koyu tema açılışta açık temayla yanıp sönmesin. Gerçek değer sonra applyDocumentTheme ile doğrulanır.
if (typeof document !== 'undefined') {
  const early = readMirror()
  if (early) {
    setThemeClass(early)
    syncThemeColorMeta(early)
  }
}
