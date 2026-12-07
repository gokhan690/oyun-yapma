import { assetUrl } from '../../utils/assetUrl'
import { i18n, fmt } from '../../i18n'
import type { GameState } from '../../game/GameState'
import { achievementName, type AchievementDef } from '../../game/Achievements'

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
/**
 * UI-FIX 3: TEK alım onay kuralı (firma listesi + firma detayı, tüm adetler: 1× / 10× / 100× / Max).
 * Toplam tutar nakdin en az %25'i ise onay sheet'i (tam toplamla) açılır; değilse anında alınır.
 */
export const BUY_CONFIRM_CASH_SHARE = 0.25
export function buyNeedsConfirm(cost: number, money: number): boolean {
  return money > 0 && cost <= money && cost >= money * BUY_CONFIRM_CASH_SHARE
}

export function fmtMoney(n: number): string {
  const body = compactMoney(Math.abs(n))
  const neg = n < 0 && body !== '0' ? '-' : ''
  return `${neg}₺${body}`
}

/** Tam sayı tutarlarda gereksiz `.0` göstermez (ör. ₺1.0 → ₺1, ₺3.0K → ₺3K, ₺1.0Qa → ₺1Qa). */
/** Tam tutar (binlik ayraçlı): "₺5.250". Başarı ödülleri ve talep satırları kısaltılmadan gösterilir. */
export function fmtMoneyExact(n: number): string {
  const lang = document.documentElement.getAttribute('lang') || 'tr'
  return `₺${Math.round(n).toLocaleString(lang)}`
}

export function fmtMoneyTrim(n: number): string {
  return fmtMoney(n).replace(/\.0(?=(?:[KMBT]|Qa|Qi|Sx|Sp|Oc|No|Dc)?$)/, '')
}

/** "Net servet" — oyun genelinde TEK tanım: motorun `empireNetWorth()`'ı (nakit + yatırımlar + firmalar − borç). */
/** Servet hedefi: sıradaki 10'un kuvveti (en az ₺1K). Sabit liste yok: ₺1T'nin ötesindeki oyuncu da gerçek bir hedef görür. */
export function nextWealthMilestone(wealth: number): number {
  if (!Number.isFinite(wealth) || wealth < 0) return 1_000
  return 10 ** Math.max(3, Math.floor(Math.log10(Math.max(1, wealth))) + 1)
}

export function netWorthOf(state: GameState): number {
  return Math.round(state.empireNetWorth())
}

/** "Günlük net gelir" — motorun her gün hesaba GERÇEKTEN yatırdığı toplam (işletmeler + maaş − yönetici maaşları). */
export function dailyNetIncomeOf(state: GameState): number {
  return Math.round(state.dailySettlementBreakdown().total)
}

/**
 * "N firma · M birim" — oyun genelinde TEK tanım: sahip olunan TÜM firma türleri (normal + imparatorluk yatırımları)
 * ve toplam birim. Ana Sayfa, Firmalar özeti ve Profil bunu kullanır.
 */
export function ownedFirmCounts(state: GameState): { firms: number; units: number } {
  const o = state.ownedFirmStats()
  return { firms: o.firms, units: o.units }
}

/** Gösterilen oran/yüzde/stres/sağlık değerleri için TEK yuvarlayıcı (kayan nokta artığı asla görünmez). */
export function fmtPct(n: number): string {
  return `${Math.round(Number.isFinite(n) ? n : 0)}%`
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

/**
 * TEK imzalı para biçimleyici (düz metin): "+₺850", "−₺22", "₺0". Eksi işareti U+2212; çift işaret üretilemez
 * (girdi işaretli sayıdır, işaret burada eklenir). Tüm "fark/net" satırları bunu kullanır.
 */
export function signedMoney(amount: number): string {
  const r = Math.round(amount)
  if (r === 0) return fmtMoneyTrim(0)
  return `${r > 0 ? '+' : '−'}${fmtMoneyTrim(Math.abs(r))}`
}

/** Yıldız satırı HTML'i. */
export function starsHtml(count: number, max = 5): string {
  return Array.from({ length: max }, (_, i) =>
    `<span class="${i < count ? 'on' : 'off'}">★</span>`
  ).join('')
}

/**
 * Kısa süreli bildirim — v4 (HC-01). Kurallar:
 * - En son eylemin sonucu HEMEN görünür (kuyruk ve bekleme yok; eski mesajlar bir sonraki olarak gösterilmez).
 * - Bir patlama (BURST_WINDOW_MS içinde art arda gelen 'ok' sonuçlar) tek satırda birleşir: kazançlar toplanır
 *   ("+₺520 · 4 hamle"), diğer sonuçlar "… · N işlem daha" ile sayılır. Hiçbir sonuç sayılmadan düşmez.
 * - Hata ('err') hemen gösterilir ve o an görünen mesajın yerine geçer; her sonuç en az bir kez gösterilmiş olur.
 * - Bitince gizlenir (bayat mesaj kalmaz). Yerleşim, alt çubuğu ve birincil düğmeleri örtmez (placeToast).
 */
const BURST_WINDOW_MS = 1500
const BURST_MAX_RESULTS = 20
let refToastEl: HTMLElement | null = null
let refToastTimer: number | null = null
let refToastPlaceTimer: number | null = null

interface ToastBurst {
  kind: 'ok' | 'err'
  /** Kazanç olmayan sonuçlar (sırayla). */
  others: string[]
  /** `others` içinde ÖNEMLİ olanlar (ör. "Firmalar açıldı"): başlıktan sonra HER ZAMAN görünür, "+N daha"ya düşmez. */
  pri: string[]
  /** Kazanç sonuçları: toplam ve adet. */
  gains: number
  sum: number
  gainLabel: string | null
  count: number
  lastAt: number
  unit: string
  /** Bu patlamanın açtığı başarılar (adet, toplam ödül, ilk başarı). Dokunulunca başarılar sayfası açılır. */
  ach: AchievementBits | null
}
let refToastBurst: ToastBurst | null = null

interface AchievementBits { count: number; amount: number; first: AchievementDef }
/** Motorun açtığı, henüz bir toast'a yazılmamış başarılar. */
let pendingAchievements: { def: AchievementDef; payout: number }[] = []
let achievementFlushTimer: number | null = null

/** Okuma süresi: metin uzunluğuna göre 2.4–5 sn; hata biraz daha uzun kalır. */
function toastDuration(text: string, kind: 'ok' | 'err'): number {
  const base = 1900 + text.length * 42
  return Math.min(5000, Math.max(2400, kind === 'err' ? base + 600 : base))
}

function toastEl(): HTMLElement {
  if (!refToastEl) {
    refToastEl = document.createElement('div')
    refToastEl.className = 'ref-toast'
    refToastEl.setAttribute('role', 'status')
    refToastEl.setAttribute('aria-live', 'polite')
    // Toast ARTIK dokunmayı engellemez (pointer-events: none). Yalnız kendi küçük dokunma hedefleri çalışır:
    // "+N daha" → bildirimler; başarı satırı → başarılar sayfası.
    refToastEl.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-toast-act]')
      if (!t) return
      if (t.dataset.toastAct === 'more') openNotifsFromToast()
      else if (t.dataset.toastAct === 'ach') openAchievementsFromToast()
    })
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
  // Her etkileşimli öğe korunur (sayfa düğmesi, dock, alt çubuk, sheet): bant hiçbir düğmenin üstüne oturmaz.
  return !!top?.closest(TOAST_INTERACTIVE)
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
  // Üst konum yalnız başlığın (zaman çubuğu + header) ALTINA iner: bant hiçbir zaman başlığın üstüne çıkmaz.
  const chromeBottom = Math.max(0, ...[...document.querySelectorAll('.ref-timebar, .ref-header')].map((c) => c.getBoundingClientRect().bottom))
  const top = Math.max(chromeBottom + 8, 8)
  el.classList.add('is-top')
  el.style.setProperty('--toast-top', `${Math.round(top)}px`)
}

/**
 * Patlamanın satırları (önem sırasıyla): kazanç toplamı / ana sonuç, sonra diğer sonuçlar, en sonda başarı.
 * Toast yalnız İLK İKİ satırı gösterir (başlık + ayrıntı); kalanı "+N daha" olur ve bildirimleri açar.
 */
function burstLines(b: ToastBurst): { text: string; ach?: boolean }[] {
  const lines: { text: string; ach?: boolean }[] = []
  if (b.gains > 0) {
    lines.push({ text: b.gains === 1 && b.gainLabel
      ? b.gainLabel
      : fmt('v4_rw_gain_burst_fmt', { amount: fmtMoney(b.sum), n: String(b.gains), unit: b.unit }) })
  }
  const distinct: string[] = []
  for (const m of b.others) if (!distinct.includes(m)) distinct.push(m)
  // Tutarı olan sonuç önce (ana sonuç), sonra diğerleri; başlık her zaman tek bir somut sonuç.
  const rank = (m: string): number => (b.pri.includes(m) ? 2 : 0) + (m.includes('₺') ? 1 : 0)
  distinct.sort((a, c) => rank(c) - rank(a))
  for (const m of distinct) lines.push({ text: m })
  if (b.ach) lines.push({ text: achievementText(b.ach), ach: true })
  return lines
}

/** Başarı satırı: tek başarıda "🏆 💼 Girişimci · +₺200"; birden çokta "🏆 3 başarı · +₺5.250" (toplam tam tutar). */
function achievementText(a: AchievementBits): string {
  const label = a.count === 1
    ? `${a.first.emoji} ${achievementName(a.first)}`
    : fmt('v4_ach_many_fmt', { n: String(a.count) })
  return `🏆 ${label}${a.amount > 0 ? ` · +${fmtMoneyExact(a.amount)}` : ''}`
}

/** Başarı ödülü bandından başarılar sayfasını açar (toast'a dokunma). */
function openAchievementsFromToast(): void {
  hideToast()
  document.querySelector('.ref-shell')?.dispatchEvent(new CustomEvent('ref-open', { detail: { page: 'achievements' }, bubbles: true }))
}

/** "+N daha" → bildirimler sayfası. */
function openNotifsFromToast(): void {
  hideToast()
  document.querySelector('.ref-shell')?.dispatchEvent(new CustomEvent('ref-open', { detail: { page: 'notifs' }, bubbles: true }))
}

function toastPart(cls: string, text: string, tag: 'span' | 'button' = 'span', act?: string): HTMLElement {
  const n = document.createElement(tag)
  n.className = cls
  n.textContent = text
  if (tag === 'button') (n as HTMLButtonElement).type = 'button'
  if (act) n.dataset.toastAct = act
  return n
}

function showBurst(b: ToastBurst): void {
  const el = toastEl()
  const lines = burstLines(b)
  const head = lines[0]
  const sub = lines[1]
  const extra = Math.max(0, lines.length - 2)
  const text = lines.slice(0, 2).map((l) => l.text).join(' ')
  el.textContent = ''
  const col = document.createElement('span')
  col.className = 'ref-toast__col'
  if (head) col.appendChild(toastPart('ref-toast__head', head.text, head.ach ? 'button' : 'span', head.ach ? 'ach' : undefined))
  if (sub) col.appendChild(toastPart('ref-toast__sub', sub.text, sub.ach ? 'button' : 'span', sub.ach ? 'ach' : undefined))
  el.appendChild(col)
  if (extra > 0) el.appendChild(toastPart('ref-toast__more', fmt('v4_toast_more_fmt', { n: String(extra) }), 'button', 'more'))
  el.classList.toggle('has-sub', !!sub)
  delete el.dataset.ach
  el.setAttribute('role', b.kind === 'err' ? 'alert' : 'status')
  el.classList.remove('ok', 'err', 'show')
  void el.offsetWidth   // reflow → geçiş yeniden tetiklensin
  el.classList.add(b.kind)
  placeToast(el)
  el.classList.add('show')
  if (refToastPlaceTimer !== null) window.clearInterval(refToastPlaceTimer)
  refToastPlaceTimer = window.setInterval(() => placeToast(el), 250)
  if (refToastTimer !== null) window.clearTimeout(refToastTimer)
  // Başarı veya "+N daha" içeren bant en az 4,2 sn: hızlı art arda eylemlerde satır okunmadan gitmez.
  const dur = toastDuration(text, b.kind)
  refToastTimer = window.setTimeout(hideToast, b.ach || extra > 0 ? Math.max(dur, 4200) : dur)
}

function hideToast(): void {
  refToastTimer = null
  if (refToastPlaceTimer !== null) { window.clearInterval(refToastPlaceTimer); refToastPlaceTimer = null }
  refToastEl?.classList.remove('show')
  refToastBurst = null
}

/** Sonucu kaydeder ve HEMEN gösterir; açık bir ok patlaması varsa aynı satırda birleşir. */
function recordToast(kind: 'ok' | 'err', message: string, gain: { amount: number; unit?: string } | null, important = false): void {
  // Bekleyen başarılar (motor bunları bu eylemin senkron adımında açtı) bu sonuca eklenir: hiçbir ödül ayrı ve
  // hızlı değişen bir bantta kaybolmaz; tutarlar tek satırda, dokunulunca başarılar sayfası.
  const ach = kind === 'ok' ? takePendingAchievements() : null
  if (!message && !gain && !ach) return
  const now = Date.now()
  let b = refToastBurst
  const joinable = !!b && kind === 'ok' && b.kind === 'ok' && now - b.lastAt <= BURST_WINDOW_MS && b.count < BURST_MAX_RESULTS
  if (!joinable) {
    b = { kind, others: [], pri: [], gains: 0, sum: 0, gainLabel: null, count: 0, lastAt: now, unit: i18n.t('v4_rw_unit_default'), ach: null }
  }
  const burst = b!
  if (message || gain) burst.count++
  burst.lastAt = now
  if (ach) burst.ach = burst.ach ? { count: burst.ach.count + ach.count, amount: burst.ach.amount + ach.amount, first: burst.ach.first } : ach
  if (!message && !gain) {
    // yalnız başarı: satır yalnızca başarı bölümünden oluşur
  } else if (gain && gain.amount > 0 && Number.isFinite(gain.amount)) {
    burst.gains++
    burst.sum += gain.amount
    burst.gainLabel = message
    if (gain.unit) burst.unit = gain.unit
  } else {
    burst.others.push(message)
    if (important && !burst.pri.includes(message)) burst.pri.push(message)
    if (burst.others.length > BURST_MAX_RESULTS) burst.others.splice(0, burst.others.length - BURST_MAX_RESULTS)
  }
  refToastBurst = burst
  showBurst(burst)
}

/**
 * Kısa süreli bildirim (eylem sonucu). Hemen gösterilir; art arda gelirse tek satırda birleşir.
 */
export function refToast(message: string, kind: 'ok' | 'err' = 'ok', important = false): void {
  if (!message) return
  recordToast(kind, message, null, important)
}

/**
 * Kazançlı eylem sonucu: `amount` (para) toplanır; bir patlamada "+₺520 · 4 hamle" gibi tek satır olur.
 * `message` tek sonuç gösterilirken kullanılan metindir. `unit` toplamın yanındaki birimdir (varsayılan "hamle").
 */
export function refToastGain(amount: number, message: string, unit?: string): void {
  if (!message) return
  recordToast('ok', message, { amount, unit })
}

/**
 * Talep sırasında açılan başarılar: oyun olay köprüsü bunları ayrıca "🏆 ad" diye göstermesin (tutar zaten
 * talep sonucu satırında). Kısa ömürlü (talep senkron biter; köprü bir sonraki zamanlayıcıda okur).
 */
/**
 * Oyun olay köprüsü bir başarı açtığında çağırır. Başarı, aynı senkron adımda çalışan eylem sonucuna eklenir;
 * eylem sonucu yoksa kısa bir zamanlayıcıyla kendi bildirimiyle gösterilir (tik ile açılanlar dahil).
 */
export function notePendingAchievement(def: AchievementDef, payout: number): void {
  if (pendingAchievements.some((a) => a.def.id === def.id)) return
  pendingAchievements.push({ def, payout })
  if (achievementFlushTimer === null) achievementFlushTimer = window.setTimeout(flushPendingAchievements, 0)
}
/**
 * Talep (ödül akışı) sırasında açılan başarılar: talebin kendi satırı tutarlarını zaten gösterir; bu başarılar
 * bekleyen listeden düşer (çift gösterim olmaz).
 */
export function announceAchievement(id: string): void {
  pendingAchievements = pendingAchievements.filter((a) => a.def.id !== id)
}
function takePendingAchievements(): AchievementBits | null {
  if (pendingAchievements.length === 0) return null
  const list = pendingAchievements
  pendingAchievements = []
  return { count: list.length, amount: list.reduce((n, a) => n + Math.max(0, a.payout), 0), first: list[0]!.def }
}
function flushPendingAchievements(): void {
  achievementFlushTimer = null
  recordToast('ok', '', null)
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
    <text x="${size / 2}" y="${size / 2 - 2}" text-anchor="middle" font-size="26" font-weight="900" style="fill:var(--r-text)">${centerTop}</text>
    <text x="${size / 2}" y="${size / 2 + 16}" text-anchor="middle" font-size="12" font-weight="700" style="fill:var(--r-text2)">${centerSub}</text>
  </svg>`
}
