// LIFECYCLE eklentisi: oyunun oyuncuyla konuşması gereken anları (afet, çocuk krizi, zafer, düşman,
// kardeş/evcil hayvan ölümü …) tek satırlık bildirim (toast bandı) olarak gösterir. Sabit bir kart içerik
// üstüne binmez (v4). Karar gerektiren her şey attention şeridinin DECIDE satırında ve RefNotificationBridge'de
// (modal) kalır; paraya bağlı ödüller RefRewardQueue'dadır.
import '../pages/lifecycle.css'
import type { GameState, GameEvent } from '../../../game/GameState'
import { i18n, fmt } from '../../../i18n'
import type { Translations } from '../../../i18n/keys'
import { fmtMoney, refToast } from '../refShared'

interface ExtrasCtx {
  state: GameState
  root: HTMLElement
  sound: unknown
  persist: () => void
  navigate: (tab: 'home' | 'career' | 'firms' | 'market' | 'empire' | 'life') => void
}

export interface NoticeAction {
  label: string | (() => string)
  nav?: { tab: 'home' | 'career' | 'firms' | 'market' | 'empire' | 'life'; sub?: string }
  open?: 'achievements' | 'profile' | 'notifs' | 'settings'
  /** Satır içi eylem (motor çağrısı): true → yapıldı, kart kapanır. false → kart açık kalır, neden gösterilir. */
  run?: () => boolean
  /** Eylem şu an yapılamıyorsa nedeni (kart açıkken her saniye yeniden okunur); null = yapılabilir. */
  blocked?: () => string | null
  /** true döndürürse kart kendiliğinden kapanır (konu başka yerden çözüldü). */
  stale?: () => boolean
}

export interface NoticeOpts {
  /** Aynı anahtar kuyrukta/ekranda varsa yeni kart açılmaz, içerik güncellenir. */
  key: string
  emoji: string
  title: string
  body?: string
  tone?: 'info' | 'warn' | 'good'
  action?: NoticeAction
  /** İkincil eylem (ör. aile sayfasına git). */
  action2?: NoticeAction
  /** true → kullanıcı kapatana kadar kalır (kilometre taşı). */
  sticky?: boolean
  /** Otomatik kapanma süresi (ms); verilmezse tona göre. */
  autoMs?: number
  /** true → bekleyen sıradaki diğer kartların ÖNÜNE geçer (korumanın kalkması gibi kaçırılmaması gereken haber). */
  urgent?: boolean
}

const T = (key: string): string => i18n.t(key as keyof Translations)
const F = (key: string, params: Record<string, string | number>): string => fmt(key as keyof Translations, params)

/**
 * v4 (lifecycle): haber artık sabit bir kart DEĞİL; tek satırlık bildirim (toast bandı). Sabit kart içerik üstüne
 * binip Bugün kartını ve listeleri örtüyordu. Uyarı tonu 'err' (kırmızı) olarak gösterilir; eylem düğmesi yoktur:
 * karar gerektiren her şey attention şeridinin DECIDE satırında ve kendi sayfasındadır.
 */
export function showNotice(opts: NoticeOpts): void {
  const head = `${opts.emoji} ${opts.title}`
  refToast(opts.body ? `${head} · ${opts.body}` : head, opts.tone === 'warn' ? 'err' : 'ok')
}

function money(n: number): string {
  return fmtMoney(n)
}

function handle(state: GameState, ev: GameEvent): void {
  switch (ev.type) {
    case 'disaster_hit': {
      showNotice({
        key: `disaster:${ev.title}:${ev.city}`,
        emoji: ev.emoji,
        title: F('ref_notice_disaster', { title: ev.title, city: ev.city }),
        // Sigortalıysa kesilen tutar 0'dır: "₺0 karşılandı" yazılmaz. Motor karşılanan tutarı (covered) bildirirse o gösterilir.
        body: ev.insured
          ? ((ev as { covered?: number }).covered ? F('ref_notice_disaster_insured', { damage: money((ev as { covered?: number }).covered ?? 0) }) : F('hp_disaster_insured_none', {}))
          : ev.damage > 0 ? F('ref_notice_disaster_loss', { damage: money(ev.damage) }) : F('hp_disaster_nocash', {}),
        tone: ev.insured ? 'info' : 'warn',
      })
      return
    }
    case 'child_crisis': {
      const bodyKey = ev.crisisType === 'illegal'
        ? 'ref_notice_child_illegal'
        : ev.crisisType === 'scandal' ? 'ref_notice_child_scandal' : 'ref_notice_child_gambler'
      // Müdahale bedeli ve yapılabilirlik motordan (childCrisisInfo); eylem motorun resolveChildCrisis'ini çağırır.
      const child = state.dynasty.children.find((c) => c.name === ev.childName)
      const info = (): { active: boolean; resolveCost: number; affordable: boolean } =>
        child ? state.childCrisisInfo(child.id) : { active: false, resolveCost: 0, affordable: false }
      showNotice({
        key: `child:${ev.childName}`,
        emoji: '⚠️',
        title: F('ref_notice_child_title', { child: ev.childName }),
        body: T(bodyKey),
        tone: 'warn',
        autoMs: 20000,
        action: child ? {
          label: () => F('ref_notice_child_resolve', { cost: money(info().resolveCost) }),
          run: () => {
            if (!state.resolveChildCrisis(child.id)) return false
            showNotice({ key: `child-done:${ev.childName}`, emoji: '✅', title: F('ref_notice_child_resolved', { child: ev.childName }), tone: 'good' })
            return true
          },
          blocked: () => {
            const i = info()
            return i.affordable ? null : F('ref_notice_child_need', { missing: money(Math.max(0, i.resolveCost - state.money)) })
          },
          stale: () => !info().active,
        } : undefined,
        action2: { label: T('ref_notice_open_family'), nav: { tab: 'life', sub: 'family' } },
      })
      state.addGazette(F('ref_feed_child_crisis', { child: ev.childName }), 'player')
      return
    }
    case 'insurance_lapsed': {
      // ENG-10: ödenemeyen poliçe düştü — oyuncu korumasının kalktığını görmeden kalmasın.
      const names = ev.kinds.map((k) => T(`ref_market_insurance_${k}`)).join(', ')
      showNotice({
        key: 'insurance-lapsed',
        emoji: '🛡️',
        title: T('ref_notice_insurance_lapsed_title'),
        body: F('ref_notice_insurance_lapsed_body', { kinds: names, cost: money(ev.cost) }),
        tone: 'warn',
        sticky: true,
        urgent: true,
        action: { label: T('ref_notice_open_insurance'), nav: { tab: 'market', sub: 'insurance' } },
      })
      return
    }
    case 'lucky_chest_ready':
      // ENG2-08: şans sandığının canlı tetikleyicisi — sessizce birikmesin.
      showNotice({
        key: 'lucky-chest',
        emoji: '🎁',
        title: T('ref_notice_chest_title'),
        body: T('ref_notice_chest_body'),
        tone: 'good',
        action: { label: T('ref_notice_open_achievements'), open: 'achievements' },
      })
      return
    case 'underground_market_lapsed': {
      // ENG2-07: günlük bedeli ödenemeyen yeraltı eylemi kapandı — oyuncu gelir çarpanının gittiğini bilmeli.
      const names = ev.actions.map((a) => T(`ref_empire_um_${a}`)).join(', ')
      showNotice({
        key: 'um-lapsed',
        emoji: '🕶️',
        title: T('ref_notice_um_lapsed_title'),
        body: F('ref_notice_um_lapsed_body', { names }),
        tone: 'warn',
        action: { label: T('ref_notice_open_empire'), nav: { tab: 'empire', sub: 'world' } },
      })
      return
    }
    case 'victory_unlocked':
      showNotice({
        key: `victory:${ev.victoryId}`,
        emoji: ev.emoji,
        title: F('ref_notice_victory', { name: ev.name }),
        tone: 'good',
      })
      return
    case 'victory_mechanic_unlocked':
      showNotice({
        key: `victory:${ev.victoryId}`,
        emoji: ev.emoji,
        title: F('ref_notice_victory', { name: ev.title }),
        body: F('ref_notice_victory_body', { title: ev.title, description: ev.description }),
        tone: 'good',
      })
      return
    case 'victory_achieved':
      showNotice({
        key: `won:${ev.victoryId}`,
        emoji: '🏆',
        title: T('ref_notice_won_title'),
        body: F('ref_notice_won_body', {
          player: ev.playerName,
          earned: money(ev.totalEarned),
          ipo: ev.ipoCount,
          gen: ev.generation,
        }),
        tone: 'good',
        sticky: true,
        action: { label: T('ref_notice_open_achievements'), open: 'achievements' },
      })
      return
    case 'enemy_appeared':
      showNotice({
        key: `enemy:${ev.enemyName}`,
        emoji: '🗡️',
        title: F('ref_notice_enemy', { name: ev.enemyName }),
        body: F('ref_notice_enemy_body', { title: ev.title }),
        tone: 'warn',
        action: { label: T('ref_notice_open_rivals'), nav: { tab: 'empire', sub: 'rivals' } },
      })
      state.addGazette(F('ref_notice_enemy', { name: ev.enemyName }), 'rival')
      return
    case 'sibling_died':
      showNotice({
        key: `sibling:${ev.siblingName}`,
        emoji: '🕯️',
        title: F('ref_notice_sibling', { name: ev.siblingName }),
        body: ev.inheritance > 0
          ? F('ref_notice_sibling_body_inh', { amount: money(ev.inheritance) })
          : T('ref_notice_sibling_body_none'),
        tone: ev.inheritance > 0 ? 'good' : 'info',
      })
      state.addGazette(F('ref_notice_sibling', { name: ev.siblingName }), 'player')
      return
    case 'pet_died':
      // Küçük haber: yalnızca haber akışına yazılır, kart/modal yok.
      state.addGazette(F('ref_feed_pet_died', { emoji: ev.petEmoji, name: ev.petName }), 'player')
      return
    case 'surprise_investor':
      showNotice({
        key: 'investor',
        emoji: '🎁',
        title: T('ref_notice_investor'),
        body: T('ref_notice_investor_body'),
        tone: 'good',
      })
      return
    case 'mentor_quest_completed':
      showNotice({
        key: `mentor:${ev.questLabel}`,
        emoji: '🎓',
        title: F('ref_notice_mentor', { quest: ev.questLabel }),
        body: F('ref_notice_mentor_body', { reward: ev.rewardLabel }),
        tone: 'good',
      })
      return
    default:
      return
  }
}

export function install(ctx: ExtrasCtx): void {
  const { state } = ctx
  state.subscribe((ev) => {
    try { handle(state, ev) } catch (err) { console.error('lifecycle notice failed:', err) }
  })
}
