import { backRow, sectionTitle, demoBanner } from './refShared'
import { i18n, fmt, tRaw } from '../../i18n'
import type { RefPage } from './RefApp'
import type { GameState } from '../../game/GameState'
import type { GazetteCategory, GazetteEntry } from '../../game/BaronGazette'
import { attentionSummary, type AttRow } from './refAttention'
import { artImg } from './refArt'
import { ATT_ART } from './RefAttentionStrip'

const CATEGORY_EMOJI: Record<GazetteCategory, string> = {
  player:   '👤',
  rival:    '⚔️',
  market:   '📊',
  politics: '🏛️',
  crisis:   '🚨',
  calendar: '📅',
}

const CLASS_EMOJI: Record<string, string> = {
  claim: '🎁', decide: '⚠️', today: '📌', milestone: '🏁',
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
 * BİLDİRİMLER (LS-23): üstte "Yapılacaklar" (eyleme dönüşebilen, dokununca ilgili sayfaya gider);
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

    // Yapılacak satırına dokunma: ilgili sekmeye/alt sekmeye git (ref-nav kabuğa gider).
    this.todoEl.addEventListener('click', (ev) => {
      const btn = (ev.target as HTMLElement).closest<HTMLElement>('[data-go-tab]')
      if (!btn) return
      this.el.dispatchEvent(new CustomEvent('ref-nav', {
        bubbles: true,
        detail: { tab: btn.dataset.goTab, sub: btn.dataset.goSub || undefined },
      }))
    })

    this.render()
  }

  private sig(s: GameState): string {
    // gazetteEntries EN YENİ BAŞTA tutulur (pushGazette: [entry, ...entries]).
    const newest = s.gazetteEntries[0]
    return `${s.gazetteEntries.length}|${newest?.id ?? '-'}|${attentionSummary(s).signature}`
  }

  private todoRowHtml(r: AttRow): string {
    const title = tRaw(`v4_att_${r.kind}`) ?? r.kind
    const go = i18n.t('v4_fp_notif_go')
    return `<button type="button" class="ref-nfp-todo__row cls-${r.cls}" data-go-tab="${esc(r.target.tab)}"${r.target.sub ? ` data-go-sub="${esc(r.target.sub)}"` : ''}>
      <span class="ref-nfp-todo__ico" aria-hidden="true">${ATT_ART[r.kind] ? artImg({ group: ATT_ART[r.kind]![0], id: ATT_ART[r.kind]![1], kind: 'icon', size: 28, fallback: CLASS_EMOJI[r.cls] ?? '•' }) : (CLASS_EMOJI[r.cls] ?? '•')}</span>
      <span class="ref-nfp-todo__txt"><b>${esc(title)}</b>${r.detail ? `<small>${esc(r.detail)}</small>` : ''}</span>
      <span class="ref-nfp-todo__go">${go} ›</span>
    </button>`
  }

  private renderTodo(s: GameState): void {
    const rows = attentionSummary(s).countedRows
    const head = `<h3 class="ref-nfp-h">${i18n.t('v4_fp_notif_todo')}${rows.length ? ` <span class="ref-nfp-count">${rows.length}</span>` : ''}</h3>`
    this.todoEl.innerHTML = head + (rows.length
      ? `<div class="ref-nfp-todo__list">${rows.map((r) => this.todoRowHtml(r)).join('')}</div>`
      : `<div class="ref-nfp-todo__none">${i18n.t('v4_fp_notif_todo_none')}</div>`)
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
