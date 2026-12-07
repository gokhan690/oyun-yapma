import { i18n, fmt } from '../../i18n'
import type { AttentionTab, GameState } from '../../game/GameState'
import { type AttRow, type AttSummary, type AttClass } from './refAttention'
import { describeAtt, type AttView } from './refAttentionActions'
import { artImg } from './refArt'

type I18nKey = Parameters<typeof fmt>[0]

/** Şeridin kapsamı: ana sayfa (tüm sekmelerin ilk üçü) veya tek sekme. null = şerit gizli (yardımcı ekranlar). */
export type AttStripMode = { kind: 'home' } | { kind: 'tab'; tab: AttentionTab }

const MAX_VISIBLE = 3
/** "Hepsi tamam" durumu: bu kadar görünür kalır, ardından katlanır (toplam ≤ 400 ms). */
const DONE_HOLD_MS = 250
const DONE_TOTAL_MS = 390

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
  manager_idle: '👔',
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

function reducedMotion(): boolean {
  return document.documentElement.classList.contains('reduced-motion')
    || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
}

/**
 * TEK satır bileşeni (sayfa şeridi ve Bildirimler > Yapılacaklar aynı kodu kullanır).
 * Bütün satır dokunma hedefidir (≥ 52 px); sağdaki TEK düğme eylemin fiilini taşır ve satırın tamamı aynı işi yapar.
 * Satır ne olacağını söyler (`+₺330`, `Karar ver`, `≈₺164 · 4 hamle`). Dokunuş tıklamayla gelir: `data-go` = indeks.
 */
export function attRowElement(row: AttRow, view: AttView, index: number): HTMLElement {
  const item = document.createElement('div')
  item.className = `v4-att__row v4-att__row--${row.cls}`
  item.dataset.kind = row.kind
  item.dataset.go = String(index)
  item.dataset.act = view.act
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
  } else if (row.count > 1 && row.kind !== 'career_action') {
    // Kariyer satırında sayı zaten etki satırında ("4 hamle").
    const n = document.createElement('span')
    n.className = 'v4-att__n'
    n.textContent = fmt('v4_att_n', { n: row.count })
    txt.appendChild(n)
  }
  if (row.detail || view.effect) {
    // İkinci satır (tam genişlik): firma/departman/şehir adı + satırın yapacağı iş.
    const sub = document.createElement('span')
    sub.className = 'v4-att__sub'
    if (row.detail) {
      const detail = document.createElement('span')
      detail.className = 'v4-att__detail'
      detail.textContent = row.detail
      sub.appendChild(detail)
    }
    if (view.effect) {
      const eff = document.createElement('span')
      eff.className = 'v4-att__eff'
      eff.textContent = view.effect
      sub.appendChild(eff)
    }
    txt.appendChild(sub)
  }

  const go = document.createElement('span')
  go.className = 'v4-att__go'
  go.setAttribute('aria-hidden', 'true')
  go.textContent = view.label

  item.setAttribute('aria-label', [title.textContent, row.detail, view.effect, view.label].filter(Boolean).join(' · '))
  item.append(ico, txt, go)
  return item
}

/**
 * Sayfa şeridi: sekmenin dikkat öğelerini (en çok 3 + "+N") listeler. Her satır işi OLDUĞU YERDE yapar (ödül al,
 * karar ver, günlük hamleleri yap, satın al); yalnız oyuncunun başka sayfada seçim yapması gerekiyorsa gider ve
 * tam denetimi vurgular (RefApp). Boşsa gizlenir; son satır bitince kısa "Hepsi tamam" durumuyla katlanır.
 */
export class RefAttentionStrip {
  readonly el: HTMLElement
  private readonly titleEl: HTMLElement
  private readonly totalEl: HTMLElement
  private readonly listEl: HTMLElement
  private readonly moreBtn: HTMLButtonElement
  private readonly onAct: (row: AttRow) => void
  private readonly getState: () => GameState | undefined

  private mode: AttStripMode | null = null
  private expanded = false
  private rows: AttRow[] = []
  private views = new Map<string, AttView>()
  private sig = ''
  /** Yapı imzası (satır kimlikleri/sınıf/sayı/etki var mı): metin değişimi satırı yeniden kurmaz, yerinde yamalanır. */
  private structSig = ''
  /** Oyuncu az önce bir satıra dokundu (sonuç "Hepsi tamam" durumunu gösterebilir). */
  private acted = false
  private actedTimer: number | null = null
  private doneTimer: number | null = null
  private doneTimer2: number | null = null

  constructor(onAct: (row: AttRow) => void, getState: () => GameState | undefined) {
    this.onAct = onAct
    this.getState = getState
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
        this.structSig = ''
        this.renderMoreLabel()
        this.render()
        return
      }
      this.activate(target)
    })
    // Klavye: satır odaklıyken Enter / Boşluk aynı işi yapar.
    this.el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      if (!(e.target as HTMLElement).closest('[data-go]')) return
      e.preventDefault()
      this.activate(e.target as HTMLElement)
    })
  }

  private activate(target: HTMLElement): void {
    const go = target.closest<HTMLElement>('[data-go]')
    if (!go) return
    const row = this.rows[Number(go.dataset.go)]
    if (!row) return
    this.acted = true
    if (this.actedTimer !== null) window.clearTimeout(this.actedTimer)
    this.actedTimer = window.setTimeout(() => { this.acted = false; this.actedTimer = null }, 900)
    this.onAct(row)
  }

  /** Şeridin kapsamını değiştirir (sekme/ana sayfa/gizli). Kapsam değişince açık/kapalı durumu sıfırlanır. */
  setMode(mode: AttStripMode | null): void {
    const same = (a: AttStripMode | null, b: AttStripMode | null): boolean =>
      a === b || (a !== null && b !== null && a.kind === b.kind && (a.kind === 'home' || (b.kind === 'tab' && a.tab === b.tab)))
    if (same(this.mode, mode)) return
    this.mode = mode
    this.expanded = false
    this.sig = ''
    this.structSig = ''
    this.cancelDone()
  }

  private cancelDone(): void {
    if (this.doneTimer !== null) window.clearTimeout(this.doneTimer)
    if (this.doneTimer2 !== null) window.clearTimeout(this.doneTimer2)
    this.doneTimer = this.doneTimer2 = null
    this.el.classList.remove('v4-att--done', 'v4-att--out')
  }

  /** Güncel özetle şeridi yeniden çizer; değişmeyen içerikte DOM'a dokunmaz. */
  update(sum: AttSummary): void {
    if (!this.mode) {
      this.cancelDone()
      this.el.hidden = true
      this.rows = []
      this.listEl.innerHTML = ''
      this.sig = ''
      return
    }
    const mode = this.mode
    const rows = mode.kind === 'home' ? sum.countedRows : sum.tabs[mode.tab].rows
    // Sayaç = satır sayısı (öneriler hariç): ekranda görünen listeyle birebir.
    const total = rows.filter((r) => r.cls !== 'suggest').length
    const s = this.getState()
    const views = s && rows.length > 0 ? describeAtt(s, rows) : new Map<string, AttView>()
    const structSig = `${mode.kind}:${mode.kind === 'tab' ? mode.tab : ''}|${total}|${this.expanded ? 'x' : 'c'}|` +
      rows.map((r) => { const v = views.get(r.id); return `${r.id}:${r.count}:${r.cls}:${v?.act ?? ''}:${r.detail ?? ''}:${v?.effect ? 1 : 0}` }).join(',')
    const sig = structSig + '#' + rows.map((r) => { const v = views.get(r.id); return `${v?.label ?? ''}:${v?.effect ?? ''}` }).join(',')
    if (rows.length === 0) {
      if (this.doneTimer !== null) return // "Hepsi tamam" katlanıyor: bitirsin
      if (this.acted && !this.el.hidden && this.rows.length > 0 && !reducedMotion()) { this.showDone(); return }
    } else if (this.doneTimer !== null) {
      this.cancelDone() // yeni öğe geldi: katlanma iptal
      this.sig = ''
    }
    if (sig === this.sig) return
    if (structSig === this.structSig && this.sig !== 'done' && !this.el.hidden && this.listEl.childElementCount > 0) {
      // Yalnız metin değişti (ör. fiyat/tutar): DOM'u yenileme; basılı satırın tıklaması kaybolmasın.
      this.sig = sig
      this.rows = rows.slice()
      this.views = views
      this.patchText()
      return
    }
    const wasHidden = this.el.hidden
    this.sig = sig
    this.structSig = structSig
    this.rows = rows.slice()
    this.views = views

    if (rows.length === 0) {
      // Gizlenen şeridin eski satırları DOM'da kalmasın (dokunuş yanlış satıra gitmesin).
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

  private patchText(): void {
    this.listEl.querySelectorAll<HTMLElement>('.v4-att__row[data-go]').forEach((el) => {
      const row = this.rows[Number(el.dataset.go)]
      const v = row ? this.views.get(row.id) : undefined
      if (!row || !v) return
      const eff = el.querySelector<HTMLElement>('.v4-att__eff')
      if (eff && eff.textContent !== v.effect) eff.textContent = v.effect
      const go = el.querySelector<HTMLElement>('.v4-att__go')
      if (go && go.textContent !== v.label) go.textContent = v.label
      el.setAttribute('aria-label', [el.querySelector('.v4-att__label')?.textContent, row.detail, v.effect, v.label].filter(Boolean).join(' · '))
    })
  }

  /** Son satır işlendi: "Hepsi tamam" kısa görünür, sonra katlanır (toplam < 400 ms; hareket azaltılmışsa hiç görünmez). */
  private showDone(): void {
    this.rows = []
    this.structSig = ''
    this.sig = 'done'
    this.totalEl.hidden = true
    this.moreBtn.hidden = true
    this.el.dataset.top = 'done'
    this.listEl.innerHTML = ''
    const item = document.createElement('div')
    item.className = 'v4-att__row v4-att__row--done'
    item.setAttribute('role', 'status')
    item.innerHTML = '<span class="v4-att__ico" aria-hidden="true">✅</span><span class="v4-att__txt"><span class="v4-att__label"></span></span>'
    item.querySelector('.v4-att__label')!.textContent = i18n.t('todo_anchor')
    this.listEl.appendChild(item)
    this.el.classList.add('v4-att--done')
    this.doneTimer = window.setTimeout(() => { this.el.classList.add('v4-att--out') }, DONE_HOLD_MS)
    this.doneTimer2 = window.setTimeout(() => {
      this.doneTimer = this.doneTimer2 = null
      this.el.classList.remove('v4-att--done', 'v4-att--out')
      this.el.hidden = true
      this.listEl.innerHTML = ''
      this.sig = ''
    }, DONE_TOTAL_MS)
  }

  private render(): void {
    const rows = this.rows
    const shown = this.expanded ? rows : rows.slice(0, MAX_VISIBLE)
    this.listEl.innerHTML = ''
    shown.forEach((row, index) => {
      const view = this.views.get(row.id)
      if (!view) return
      // `shown` her zaman rows'un başıdır (indeks = rows indeksi).
      this.listEl.appendChild(attRowElement(row, view, index))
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
