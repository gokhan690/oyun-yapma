import type { GameState } from '../../../game/GameState'
import { gameDay } from '../../../game/GameClock'
import { i18n, fmt } from '../../../i18n'
import { refToast, fmtMoney } from '../refShared'

interface ExtrasCtx {
  state: GameState
  root: HTMLElement
  navigate: (tab: 'home' | 'career' | 'firms' | 'market' | 'empire' | 'life') => void
}

/**
 * Oyun olaylarını oyuncuya duyurur (motor olay yayınlar, UI söyler):
 *  - firms_unlocked: firma alımı açıldı (neden metniyle),
 *  - rank_up: terfi (başlıkla AYNI unvan: state.playerRank().label),
 *  - life_event_expired / monthly_bill_skipped: sessizce olup biten şeyler.
 * Ayrıca günde bir net servet örneği kaydeder (Net servet sayfasındaki grafik gerçek veriden çizilir).
 */
export function install(ctx: ExtrasCtx): void {
  const { state } = ctx
  let lastDay = -1

  state.subscribe((ev) => {
    switch (ev.type) {
      case 'firms_unlocked':
        refToast(`🏢 ${ev.text || i18n.t('hfix_firms_unlocked_toast')}`, 'ok', true)
        return
      case 'rank_up':
        refToast(fmt('ref_career_rankup_fmt', { rank: ev.label }), 'ok')
        return
      case 'life_event_expired':
        refToast(fmt('hfix_notice_life_expired', { title: ev.title, choice: ev.choiceLabel }), 'ok')
        return
      case 'monthly_bill_skipped':
        refToast(fmt('hfix_notice_bill_skipped', { due: fmtMoney(ev.due) }), 'err')
        return
      case 'game_time': {
        const day = gameDay(state.gameTimeMs)
        if (lastDay < 0) lastDay = day
        else if (day !== lastDay) {
          lastDay = day
          try { state.pushNetWorthSample() } catch { /* geçmiş yoksa grafik gizli kalır */ }
        }
        return
      }
      default:
    }
  })
}
