import { assetUrl } from '../../utils/assetUrl'
import { i18n } from '../../i18n'
import type { GameState } from '../../game/GameState'
import { PRODUCERS } from '../../game/Economy'

/** Base-path uyumlu asset yolu (baştaki / opsiyonel). */
export function ua(p: string): string {
  return assetUrl(p.startsWith('/') ? p.slice(1) : p)
}

/** Büyük sayı birimleri (1e3 adımlarla): K, M, B, T, Qa (1e15), Qi (1e18), Sx, Sp, Oc, No, Dc. */
const MONEY_UNITS = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'] as const

/**
 * Kısa para metni (₺ öneksiz, işaretsiz). Normal değerlerde eski formatMoney ile aynı
 * (<10 → 1 ondalık, <1000 → tam sayı, K/M için 10'un altında 1 ondalık yoksa 0, B ve üstü 1 ondalık);
 * fark yalnız sınırlarda: önce YUVARLA, sonra birimi seç (999.999 → 1.0M, 9.9999K → 10K) ve
 * ₺1T üstü için Qa/Qi/Sx… birimleri var (eskiden "₺1000.0T" / "₺2500000.0T"). 0 → "0" ("0.0" değil).
 */
export function compactMoney(value: number): string {
  if (!Number.isFinite(value)) return value > 0 ? '∞' : '0'
  const v = Math.max(0, value)
  if (v < 1000) {
    if (v < 9.95) return v < 0.05 ? '0' : v.toFixed(1)
    return String(Math.floor(v < 10 ? 10 : v))
  }
  let unit = 1
  while (unit < MONEY_UNITS.length - 1 && v >= Math.pow(1000, unit + 1)) unit++
  for (;;) {
    const scaled = v / Math.pow(1000, unit)
    // K/M: 10'un altında 1 ondalık, üstünde tam sayı. B ve üstü: hep 1 ondalık.
    let text = unit <= 2 && scaled >= 10 ? scaled.toFixed(0) : scaled.toFixed(1)
    if (unit <= 2 && scaled < 10 && Number(text) >= 10) text = scaled.toFixed(0)
    if (Number(text) >= 1000) {
      if (unit < MONEY_UNITS.length - 1) { unit++; continue }
      return v.toExponential(1).replace('e+', 'e')
    }
    return `${text}${MONEY_UNITS[unit]}`
  }
}

/**
 * ₺ kısaltmalı para formatı (RefApp'in tüm sayfaları bunu kullanır). Normal değerlerde eski
 * oyunun formatMoney'siyle aynı çıktı; sınırlar ve ₺1T üstü düzeltildi — bkz. compactMoney.
 */
export function fmtMoney(n: number): string {
  const body = compactMoney(Math.abs(n))
  const neg = n < 0 && body !== '0' ? '-' : ''
  return `${neg}₺${body}`
}

/** Tam sayı tutarlarda gereksiz `.0` göstermez (ör. ₺1.0 → ₺1, ₺3.0K → ₺3K, ₺1.0Qa → ₺1Qa). */
export function fmtMoneyTrim(n: number): string {
  return fmtMoney(n).replace(/\.0(?=(?:[KMBT]|Qa|Qi|Sx|Sp|Oc|No|Dc)?$)/, '')
}

/**
 * "Net servet" — oyun genelinde TEK tanım: nakit + yatırımlar (hisse/banka) + firmaların alış bedeli − borç.
 * Motor tek fonksiyon sunarsa (`empireNetWorth`) o kullanılır; yoksa ana sayfa kahramanıyla AYNI hesap
 * (financeNetWorth + sahip olunan firmaların alış bedeli). Başlık unvanı, profil girişi ve ana sayfa bunu okur.
 */
export function netWorthOf(state: GameState): number {
  const eng = (state as unknown as { empireNetWorth?: () => number }).empireNetWorth
  if (typeof eng === 'function') return Math.round(eng.call(state))
  let firms = 0
  for (const p of PRODUCERS) {
    const owned = state.producers[p.id] ?? 0
    if (owned > 0) firms += state.producerCostFor(p, 0, owned)
  }
  return Math.round(state.financeNetWorth() + firms)
}

/** "Günlük net gelir" — motorun her gün hesaba GERÇEKTEN yatırdığı toplam (işletmeler + maaş − yönetici maaşları). */
export function dailyNetIncomeOf(state: GameState): number {
  try { return state.dailySettlementBreakdown().total } catch { return state.incomePerDay() }
}

/** Oyuncu/dış kaynaklı metni innerHTML'e güvenle gömmek için kaçış (SHELL-16). */
export function escapeHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;'
  ))
}

/**
 * TUR14 (kalan iş) — Locale-aware imzalı "günlük tutar" (ör. −₺587/gün).
 * İşaret + para tek bir LTR `<bdi>` içinde izole edilir → Arapça/RTL'de sayı ve
 * para işareti dağılmaz ("g/587-₺" gibi bozulma olmaz); gün eki aktif dilde gelir.
 * Eksi işareti U+2212 (gerçek eksi), gereksiz `.0` yok, pozitifte `+`.
 */
export function formatSignedMoneyPerDay(amount: number): string {
  const sign = amount > 0 ? '+' : amount < 0 ? '−' : ''
  const money = fmtMoneyTrim(Math.abs(amount))
  const unit = i18n.t('time_day')
  return `<bdi dir="ltr">${sign}${money}</bdi>/${unit}`
}

/** Yıldız satırı HTML'i. */
export function starsHtml(count: number, max = 5): string {
  return Array.from({ length: max }, (_, i) =>
    `<span class="${i < count ? 'on' : 'off'}">★</span>`
  ).join('')
}

/** Kısa süreli bildirim (satın alma başarı/başarısızlık geri bildirimi). */
let refToastEl: HTMLElement | null = null
let refToastTimer: number | null = null
let refToastGapTimer: number | null = null
let refToastPlaceTimer: number | null = null
interface QueuedToast { message: string; kind: 'ok' | 'err' }
const refToastQueue: QueuedToast[] = []
let refToastCurrent: QueuedToast | null = null
const TOAST_MAX_QUEUE = 4
const TOAST_GAP_MS = 160

/** Okuma süresi: mesaj uzunluğuna göre 2.4–5 sn; hata mesajı biraz daha uzun kalır. */
function toastDuration(t: QueuedToast): number {
  const base = 1900 + t.message.length * 42
  return Math.min(5000, Math.max(2400, t.kind === 'err' ? base + 600 : base))
}

function toastEl(): HTMLElement {
  if (!refToastEl) {
    refToastEl = document.createElement('div')
    refToastEl.className = 'ref-toast'
    refToastEl.setAttribute('role', 'status')
    refToastEl.setAttribute('aria-live', 'polite')
    document.body.appendChild(refToastEl)
  }
  return refToastEl
}

/** Dokunulabilir öğe seçicisi: toast bandı bunların üzerine oturmaz. */
const TOAST_INTERACTIVE = 'button, a[href], input, select, textarea, summary, [role="button"], [tabindex]:not([tabindex="-1"])'

/**
 * Bu nokta dokunulursa BİRİNCİL bir kontrole mi gider ve o kontrol sayfa akışının dışında mı?
 * Sayfa gövdesindeki (kayan) kontroller toast altında kalabilir; ama dock, alt çubuk, açık bir katmanın / sheet'in
 * (position: fixed) düğmeleri asla örtülmez. Üstteki en üst öğe bakılır (scrim dokunmayı yutar → altındaki sayılmaz).
 */
function coversProtectedControl(x: number, y: number): boolean {
  const top = document.elementsFromPoint(x, y).find((el) => !(el as HTMLElement).classList?.contains('ref-toast'))
  const ctl = top?.closest(TOAST_INTERACTIVE) as HTMLElement | null
  if (!ctl) return false
  const body = ctl.closest('.ref-body')
  if (!body) return true // dock / alt çubuk / karar-ödül katmanı / header düğmeleri
  // Gövde içinde: yalnız position: fixed bir sheet/scrim içindeyse korunur.
  for (let el: HTMLElement | null = ctl; el && el !== body; el = el.parentElement) {
    if (getComputedStyle(el).position === 'fixed') return true
  }
  return false
}

function bandIsFree(rect: DOMRect): boolean {
  if (rect.width <= 0) return true
  const xs: number[] = []
  for (let x = rect.left + 6; x < rect.right - 4; x += 26) xs.push(x)
  xs.push(rect.right - 6)
  const ys = [rect.top + 3, rect.top + rect.height / 2, rect.bottom - 3]
  return !xs.some((x) => ys.some((y) => coversProtectedControl(x, y)))
}

/**
 * TEK toast bandı. Varsayılan: dock'un hemen üstü. O bant bir katmanın/sheet'in/dock'un düğmesini örtecekse
 * (sandık açılış sheet'i, alt sheet'ler, haber kartı, açık fırsat kartı…) aynı mesaj üst banda (zaman çubuğunun altı)
 * taşınır; orada da korunan bir kontrol varsa en üste (güvenli alan) çıkar. Ölçüm mesaj yerleştirildikten SONRA yapılır.
 */
function placeToast(el: HTMLElement): void {
  el.classList.remove('is-top')
  el.style.removeProperty('--toast-top')
  if (bandIsFree(el.getBoundingClientRect())) return
  const chrome = document.querySelector('.ref-timebar, .ref-header')
  const chromeBottom = chrome ? chrome.getBoundingClientRect().bottom : 0
  const candidates = [Math.max(chromeBottom + 8, 8), 8]
  for (const top of candidates) {
    el.classList.add('is-top')
    el.style.setProperty('--toast-top', `${Math.round(top)}px`)
    if (bandIsFree(el.getBoundingClientRect())) return
  }
}

function showToastNow(t: QueuedToast): void {
  const el = toastEl()
  refToastCurrent = t
  el.textContent = t.message
  el.setAttribute('role', t.kind === 'err' ? 'alert' : 'status')
  el.classList.remove('ok', 'err', 'show')
  void el.offsetWidth   // reflow → geçiş yeniden tetiklensin
  el.classList.add(t.kind)
  placeToast(el)
  el.classList.add('show')
  // Toast ekrandayken yeni bir kart/sheet açılırsa (yarış) bant yeniden ölçülür.
  if (refToastPlaceTimer !== null) window.clearInterval(refToastPlaceTimer)
  refToastPlaceTimer = window.setInterval(() => placeToast(el), 250)
  if (refToastTimer !== null) window.clearTimeout(refToastTimer)
  refToastTimer = window.setTimeout(hideToast, toastDuration(t))
}

function hideToast(): void {
  refToastTimer = null
  if (refToastPlaceTimer !== null) { window.clearInterval(refToastPlaceTimer); refToastPlaceTimer = null }
  refToastEl?.classList.remove('show')
  refToastCurrent = null
  if (refToastGapTimer !== null) window.clearTimeout(refToastGapTimer)
  refToastGapTimer = window.setTimeout(() => {
    refToastGapTimer = null
    const next = refToastQueue.shift()
    if (next) showToastNow(next)
  }, TOAST_GAP_MS)
}

/**
 * Kısa süreli bildirim. TEK toast öğesi, ama SIRALI: yeni mesaj eskisini ezmez, sıraya girer
 * (aynı mesaj art arda gelirse tekrar edilmez; sıra en çok 4). Hata ('err') beklemez: gösterilen
 * 'ok' mesajının yerine hemen geçer, böylece geri bildirim gecikmez. Süre metin uzunluğuna göre.
 */
export function refToast(message: string, kind: 'ok' | 'err' = 'ok'): void {
  if (!message) return
  const t: QueuedToast = { message, kind }
  if (refToastCurrent && refToastCurrent.message === message && refToastCurrent.kind === kind) {
    // Aynı mesaj ekrandayken tekrar: süreyi uzat, yeniden çizme/sıralama yok.
    if (refToastTimer !== null) window.clearTimeout(refToastTimer)
    refToastTimer = window.setTimeout(hideToast, toastDuration(t))
    return
  }
  if (kind === 'err') {
    // Hata hemen görünür; bekleyen 'ok' mesajlarından önce gelir.
    if (refToastGapTimer !== null) { window.clearTimeout(refToastGapTimer); refToastGapTimer = null }
    showToastNow(t)
    return
  }
  const last = refToastQueue[refToastQueue.length - 1]
  if (last && last.message === message && last.kind === kind) return
  if (!refToastCurrent && refToastGapTimer === null && refToastQueue.length === 0) {
    showToastNow(t)
    return
  }
  refToastQueue.push(t)
  while (refToastQueue.length > TOAST_MAX_QUEUE) {
    const i = refToastQueue.findIndex((q) => q.kind === 'ok')
    refToastQueue.splice(i < 0 ? 0 : i, 1)
  }
}

/**
 * TUR14 — Bottom-sheet/dialog panelleri için ortak dismiss davranışı: açılışta
 * arka sayfa scroll'unu kilitler + ESC tuşuyla kapanışı bağlar. Dönen temizleyici
 * panel kapanırken çağrılmalı (scroll geri açılır, listener kalkar).
 */
export function registerSheetDismiss(close: () => void): () => void {
  document.body.classList.add('ref-sheet-open')
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
  document.addEventListener('keydown', onKey)
  return () => {
    document.removeEventListener('keydown', onKey)
    document.body.classList.remove('ref-sheet-open')
  }
}

/** Header'dan açılan sayfalar için "‹ Geri" satırı (RefAchievementsPage deseni). */
export function backRow(onBack: () => void, rightText?: string): HTMLElement {
  const top = document.createElement('div')
  top.className = 'ref-ach-top ref-page-topbar'
  top.innerHTML = `
    <button class="ref-back-btn" type="button">${i18n.t('ref_back')}</button>
    ${rightText ? `<span class="ref-ach-count">${rightText}</span>` : ''}
  `
  top.querySelector('.ref-back-btn')!.addEventListener('click', onBack)
  return top
}

/** Bölüm başlığı satırı oluşturur (opsiyonel "tümü" linki). */
export function sectionTitle(text: string, action?: string): HTMLElement {
  const el = document.createElement('div')
  el.className = 'ref-sec-title'
  el.innerHTML = `<span>${text}</span>${action ? `<span class="ref-sec-action">${action}</span>` : ''}`
  return el
}

/** Tam-örnek (henüz GameState'e bağlı olmayan) ekranlar için demo şeridi.
 *  Bu ekranlar yalnızca görsel önizlemedir; hiçbir gerçek oyun verisi/işlemi yoktur. */
export function demoBanner(text: string): HTMLElement {
  const el = document.createElement('div')
  el.className = 'ref-demo-banner'
  el.innerHTML = `<span>🧪</span><span><b>${i18n.t('ref_demo_banner_prefix')}</b> ${text}</span>`
  return el
}

/* ───────── Mini SVG grafik yardımcıları (static mock görsel) ───────── */

/** Alan/çizgi grafiği (0-1 normalize değerler). */
export function areaChartSvg(values: number[], color = '#13B8A6', w = 300, h = 84): string {
  const max = Math.max(...values, 1)
  const min = Math.min(...values, 0)
  const span = max - min || 1
  const stepX = w / (values.length - 1)
  const pts = values.map((v, i) => [i * stepX, h - 6 - ((v - min) / span) * (h - 14)])
  const line = pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
  const area = `${line} ${w},${h} 0,${h}`
  const id = 'g' + Math.random().toString(36).slice(2, 7)
  const dots = pts.map((p) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.4" fill="${color}"/>`).join('')
  return `<svg viewBox="0 0 ${w} ${h}" class="ref-area-svg" preserveAspectRatio="none">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${color}" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="${color}" stop-opacity="0"/>
    </linearGradient></defs>
    <polygon points="${area}" fill="url(#${id})"/>
    <polyline points="${line}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    ${dots}
  </svg>`
}

/** Donut grafiği + segmentler. */
export function donutSvg(segments: { value: number; color: string }[], size = 96, stroke = 16): string {
  const total = segments.reduce((s, x) => s + x.value, 0) || 1
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  let offset = 0
  const arcs = segments.map((s) => {
    const len = (s.value / total) * c
    const arc = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none"
      stroke="${s.color}" stroke-width="${stroke}"
      stroke-dasharray="${len.toFixed(2)} ${(c - len).toFixed(2)}"
      stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>`
    offset += len
    return arc
  }).join('')
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="ref-donut-svg">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(0,0,0,0.06)" stroke-width="${stroke}"/>
    ${arcs}
  </svg>`
}

/** Yarım daire gauge (0-100). Temiz, simetrik semicircle. */
export function gaugeSvg(pct: number, color = '#28C76F', w = 160, h = 96): string {
  const p = Math.min(100, Math.max(0, pct))
  const r = 60
  const cx = w / 2
  const cy = h - 14
  const a = Math.PI * (1 - p / 100)
  const x = cx + r * Math.cos(a)
  const y = cy - r * Math.sin(a)
  // Yarım daire yayı her zaman ≤180° → large-arc-flag SABİT 0.
  // (Eski kod pct>50'de 1 yapıyordu; yay uzun yoldan dönüp şekli bozuyordu.)
  return `<svg viewBox="0 0 ${w} ${h}" class="ref-gauge-svg">
    <path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="rgba(18,58,82,0.10)" stroke-width="12" stroke-linecap="round"/>
    <path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}" fill="none" stroke="${color}" stroke-width="12" stroke-linecap="round"/>
    <text x="${cx}" y="${cy - 12}" text-anchor="middle" font-size="24" font-weight="900" fill="#123A52">${Math.round(p)}%</text>
  </svg>`
}

/** Dairesel ilerleme halkası + merkez metin. */
export function ringSvg(pct: number, centerTop: string, centerSub: string, size = 116, stroke = 12, color = '#13B8A6'): string {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const len = (Math.min(100, Math.max(0, pct)) / 100) * c
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="ref-ring-svg">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(0,0,0,0.08)" stroke-width="${stroke}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}"
      stroke-linecap="round" stroke-dasharray="${len.toFixed(2)} ${(c - len).toFixed(2)}"
      transform="rotate(-90 ${size / 2} ${size / 2})"/>
    <text x="${size / 2}" y="${size / 2 - 2}" text-anchor="middle" font-size="26" font-weight="900" fill="#123A52">${centerTop}</text>
    <text x="${size / 2}" y="${size / 2 + 16}" text-anchor="middle" font-size="10" font-weight="700" fill="#5F7F91">${centerSub}</text>
  </svg>`
}
