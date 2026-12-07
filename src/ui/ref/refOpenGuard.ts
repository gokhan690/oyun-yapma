/**
 * V4 UI-FIX: karar ve ödül kartlarının AÇILMA kuralı (tek yer).
 *
 * - Hiçbir kart açık bir sayfa sheet'inin (satın alma / onay / detay) üstüne binmez.
 * - Hiçbir kart bir dokunuştan sonraki OPEN_GUARD_MS içinde açılmaz (oyuncu ne yaptığını görsün).
 *
 * Dokunuş izleyici modül yüklenince bir kez kurulur; her çağıran aynı zaman damgasını okur.
 */
export const OPEN_GUARD_MS = 2000

/** Görünür olduğunda "başka bir sayfa katmanı açık" sayılan seçiciler (karar/ödül kartı bunların üstüne binmez). */
export const SHEET_LAYER_SELECTOR = [
  '.ref-trade-overlay', '.ref-ach-detail-scrim', '.ref-opps__scrim:not([hidden])',
  '.ref-tabconflict', '.ref-reset-modal-overlay', '.onboarding-overlay', '.ref-shell.ref-detail',
  // Ayarlar sayfasında ödül kartı hiç açılmaz (sıfırlama onayı gibi düğmelerin üstüne binmesin).
  '.ref-settings-page',
].join(', ')

let lastTapAt = Number.NEGATIVE_INFINITY
let installed = false

/** Ekrandaki her dokunuşu kaydeder (yakalama fazında: hedef ne olursa olsun). Birden çok kez çağrılması güvenlidir. */
export function installOpenGuard(): void {
  if (installed || typeof document === 'undefined') return
  installed = true
  document.addEventListener('pointerdown', () => { lastTapAt = Date.now() }, true)
}

/** Son dokunuştan bu yana geçen süre (ms); hiç dokunulmadıysa sonsuz. */
export function msSinceLastTap(): number {
  return Date.now() - lastTapAt
}

/** Bir sayfa sheet'i/onay katmanı şu an görünür mü? */
export function sheetLayerOpen(): boolean {
  if (typeof document === 'undefined') return false
  if (document.body.classList.contains('ref-sheet-open')) return true
  for (const el of document.querySelectorAll<HTMLElement>(SHEET_LAYER_SELECTOR)) {
    if (el.getClientRects().length > 0) return true
  }
  return false
}

/** Kart şimdi açılabilir mi? (sheet yok ve son dokunuştan 2 sn geçmiş). */
export function cardMayOpenNow(): boolean {
  return !sheetLayerOpen() && msSinceLastTap() >= OPEN_GUARD_MS
}

installOpenGuard()
