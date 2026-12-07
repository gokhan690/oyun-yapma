import { i18n, fmt } from '../../i18n'
import type { AttentionTab } from '../../game/GameState'
import { artImg } from './refArt'
import { countedTotal, type AttRow, type AttSummary, type AttClass } from './refAttention'

type I18nKey = Parameters<typeof fmt>[0]

/** Şeridin kapsamı: ana sayfa (tüm sekmelerin ilk üçü) veya tek sekme. null = şerit gizli (yardımcı ekranlar). */
export type AttStripMode = { kind: 'home' } | { kind: 'tab'; tab: AttentionTab }

const MAX_VISIBLE = 3

const ICON: Readonly<Record<string, string>> = {
  reward_offline: '💰',
  reward_comeback: '🎁',
  reward_bankruptcy: '🧾',
  reward_boost: '🔋',
  reward_mission: '🎯',
  reward_daily: '🎁',
  reward_daily_goal: '🎯',
  reward_weekly: '📅',
  reward_campaign: '🗺️',
  reward_season: '🏅',
  reward_department: '🏛️',
  reward_chest: '🎟️',
  reward_daily_task: '✅',
  reward_daily_bonus: '🎁',
  rival_offer: '🤝',
  rival_event: '⚔️',
  enemy: '🗡️',
  marriage_crisis: '💍',
  child_crisis: '👶',
  age_milestone: '🎂',
  annual_summary: '📜',
  life_event: '🎭',
  career_job: '💼',
  career_action: '⚡',
  ipo_ready: '🚀',
  city_unlock: '🌍',
  city_branch: '🏪',
  firm_buy: '🏢',
  firm_levelup: '⬆️',
  department_upgrade: '🏛️',
}

/** Paket ikonu olan satır türleri: [grup, kimlik]. Diğerleri emoji kalır. */
export const ATT_ART: Readonly<Record<string, readonly [string, string]>> = {
  reward_offline: ['oduller', 'offline'],
  reward_comeback: ['oduller', 'comeback'],
  reward_daily: ['oduller', 'daily'],
  reward_bankruptcy: ['oduller', 'bankruptcy'],
  reward_boost: ['guclendirmeler', 'income_2x'],
  reward_chest: ['sandiklar', 'common'],
}

const TOP_CLASS: Readonly<Record<AttClass, string>> = {
  decide: 'decide',
  claim: 'claim',
  today: 'today',
  milestone: 'milestone',
  suggest: 'suggest',
}

/**
 * Sayfa şeridi: sekmenin dikkat öğelerini (en çok 3 + "+N") listeler. Her satır bir "Git" düğmesi
 * taşır: hedef alt sekmeye gider, `data-att` öğesine kaydırıp kısa süre vurgular (RefApp yapar).
 * Boşsa gizlenir. Sayım, nav rozetiyle aynı kaynaktan gelir (toplam = sayılan öğeler, SUGGEST hariç).
 */
export class RefAttentionStrip {
  readonly el: HTMLElement
  private readonly titleEl: HTMLElement
  private readonly totalEl: HTMLElement
  private readonly listEl: HTMLElement
  private readonly moreBtn: HTMLButtonElement
  private readonly onGo: (row: AttRow) => void

  private mode: AttStripMode | null = null
  private expanded = false
  private rows: AttRow[] = []
  private sig = ''

  constructor(onGo: (row: AttRow) => void) {
    this.onGo = onGo
    this.el = document.createElement('section')
    this.el.className = 'v4-att'
    this.el.hidden = true
    this.el.innerHTML = `
      <div class="v4-att__head">
        <span class="v4-att__title"></span>
        <span class="v4-att__total" hidden></span>
      </div>
      <div class="v4-att__list" role="list"></div>
      <button class="v4-att__more" type="button" hidden></button>
    `
    this.titleEl = this.el.querySelector<HTMLElement>('.v4-att__title')!
    this.totalEl = this.el.querySelector<HTMLElement>('.v4-att__total')!
    this.listEl = this.el.querySelector<HTMLElement>('.v4-att__list')!
    this.moreBtn = this.el.querySelector<HTMLButtonElement>('.v4-att__more')!
    this.titleEl.textContent = i18n.t('v4_att_strip_heading')

    this.el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement
      if (target === this.moreBtn || this.moreBtn.contains(target)) {
        this.expanded = !this.expanded
        this.sig = ''
        this.renderMoreLabel()
        this.render()
        return
      }
      const go = target.closest<HTMLElement>('[data-go]')
      if (!go) return
      const row = this.rows[Number(go.dataset.go)]
      if (row) this.onGo(row)
    })
    // Klavye: satır odaklıyken Enter / Boşluk aynı işi yapar.
    this.el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      const go = (e.target as HTMLElement).closest<HTMLElement>('[data-go]')
      if (!go) return
      e.preventDefault()
      const row = this.rows[Number(go.dataset.go)]
      if (row) this.onGo(row)
    })
  }

  /** Şeridin kapsamını değiştirir (sekme/ana sayfa/gizli). Kapsam değişince açık/kapalı durumu sıfırlanır. */
  setMode(mode: AttStripMode | null): void {
    const same = (a: AttStripMode | null, b: AttStripMode | null): boolean =>
      a === b || (a !== null && b !== null && a.kind === b.kind && (a.kind === 'home' || (b.kind === 'tab' && a.tab === b.tab)))
    if (same(this.mode, mode)) return
    this.mode = mode
    this.expanded = false
    this.sig = ''
  }

  /** Güncel özetle şeridi yeniden çizer; değişmeyen içerikte DOM'a dokunmaz. */
  update(sum: AttSummary): void {
    if (!this.mode) {
      this.el.hidden = true
      this.rows = []
      this.listEl.innerHTML = ''
      this.sig = ''
      return
    }
    const mode = this.mode
    const rows = mode.kind === 'home' ? sum.countedRows : sum.tabs[mode.tab].rows
    const total = mode.kind === 'home' ? countedTotal(sum.countedRows) : sum.tabs[mode.tab].total
    const sig = `${mode.kind}:${mode.kind === 'tab' ? mode.tab : ''}|${total}|${this.expanded ? 'x' : 'c'}|` +
      rows.map((r) => `${r.id}:${r.count}:${r.cls}`).join(',')
    if (sig === this.sig) return
    const wasHidden = this.el.hidden
    this.sig = sig
    this.rows = rows.slice()

    if (rows.length === 0) {
      // Gizlenen şeridin eski satırları DOM'da kalmasın (Git/ölçüm yanlış satıra gitmesin).
      this.listEl.innerHTML = ''
      this.moreBtn.hidden = true
      this.el.hidden = true
      return
    }
    this.el.hidden = false
    this.el.dataset.top = TOP_CLASS[rows[0]!.cls]
    this.totalEl.hidden = total <= 0
    this.totalEl.textContent = String(total)
    this.render()
    if (wasHidden) {
      // Gizliyken görünmeye başladığında bir kerelik yumuşak giriş (v4-rise, reduced motion'da kapalı).
      this.el.classList.remove('v4-rise')
      void this.el.offsetWidth
      this.el.classList.add('v4-rise')
    }
  }

  private render(): void {
    const rows = this.rows
    const shown = this.expanded ? rows : rows.slice(0, MAX_VISIBLE)
    this.listEl.innerHTML = ''
    shown.forEach((row, index) => {
      const item = document.createElement('div')
      // Tüm satır tek dokunma hedefi (metin, ikon, sağ kenar): yalnız "Git" düğmesi değil.
      item.className = `v4-att__row v4-att__row--${row.cls}`
      item.dataset.kind = row.kind
      item.dataset.go = String(index) // `shown` her zaman rows'un başıdır
      item.setAttribute('role', 'button')
      item.tabIndex = 0

      const ico = document.createElement('span')
      ico.className = 'v4-att__ico'
      ico.setAttribute('aria-hidden', 'true')
      const emoji = ICON[row.kind] ?? '•'
      const art = ATT_ART[row.kind]
      if (art) ico.innerHTML = artImg({ group: art[0], id: art[1], kind: 'icon', size: 28, fallback: emoji })
      else ico.textContent = emoji

      const txt = document.createElement('span')
      txt.className = 'v4-att__txt'
      const title = document.createElement('span')
      title.className = 'v4-att__label'
      title.textContent = i18n.t(`v4_att_${row.kind}` as I18nKey)
      txt.appendChild(title)
      if (row.cls === 'suggest') {
        const tag = document.createElement('span')
        tag.className = 'v4-att__tag'
        tag.textContent = i18n.t('v4_att_suggest')
        txt.appendChild(tag)
      } else if (row.count > 1) {
        const n = document.createElement('span')
        n.className = 'v4-att__n'
        n.textContent = fmt('v4_att_n', { n: row.count })
        txt.appendChild(n)
      }
      if (row.detail) {
        // Ad ikinci satırda (tam genişlik): firma/departman/şehir.
        const detail = document.createElement('span')
        detail.className = 'v4-att__detail'
        detail.textContent = row.detail
        txt.appendChild(detail)
      }

      // Görsel ipucu; dokunma hedefi satırın tamamıdır (tıklama satıra bağlı).
      const go = document.createElement('span')
      go.className = 'v4-att__go'
      go.setAttribute('aria-hidden', 'true')
      go.textContent = i18n.t('v4_att_git')

      item.append(ico, txt, go)
      this.listEl.appendChild(item)
    })

    const hidden = rows.length - MAX_VISIBLE
    this.moreBtn.hidden = hidden <= 0
    this.renderMoreLabel()
  }

  private renderMoreLabel(): void {
    const hidden = this.rows.length - MAX_VISIBLE
    if (hidden <= 0) return
    this.moreBtn.textContent = this.expanded ? i18n.t('v4_att_less') : fmt('v4_att_more', { n: hidden })
    this.moreBtn.setAttribute('aria-expanded', String(this.expanded))
  }
}
