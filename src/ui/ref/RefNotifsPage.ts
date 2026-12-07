import { backRow, sectionTitle, demoBanner } from './refShared'
import { i18n, fmt } from '../../i18n'
import type { RefPage } from './RefApp'
import type { GameState } from '../../game/GameState'
import type { GazetteCategory, GazetteEntry } from '../../game/BaronGazette'
import { attentionSummary, type AttRow } from './refAttention'
import { attRowElement } from './RefAttentionStrip'
import { describeAtt } from './refAttentionActions'

const CATEGORY_EMOJI: Record<GazetteCategory, string> = {
  player:   '👤',
  rival:    '⚔️',
  market:   '📊',
  politics: '🏛️',
  crisis:   '🚨',
  calendar: '📅',
}

function esc(v: string): string {
  return v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

/** Aynı gün içinde aynı metin tek satıra iner ("×3"). */
interface LogLine { headline: string; category: GazetteCategory; count: number }
interface LogDay { day: number; mine: LogLine[]; world: LogLine[] }

function groupLog(entries: readonly GazetteEntry[]): LogDay[] {
  const days: LogDay[] = []
  let cur: LogDay | null = null
  let seen = new Map<string, LogLine>()
  for (const e of entries) {
    if (!cur || cur.day !== e.gameDay) {
      cur = { day: e.gameDay, mine: [], world: [] }
      days.push(cur)
      seen = new Map()
    }
    const key = `${e.category}|${e.headline}`
    const hit = seen.get(key)
    if (hit) { hit.count += 1; continue }
    const line: LogLine = { headline: e.headline, category: e.category, count: 1 }
    seen.set(key, line)
    if (e.category === 'player') cur.mine.push(line)
    else cur.world.push(line)
  }
  return days
}

/**
 * BİLDİRİMLER (LS-23): üstte "Yapılacaklar" (dikkat şeridiyle AYNI satır bileşeni ve davranışı: dokununca işi orada yapar);
 * altta "Gün günlüğü" (gün gün; oyuncunun hamleleri ve dünya haberleri ayrı; tekrarlar tek satır).
 */
export class RefNotifsPage implements RefPage {
  readonly el: HTMLElement
  get title(): string { return i18n.t('ref_notifs_title') }
  readonly titleDeco = '🔔'

  onBack?: () => void

  private state?: GameState
  private todoEl: HTMLElement
  private logEl: HTMLElement
  private lastSig = ''
  /** Gösterilen yapılacak satırları (tıklama indeksi → satır). */
  private todoRows: AttRow[] = []

  constructor(state?: GameState) {
    this.state = state
    this.el = document.createElement('div')
    this.el.className = 'ref-page ref-notifs-page'

    this.el.appendChild(backRow(() => this.onBack?.()))

    if (!state) this.el.appendChild(demoBanner(i18n.t('ref_notifs_demo_banner')))

    this.el.appendChild(sectionTitle(i18n.t('ref_notifs_section_title'), i18n.t('ref_notifs_section_sub')))

    this.todoEl = document.createElement('div')
    this.todoEl.className = 'ref-nfp-todo'
    this.el.appendChild(this.todoEl)

    this.logEl = document.createElement('div')
    this.logEl.className = 'ref-nfp-log'
    this.el.appendChild(this.logEl)

    // Yapılacak satırı: şeritle aynı davranış. Kabuk (RefApp) 'ref-att-act' olayını işler (tek uygulama).
    const act = (target: HTMLElement): void => {
      const go = target.closest<HTMLElement>('[data-go]')
      const row = go ? this.todoRows[Number(go.dataset.go)] : undefined
      if (row) this.el.dispatchEvent(new CustomEvent('ref-att-act', { bubbles: true, detail: { row } }))
    }
    this.todoEl.addEventListener('click', (ev) => act(ev.target as HTMLElement))
    this.todoEl.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return
      if (!(ev.target as HTMLElement).closest('[data-go]')) return
      ev.preventDefault()
      act(ev.target as HTMLElement)
    })

    this.render()
  }

  private sig(s: GameState): string {
    // gazetteEntries EN YENİ BAŞTA tutulur (pushGazette: [entry, ...entries]).
    const newest = s.gazetteEntries[0]
    const rows = attentionSummary(s).countedRows
    const views = describeAtt(s, rows)
    return `${s.gazetteEntries.length}|${newest?.id ?? '-'}|${rows.map((r) => `${r.id}:${r.count}:${views.get(r.id)?.effect ?? ''}`).join(',')}`
  }

  private renderTodo(s: GameState): void {
    const rows = attentionSummary(s).countedRows
    this.todoRows = rows
    const views = describeAtt(s, rows)
    const head = document.createElement('h3')
    head.className = 'ref-nfp-h'
    head.innerHTML = `${i18n.t('v4_fp_notif_todo')}${rows.length ? ` <span class="ref-nfp-count">${rows.length}</span>` : ''}`
    this.todoEl.innerHTML = ''
    this.todoEl.appendChild(head)
    if (rows.length === 0) {
      const none = document.createElement('div')
      none.className = 'ref-nfp-todo__none'
      none.textContent = i18n.t('v4_fp_notif_todo_none')
      this.todoEl.appendChild(none)
      return
    }
    const list = document.createElement('div')
    list.className = 'ref-nfp-todo__list v4-att__list'
    rows.forEach((r, i) => { const v = views.get(r.id); if (v) list.appendChild(attRowElement(r, v, i)) })
    this.todoEl.appendChild(list)
  }

  private logLineHtml(l: LogLine): string {
    const rep = l.count > 1 ? ` <span class="ref-nfp-rep">${fmt('v4_fp_notif_repeat_fmt', { n: String(l.count) })}</span>` : ''
    return `<div class="ref-notif-row cat-${l.category}">
      <span class="ref-notif-row__ico" aria-hidden="true">${CATEGORY_EMOJI[l.category] ?? '📰'}</span>
      <div class="ref-notif-row__main"><div class="ref-notif-row__headline">${esc(l.headline)}${rep}</div></div>
    </div>`
  }

  private renderLog(s: GameState): void {
    const days = groupLog(s.gazetteEntries.slice(0, 50))
    const head = `<h3 class="ref-nfp-h">${i18n.t('v4_fp_notif_log')}</h3>`
    if (!days.length) {
      this.logEl.innerHTML = head + `<div class="ref-notif-empty"><span class="ref-notif-empty__ico" aria-hidden="true">🔔</span>${i18n.t('ref_notifs_empty')}</div>`
      return
    }
    let html = head
    for (const d of days) {
      html += `<section class="ref-notif-day"><h4 class="ref-notif-day__label">${fmt('ref_notifs_day_fmt', { day: String(d.day) })}</h4>`
      if (d.mine.length) {
        html += `<div class="ref-nfp-sub">${i18n.t('v4_fp_notif_mine')}</div>${d.mine.map((l) => this.logLineHtml(l)).join('')}`
      }
      if (d.world.length) {
        html += `<div class="ref-nfp-sub">${i18n.t('v4_fp_notif_world')}</div>${d.world.map((l) => this.logLineHtml(l)).join('')}`
      }
      html += '</section>'
    }
    this.logEl.innerHTML = html
  }

  private render(): void {
    const s = this.state
    if (!s) {
      this.todoEl.innerHTML = ''
      this.logEl.innerHTML = `<div class="ref-notif-empty"><span class="ref-notif-empty__ico" aria-hidden="true">🔔</span>${i18n.t('ref_notifs_empty')}</div>`
      return
    }
    this.renderTodo(s)
    this.renderLog(s)
  }

  refresh(state: GameState): void {
    this.state = state
    const sig = this.sig(state)
    if (sig === this.lastSig) return
    this.lastSig = sig
    this.render()
  }
}
