import type { GameState } from '../../../game/GameState'
import { gameDay } from '../../../game/GameClock'
import { i18n } from '../../../i18n'
import { refToast } from '../refShared'

interface ExtrasCtx {
  state: GameState
  root: HTMLElement
  navigate: (tab: 'home' | 'career' | 'firms' | 'market' | 'empire' | 'life') => void
}

/**
 * Firma alımı açıldığında BİR kez duyurur (daha önce kilit sessizce kalkıyordu) ve net servet geçmişini
 * gün başına bir örnekle kaydeder (Net servet sayfasındaki grafik gerçek veriden çizilir).
 */
export function install(ctx: ExtrasCtx): void {
  const { state } = ctx
  let wasLocked = !state.firmsPurchaseUnlocked()
  let lastDay = -1

  state.subscribe((ev) => {
    if (ev.type !== 'game_time' && ev.type !== 'money_changed' && ev.type !== 'purchase') return

    // 1) Kilit açıldı mı?
    const unlocked = state.firmsPurchaseUnlocked()
    if (wasLocked && unlocked) {
      wasLocked = false
      // showNotice zaten bir toast üretir: tek bildirim (kural cümlesi koç satırında ve kilit bandında).
      refToast(`🏢 ${i18n.t('hfix_firms_unlocked_toast')}`, 'ok')
    } else if (!unlocked) {
      wasLocked = true
    }

    // 2) Günde bir net servet örneği (motor örnek almıyorsa; kayıtla birlikte saklanır).
    if (ev.type === 'game_time') {
      const day = gameDay(state.gameTimeMs)
      if (lastDay < 0) lastDay = day
      else if (day !== lastDay) {
        lastDay = day
        try { state.pushNetWorthSample() } catch { /* geçmiş yoksa grafik gizli kalır */ }
      }
    }
  })
}
