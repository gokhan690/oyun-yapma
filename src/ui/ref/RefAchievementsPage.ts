import { ua, ringSvg, fmtMoney } from './refShared'
import { i18n, fmt } from '../../i18n'
import type { Translations } from '../../i18n/keys'
import { REF_ASSETS_V2_GENERIC } from './refAssetsV2Generic'
import type { RefPage } from './RefApp'
import type { GameState } from '../../game/GameState'
import { ACHIEVEMENTS, achievementName, achievementDesc, achievementRewardLabel, achievementPayout, type AchievementDef } from '../../game/Achievements'
import { BADGES, badgeName, badgeDesc, type BadgeDef } from '../../game/Badges'
import { missionProgressLabel, type MissionProgress } from '../../game/Missions'
import {
  buildRewardRows, claimAllDetailed, claimAllToast, claimToast, collectAllTotal, countClaimables, openOneChest,
  achievementReachable, missionReachable, reachableAchievements, reachableDoneCount, plural, rowIconHtml, type RewardRow,
} from './extras/opportunities'
import { artImg, hasArt } from './refArt'

/** LS-18: halka merkezi yerel yüzdeyle (ör. "2%", "%2", "2 %"); sabit "%" yok. */
function pctLabel(p: number): string {
  return new Intl.NumberFormat(i18n.getLang(), { style: 'percent', maximumFractionDigits: 0 }).format(p / 100)
}
import type { ChestLootResult } from '../../game/ChestLoot'

const A = REF_ASSETS_V2_GENERIC.achievements

type TabKey = 'gorevler' | 'hedefler' | 'basarilar' | 'rozetler'
const TABS: { id: TabKey; labelKey: keyof Translations }[] = [
  { id: 'gorevler',  labelKey: 'ref_ach_tab_missions' },
  { id: 'hedefler',  labelKey: 'ref_ach_tab_goals' },
  { id: 'basarilar', labelKey: 'ref_achievements_tab' },
  { id: 'rozetler',  labelKey: 'ref_ach_tab_badges' },
]

/* ── Başarı kategorileri (id desenlerinden türetilir — Achievements.ts'e dokunmaz). v4: tıklama kategorisi yok. ── */
type AchCat = 'para' | 'isletme' | 'borsa' | 'aktivite'
type CatId = AchCat | 'tumu'
const CAT_IDS: CatId[] = ['tumu', 'para', 'isletme', 'borsa', 'aktivite']
const CAT_LABEL_KEYS: Record<CatId, keyof Translations> = {
  tumu:     'ref_ach_cat_all',
  para:     'ref_ach_cat_money',
  isletme:  'ref_ach_cat_business',
  borsa:    'ref_ach_cat_stock',
  aktivite: 'ref_ach_cat_activity',
}
function achCategory(id: string): AchCat {
  if (/^first_|millionaire|^earn_|billion|lifetime/.test(id)) return 'para'
  if (/stock|hedge|tree_|prestige|^ipo_/.test(id)) return 'borsa'
  if (/streak|comeback|dynasty|theme_|^night_|weekly|season_|advisor|underground|heat/.test(id)) return 'aktivite'
  return 'isletme'
}
function catLabel(id: string): string {
  return i18n.t(CAT_LABEL_KEYS[achCategory(id)])
}

/**
 * Başarı ödülü metni: bu oyuncuya o an ödenecek tutar (gelire göre sınırlı, achievementPayout); para yoksa
 * (itibar/XP) motorun etiketi. `day` = günlük net gelir (sayfa çizimi başına bir kez okunur).
 */
function achRewardText(a: AchievementDef, day: number): string {
  if (a.reward > 0) return fmtMoney(achievementPayout(a.reward, day))
  return achievementRewardLabel(a) ?? '—'
}

/** Hub satırı türü → state.attentionItems() kind'ı (data-att). Yatırım bilgi satırıdır: öğesi yok. */
const ATT_OF_KIND: Partial<Record<RewardRow['kind'], string>> = {
  offline: 'reward_offline', comeback: 'reward_comeback', daily: 'reward_daily', bankruptcy: 'reward_bankruptcy',
  mission: 'reward_mission', dept: 'reward_department', daily_goal: 'reward_daily_goal', weekly: 'reward_weekly',
  campaign: 'reward_campaign', season: 'reward_season', chest: 'reward_chest', boost: 'reward_boost',
  daily_task: 'reward_daily_task', daily_bonus: 'reward_daily_bonus',
}

/* ── Kupa görseli: ödül büyüklüğüne göre kademe ── */
function cupForReward(reward: number): string {
  if (reward >= 1_000_000) return A.cupBlue
  if (reward >= 100_000) return A.cupGold
  if (reward >= 10_000) return A.cupSilver
  return A.cupBronze
}

/** Başarı madalyonu (paket `basarimlar`); yoksa / yüklenemezse eski kupa + emoji rozeti. */
function achMedalHtml(a: AchievementDef, isDone: boolean, size: number): string {
  const cup = `<img src="${ua(isDone ? cupForReward(a.reward) : A.cupLocked)}" alt="" class="ref-ach-cup"><div class="ref-ach-emoji-badge">${a.emoji}</div>`
  return artImg({ group: 'basarimlar', id: a.id, kind: 'icon', size, cls: 'ref-ach-medal', fallbackHtml: cup })
}
/** Küçük satır ikonu (hedefler listesi, detay başlığı): madalyon, yoksa emoji. */
function achIconHtml(a: AchievementDef, size: number): string {
  return artImg({ group: 'basarimlar', id: a.id, kind: 'icon', size, cls: 'ref-ach-mini', fallbackHtml: a.emoji })
}

function statusBadge(state: 'done' | 'active' | 'locked'): string {
  if (state === 'done') return `<span class="ref-tstatus done">${i18n.t('ref_ach_status_done')}</span>`
  if (state === 'active') return `<span class="ref-tstatus active">${i18n.t('ref_ach_status_active')}</span>`
  return `<span class="ref-tstatus locked">${i18n.t('ref_ach_status_locked')}</span>`
}

export class RefAchievementsPage implements RefPage {
  readonly el: HTMLElement
  get title(): string { return i18n.t('ref_achievements_title') }

  onBack?: () => void
  /** RefApp bağlarsa doğrudan kayıt; bağlamazsa `ref-reward-claimed` olayı (opportunities eklentisi kaydeder). */
  onPersist?: () => void

  private state?: GameState
  private hubEl?: HTMLElement
  private hubRows = new Map<string, RewardRow>()
  private progressOpen: boolean | null = null
  private contentEl!: HTMLElement
  private countEl!: HTMLElement
  private ringWrap!: HTMLElement
  private activeTab: TabKey = 'gorevler'
  private activeCat: AchCat | 'tumu' = 'tumu'
  private tabBtns = new Map<TabKey, HTMLButtonElement>()
  private detailEl?: HTMLElement
  private lastHubSig = ''
  private lastWaitSig = ''
  private lastTabSig = ''
  private lastDone = -1
  private lastTotal = -1
  private busy = false

  constructor(state?: GameState) {
    this.state = state
    this.el = document.createElement('div')
    this.el.className = 'ref-page ref-ach-page'

    // Toplam ve halka YALNIZ ulaşılabilir başarıları sayar (ekranı olmayan eylemler gerektirenler dışarıda).
    const doneCount = state ? reachableDoneCount(state) : 0
    const total = reachableAchievements().length
    const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0

    // Geri + özet
    const top = document.createElement('div')
    top.className = 'ref-ach-top'
    top.innerHTML = `
      <button class="ref-back-btn" type="button">${i18n.t('ref_back')}</button>
      <span class="ref-ach-count">${fmt('ref_ach_completed_fmt', { done: String(doneCount), total: String(total) })}</span>
    `
    top.querySelector('.ref-back-btn')!.addEventListener('click', () => this.onBack?.())
    this.el.appendChild(top)
    this.countEl = top.querySelector('.ref-ach-count') as HTMLElement

    // Ödül kutusu (hub): şimdi alınabilirler + ilerleme. Tek kaynak: state.attentionItems() CLAIM öğeleri.
    if (state) {
      this.hubEl = document.createElement('section')
      this.hubEl.className = 'ref-rw-hub'
      this.hubEl.addEventListener('click', (e) => this.onHubClick(e))
      this.el.appendChild(this.hubEl)
      this.renderHub()
    }

    // Tamamlanma halkası + milestone çizgisi
    const summary = document.createElement('div')
    summary.className = 'ref-ach-summary'
    this.ringWrap = document.createElement('div')
    this.ringWrap.className = 'ref-ach-ring'
    this.ringWrap.innerHTML = ringSvg(pct, pctLabel(pct), `${doneCount} / ${total}`, 104, 10, '#F6A609')
    summary.appendChild(this.ringWrap)
    const milestones = this.buildMilestones(doneCount, total)
    const mil = document.createElement('div')
    mil.className = 'ref-ach-milestone'
    mil.innerHTML = `
      <div class="ref-ach-milestone__lbl">${i18n.t('ref_ach_milestone_title')}</div>
      <div class="ref-milestone-track">
        <div class="ref-milestone-line"><div class="ref-milestone-fill" style="width:${pct}%"></div></div>
        ${milestones.map(m => `
          <div class="ref-milestone-node ${m.reached ? 'on' : ''}">
            <img src="${ua(m.cup)}" alt="">
            <span>${m.label}</span>
          </div>`).join('')}
      </div>`
    summary.appendChild(mil)
    this.el.appendChild(summary)

    // Tablar
    const tabs = document.createElement('div')
    tabs.className = 'ref-ach-tabs'
    for (const tab of TABS) {
      const btn = document.createElement('button')
      btn.className = 'ref-ach-tab' + (tab.id === this.activeTab ? ' active' : '')
      btn.textContent = i18n.t(tab.labelKey)
      btn.addEventListener('click', () => this.setTab(tab.id))
      this.tabBtns.set(tab.id, btn)
      tabs.appendChild(btn)
    }
    this.el.appendChild(tabs)

    // İçerik
    this.contentEl = document.createElement('div')
    this.contentEl.className = 'ref-ach-content'
    this.el.appendChild(this.contentEl)

    this.lastDone = doneCount
    this.lastTotal = total
    this.renderTab(true)
  }

  /** Sayfa yeniden görünür olduğunda canlı sayıları tazele. */
  refresh(state: GameState): void {
    this.state = state
    const doneCount = reachableDoneCount(state)
    const total = reachableAchievements().length
    const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0
    if (doneCount !== this.lastDone || total !== this.lastTotal) {
      this.lastDone = doneCount
      this.lastTotal = total
      this.countEl.textContent = fmt('ref_ach_completed_fmt', { done: String(doneCount), total: String(total) })
      this.ringWrap.innerHTML = ringSvg(pct, pctLabel(pct), `${doneCount} / ${total}`, 104, 10, '#F6A609')
    }
    this.renderHub()
    this.renderTab()
  }

  private buildMilestones(done: number, total: number): { cup: string; label: string; reached: boolean }[] {
    const steps = [
      { cup: A.cupBronze, n: Math.round(total * 0.2) },
      { cup: A.cupSilver, n: Math.round(total * 0.45) },
      { cup: A.cupGold,   n: Math.round(total * 0.7) },
      { cup: A.cupBlue,   n: total },
    ]
    return steps.map(s => ({ cup: s.cup, label: String(s.n), reached: done >= s.n }))
  }

  private setTab(id: TabKey): void {
    this.activeTab = id
    this.tabBtns.forEach((b, k) => b.classList.toggle('active', k === id))
    this.closeDetail()
    this.renderTab(true)
  }

  /** Yapı değişmedikçe DOM yeniden kurulmaz (dokunuş/odak kaybolmasın); canlı değerler yerinde yamalanır. */
  private renderTab(force = false): void {
    const s = this.state
    if (s) {
      const sig = this.activeTab === 'gorevler'
        ? 'g|' + (s.missions ?? []).map(m => `${m.id}:${m.claimed ? 1 : 0}:${m.progress >= m.target ? 1 : 0}`).join(',')
        : `${this.activeTab}|${this.activeCat}|${s.achievements.size}|${s.earnedBadges.size}`
      if (!force && sig === this.lastTabSig) { this.patchTab(s); return }
      this.lastTabSig = sig
    }
    if (this.activeTab === 'gorevler')       this.renderGorevler()
    else if (this.activeTab === 'hedefler')  this.renderHedefler()
    else if (this.activeTab === 'basarilar') this.renderBasarilar()
    else                                     this.renderRozetler()
  }

  /** Görevler sekmesi: ilerleme çubuğu ve sayaç metni yerinde güncellenir. */
  private patchTab(s: GameState): void {
    if (this.activeTab !== 'gorevler') return
    for (const m of s.missions ?? []) {
      const row = this.contentEl.querySelector<HTMLElement>(`[data-mid="${m.id}"]`)
      if (!row) continue
      const pct = Math.max(0, Math.min(100, Math.round((m.progress / Math.max(1, m.target)) * 100)))
      const fill = row.querySelector<HTMLElement>('.ref-perf-fill')
      if (fill) { fill.style.width = `${pct}%`; fill.className = `ref-perf-fill ${pct >= 70 ? 'high' : pct > 0 ? 'medium' : 'low'}` }
      const prog = row.querySelector<HTMLElement>('.ref-trow__prog')
      const txt = `${Math.min(m.progress, m.target)}/${m.target}`
      if (prog && prog.textContent !== txt) prog.textContent = txt
    }
  }

  /* ── Görevler: devam eden günlük görevler (hazır olanlar ödül kutusunda) ── */
  private renderGorevler(): void {
    const s = this.state
    if (!s) {
      this.contentEl.innerHTML = ''
      return
    }
    const missions = s.missions ?? []
    if (missions.length === 0) {
      this.contentEl.innerHTML = this.emptyHtml('🗓️', i18n.t('ref_ach_no_missions_title'), i18n.t('ref_ach_no_missions_desc'))
      return
    }
    // Hazır (alınabilir) görevler yukarıdaki ödül kutusunda alınır; burada ikinci kez listelenmez.
    const rest = missions.filter(m => m.claimed || m.progress < m.target)
    const readyN = missions.length - rest.length
    this.contentEl.innerHTML = `${readyN > 0 ? `<div class="ref-ach-cat-hint">${plural('v4_fp_mission_hub_one_fmt', 'v4_fp_mission_hub_other_fmt', readyN)}</div>` : ''}${rest.length ? `<div class="ref-trow-list">${rest.map(m => this.missionRowHtml(m)).join('')}</div>` : ''}`
  }

  /* ── Ödül kutusu (hub) ── */
  private afterClaim(): void {
    if (this.state) this.refresh(this.state)
    this.onPersist?.()
    this.el.dispatchEvent(new CustomEvent('ref-reward-claimed', { bubbles: true }))
  }

  /** Talep geri bildirimi: tek seferlik kısa "+₺" balonu (döngü yok; hareket azaltılmışsa yalnız metin). */
  private popFeedback(text: string): void {
    const hub = this.hubEl
    if (!hub || !text) return
    const pop = document.createElement('span')
    pop.className = 'ref-rw-pop'
    pop.textContent = text
    pop.setAttribute('role', 'status')
    hub.appendChild(pop)
    window.setTimeout(() => pop.remove(), 1400)
  }

  private onHubClick(e: Event): void {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-hub]')
    const s = this.state
    if (!el || !s || this.busy) return
    const act = el.dataset.hub
    if (act === 'claim' || act === 'all' || act === 'chest') {
      // İşlem sürerken ikinci dokunuşu yok say (çift ödeme olmasın)
      this.busy = true
      window.setTimeout(() => { this.busy = false }, 350)
    }
    if (act === 'claim') {
      const row = this.hubRows.get(el.dataset.id ?? '')
      if (!row || !row.ready) return
      const outcome = row.claim()
      if (outcome) {
        claimToast(outcome, fmt('ref_rw_claimed_toast_fmt', { reward: row.reward }))
        // UI-FIX 4: para yoksa (boost, departman görevi) "+₺0" çıkmaz; yalnız gerçek tutar gösterilir.
        const paid = outcome.base + outcome.achMoney
        if (paid >= 1) this.popFeedback(`+${fmtMoney(paid)}`)
        this.afterClaim()
      }
    } else if (act === 'all') {
      const res = claimAllDetailed(s)
      if (res.count > 0) {
        claimAllToast(res)
        if (res.base + res.achMoney >= 1) this.popFeedback(`+${fmtMoney(res.base + res.achMoney)}`)
        this.afterClaim()
      }
    } else if (act === 'chest') {
      this.openChest()
    } else if (act === 'nav') {
      this.el.dispatchEvent(new CustomEvent('ref-nav', { bubbles: true, detail: { tab: el.dataset.tab } }))
    }
  }

  /* ── Sandık: aç + açılışı göster (para/boost/XP/bilet; nakit öncesi → sonrası) ── */
  private openChest(): void {
    const s = this.state
    if (!s) return
    const r = openOneChest(s)
    if (!r) return
    this.afterClaim()
    this.showChestReveal(r.loot, r.before, r.after)
  }

  private showChestReveal(loot: ChestLootResult, before: number, after: number): void {
    const s = this.state
    const left = s ? s.chestTickets : 0
    const lines: string[] = []
    if (loot.money > 0) lines.push(fmt('ref_chest_money_fmt', { amount: fmtMoney(loot.money) }))
    if (loot.boostMinutes > 0) lines.push(fmt('ref_chest_boost_fmt', { min: String(loot.boostMinutes) }))
    if (loot.seasonXp > 0) lines.push(fmt('ref_chest_xp_fmt', { xp: String(loot.seasonXp) }))
    if (loot.chestTickets > 0) lines.push(fmt('ref_chest_ticket_fmt', { n: String(loot.chestTickets) }))
    this.openDetail(`
      <div class="ref-ach-detail__head">
        <span class="ref-ach-detail__emoji">${artImg({ group: 'sandiklar', id: loot.rarity, kind: 'icon', size: 56, fallbackHtml: loot.emoji })}</span>
        <div class="ref-ach-detail__title">
          <div class="ref-ach-detail__name">${loot.label}</div>
          <div class="ref-ach-detail__cat">${i18n.t('ref_chest_reveal_title')}</div>
        </div>
        <button class="ref-ach-detail__close" type="button" aria-label="close">✕</button>
      </div>
      <ul class="ref-chest-loot">${lines.map(l => `<li>${l}</li>`).join('')}</ul>
      <div class="ref-chest-bal">${fmt('ref_chest_balance_fmt', { before: fmtMoney(before), after: fmtMoney(after) })}</div>
      ${left > 0 || (s?.luckyChestReady ?? false)
        ? `<button type="button" class="ref-rw-claim ref-chest-again" data-chest-again="1">${i18n.t('ref_chest_open')} · ${plural('v4_fp_chest_one_fmt', 'v4_fp_chest_other_fmt', left)}</button>` : ''}
      <button type="button" class="ref-rw-go ref-chest-done" data-chest-done="1">${i18n.t('ref_rw_close')}</button>`, true, true)
    const panel = this.detailEl?.querySelector('.ref-ach-detail')
    panel?.querySelector('[data-chest-done]')?.addEventListener('click', () => this.closeDetail())
    panel?.querySelector('[data-chest-again]')?.addEventListener('click', () => {
      if (this.busy) return
      this.busy = true
      window.setTimeout(() => { this.busy = false }, 350)
      this.closeDetail()
      this.openChest()
    })
  }

  private hubRowHtml(r: RewardRow): string {
    // data-att: şerit ve sayaçlar aynı öğeye (state.attentionItems kind'ı) bağlanır.
    const att = ATT_OF_KIND[r.kind]
    const attAttrs = att ? ` data-att="${att}"${r.subId ? ` data-att-sub="${r.subId}"` : ''}` : ''
    if (r.ready) {
      const isChest = r.kind === 'chest'
      const label = isChest
        ? i18n.t('ref_chest_open')
        : r.kind === 'boost' ? i18n.t('ref_rw_boost_activate') : i18n.t('ref_rw_claim')
      return `
        <div class="ref-rw-row ready" data-rid="${r.id}"${attAttrs}>
          <span class="ref-rw-ico">${rowIconHtml(r)}</span>
          <div class="ref-rw-main">
            <div class="ref-rw-title">${r.title}</div>
            <div class="ref-rw-sub">${r.sub ? `${r.sub} · ` : ''}🎁 ${r.reward}</div>
          </div>
          <button type="button" class="ref-rw-claim ref-rw-claim--row" data-hub="${isChest ? 'chest' : 'claim'}" data-id="${r.id}">${label}</button>
        </div>`
    }
    const status = r.claimed ? `<span class="ref-tstatus done">${i18n.t('ref_ach_claimed_status')}</span>` : `<span class="ref-rw-pct" data-f="pct">${r.pct}%</span>`
    return `
      <div class="ref-rw-row ${r.claimed ? 'claimed' : ''}" data-rid="${r.id}">
        <span class="ref-rw-ico">${rowIconHtml(r)}</span>
        <div class="ref-rw-main">
          <div class="ref-rw-title">${r.title}${status}</div>
          <div class="ref-perf-track sm"><div class="ref-perf-fill ${r.pct >= 70 ? 'high' : r.pct > 0 ? 'medium' : 'low'}" data-f="fill" style="width:${r.pct}%"></div></div>
          <div class="ref-rw-sub"><span data-f="sub">${[r.sub, r.progress].filter(Boolean).join(' · ')}</span>${r.reward ? `<span class="ref-rw-chip">🎁 ${r.reward}</span>` : ''}</div>
        </div>
      </div>`
  }

  private renderHub(): void {
    const s = this.state
    const hub = this.hubEl
    if (!s || !hub) return
    const rows = buildRewardRows(s)
    this.hubRows = new Map(rows.map(r => [r.id, r]))
    const ready = rows.filter(r => r.ready)
    const waiting = rows.filter(r => !r.ready)
    // Sayı = CLAIM öğeleri (state.attentionItems); sayaç/rozet ile birebir aynı.
    const readyCount = countClaimables(s)
    const all = collectAllTotal(rows, s)
    const goTab = s.anyProducerOwned() ? 'firms' : 'career'
    // Yapı imzaları: değişmedikçe DOM'a dokunulmaz, yalnız ilerleme değerleri yamalanır.
    const sigOf = (list: RewardRow[]): string => list.map(r => `${r.id}:${r.ready ? 1 : 0}:${r.claimed ? 1 : 0}:${r.amount}:${r.title}:${r.reward}:${r.sub}`).join('|')
    const topSig = sigOf(ready) + `#${goTab}#${all.count}#${all.total}#${readyCount}`
    const waitSig = sigOf(waiting)
    if (!hub.querySelector('[data-z="top"]')) {
      hub.innerHTML = `<div data-z="top"></div>
        <details class="ref-rw-prog" ${this.progressOpen ?? ready.length === 0 ? 'open' : ''}>
          <summary>${i18n.t('ref_rw_in_progress')}</summary>
          <div class="ref-rw-list" data-z="wait"></div>
        </details>`
      hub.querySelector('summary')?.addEventListener('click', () => {
        this.progressOpen = !((hub.querySelector('details') as HTMLDetailsElement | null)?.open ?? false)
      })
      this.lastHubSig = ''
      this.lastWaitSig = ''
    }
    if (topSig !== this.lastHubSig) {
      this.lastHubSig = topSig
      const allBtn = all.count > 1
        ? `<button type="button" class="ref-rw-claim ref-rw-claim--all" data-hub="all">${all.total > 0
          ? fmt('v4_rw_collect_all_fmt', { amount: fmtMoney(all.total) })
          : fmt('ref_rw_claim_all_fmt', { n: String(all.count) })}</button>`
        : ''
      hub.querySelector('[data-z="top"]')!.innerHTML = `
        <div class="ref-rw-head">
          <span class="ref-rw-head__ttl">🎁 ${i18n.t('ref_rw_hub_title')}${readyCount > 0 ? `<span class="ref-rw-badge">${readyCount}</span>` : ''}</span>
          ${allBtn}
        </div>
        ${ready.length > 0
          ? `<div class="ref-rw-sec">${i18n.t('ref_rw_ready_now')}</div><div class="ref-rw-list">${ready.map(r => this.hubRowHtml(r)).join('')}</div>`
          : `<div class="ref-rw-none"><span>${i18n.t('ref_rw_nothing_ready')}</span>
               <button type="button" class="ref-rw-go" data-hub="nav" data-tab="${goTab}">${i18n.t(goTab === 'firms' ? 'ref_rw_go_firms' : 'ref_rw_go_career')}</button></div>`}`
    }
    if (waitSig !== this.lastWaitSig) {
      this.lastWaitSig = waitSig
      hub.querySelector('[data-z="wait"]')!.innerHTML = waiting.map(r => this.hubRowHtml(r)).join('')
      return
    }
    for (const r of waiting) {
      const rowEl = hub.querySelector<HTMLElement>(`[data-rid="${CSS.escape(r.id)}"]`)
      if (!rowEl) continue
      const fill = rowEl.querySelector<HTMLElement>('[data-f="fill"]')
      if (fill) { fill.style.width = `${r.pct}%`; fill.className = `ref-perf-fill ${r.pct >= 70 ? 'high' : r.pct > 0 ? 'medium' : 'low'}` }
      const pct = rowEl.querySelector<HTMLElement>('[data-f="pct"]')
      if (pct && pct.textContent !== `${r.pct}%`) pct.textContent = `${r.pct}%`
      const sub = rowEl.querySelector<HTMLElement>('[data-f="sub"]')
      const txt = [r.sub, r.progress].filter(Boolean).join(' · ')
      if (sub && sub.textContent !== txt) sub.textContent = txt
    }
  }

  private missionRowHtml(m: MissionProgress): string {
    const pct = Math.max(0, Math.min(100, Math.round((m.progress / Math.max(1, m.target)) * 100)))
    const stClass: 'done' | 'active' = m.claimed || pct >= 100 ? 'done' : 'active'
    const statusHtml = m.claimed
      ? `<span class="ref-tstatus done">${i18n.t('ref_ach_claimed_status')}</span>`
      : !missionReachable(m.type) && pct < 100
        ? `<span class="ref-tstatus locked">${i18n.t('ref_ach_unavail')}</span>`
        : statusBadge(pct >= 100 ? 'done' : 'active')
    const tierIco = m.tier === 'risky' ? '🔥' : m.tier === 'strategic' ? '🎯' : '✅'
    const reward = m.rewardMoney > 0 ? fmtMoney(m.rewardMoney) : m.rewardBoostMinutes > 0 ? fmt('ref_ach_boost_reward_fmt', { min: String(m.rewardBoostMinutes) }) : '+XP'
    return `
      <div class="ref-trow ${stClass}${!m.claimed && !missionReachable(m.type) ? ' unavail' : ''}" data-mid="${m.id}">
        <span class="ref-trow__ico">${tierIco}</span>
        <div class="ref-trow__main">
          <div class="ref-trow__head"><span class="ref-trow__name">${missionProgressLabel(m)}</span>${statusHtml}</div>
          <div class="ref-perf-track sm"><div class="ref-perf-fill ${pct >= 70 ? 'high' : pct > 0 ? 'medium' : 'low'}" style="width:${pct}%"></div></div>
          <div class="ref-trow__foot"><span class="ref-trow__prog">${Math.min(m.progress, m.target)}/${m.target}</span><span class="ref-trow__reward">🎁 ${reward}</span></div>
        </div>
      </div>`
  }

  /* ── Hedefler: sıradaki en yakın kilitli başarılar (ödüle göre artan) ── */
  private renderHedefler(): void {
    const s = this.state
    if (!s) {
      this.contentEl.innerHTML = ''
      return
    }
    const day = s.dailySettlementBreakdown().total
    const locked = ACHIEVEMENTS.filter(a => !s.achievements.has(a.id) && achievementReachable(a.id)).sort((a, b) => a.reward - b.reward).slice(0, 8)
    if (locked.length === 0) {
      this.contentEl.innerHTML = this.emptyHtml('🏆', i18n.t('ref_ach_all_done_title'), i18n.t('ref_ach_all_done_desc'))
      return
    }
    this.contentEl.innerHTML = `
      <div class="ref-ach-cat-hint">${i18n.t('ref_ach_next_goals_hint')}</div>
      <div class="ref-trow-list">${locked.map(a => `
        <div class="ref-trow ref-trow--goal ref-ach-clickable" data-ach="${a.id}" role="button" tabindex="0">
          <span class="ref-trow__ico${hasArt('basarimlar', a.id) ? ' ref-trow__ico--art' : ''}">${achIconHtml(a, 40)}</span>
          <div class="ref-trow__main">
            <div class="ref-trow__head"><span class="ref-trow__name">${achievementName(a)}</span><span class="ref-tstatus locked">${i18n.t('ref_ach_goal_badge')}</span></div>
            <div class="ref-trow__desc">${achievementDesc(a)}</div>
            <div class="ref-trow__foot"><span class="ref-trow__prog">${catLabel(a.id)}</span><span class="ref-trow__reward">🎁 ${achRewardText(a, day)}</span></div>
          </div>
        </div>`).join('')}</div>`
    this.wireAchClicks()
  }

  /* ── Başarılar: kategori filtreli, kilit/açık, tıkla-detay ── */
  private renderBasarilar(): void {
    const s = this.state
    const day = s ? s.dailySettlementBreakdown().total : 0
    const done = s ? s.achievements : new Set<string>()
    const list = this.activeCat === 'tumu'
      ? ACHIEVEMENTS
      : ACHIEVEMENTS.filter(a => achCategory(a.id) === this.activeCat)
    // Açıklar önce
    const sorted = [...list].sort((a, b) => Number(done.has(b.id)) - Number(done.has(a.id)))

    const chips = CAT_IDS.map(cid => {
      const all = cid === 'tumu' ? ACHIEVEMENTS : ACHIEVEMENTS.filter(a => achCategory(a.id) === cid)
      const reach = all.filter(a => achievementReachable(a.id))
      const total = reach.length
      const doneN = reach.filter(a => done.has(a.id)).length
      const chipLabel = i18n.t(CAT_LABEL_KEYS[cid])
      return `<button class="ref-ach-chip ${cid === this.activeCat ? 'active' : ''}" type="button" data-cat="${cid}">${chipLabel} <b>${doneN}/${total}</b></button>`
    }).join('')

    const catReach = sorted.filter(a => achievementReachable(a.id))
    const catDone = catReach.filter(a => done.has(a.id)).length
    const catHintLabel = this.activeCat === 'tumu' ? i18n.t('ref_ach_cat_all_label') : i18n.t(CAT_LABEL_KEYS[this.activeCat])
    this.contentEl.innerHTML = `
      <div class="ref-ach-chips">${chips}</div>
      <div class="ref-ach-cat-hint">${catHintLabel} · ${fmt('ref_ach_open_count_fmt', { done: String(catDone), total: String(catReach.length) })}</div>
      <div class="ref-ach-grid">${sorted.map(a => {
        const isDone = done.has(a.id)
        const unavail = !isDone && !achievementReachable(a.id)
        return `
          <div class="ref-ach-card ${isDone ? 'done' : 'locked'}${unavail ? ' unavail' : ''} ref-ach-clickable" data-ach="${a.id}" role="button" tabindex="0">
            ${achMedalHtml(a, isDone, 56)}
            <div class="ref-ach-name">${achievementName(a)}</div>
            <div class="ref-ach-desc">${achievementDesc(a)}</div>
            <div class="ref-ach-flag ${isDone ? 'done' : 'locked'}">${isDone ? fmt('ref_ach_flag_open_fmt', { reward: achRewardText(a, day) }) : unavail ? i18n.t('ref_ach_unavail') : i18n.t('ref_ach_flag_locked')}</div>
            ${isDone ? '' : `<div class="ref-ach-reward">🎁 ${achRewardText(a, day)}</div>`}
          </div>`
      }).join('')}</div>`

    this.contentEl.querySelectorAll<HTMLButtonElement>('[data-cat]').forEach(btn => {
      btn.addEventListener('click', () => { this.activeCat = btn.dataset.cat as AchCat | 'tumu'; this.closeDetail(); this.renderBasarilar() })
    })
    this.wireAchClicks()
  }

  /* ── Rozetler: gerçek earnedBadges ── */
  private renderRozetler(): void {
    const s = this.state
    if (!s) {
      this.contentEl.innerHTML = ''
      return
    }
    const earned = s.earnedBadges
    const sorted = [...BADGES].sort((a, b) => Number(earned.has(b.id)) - Number(earned.has(a.id)))
    const earnedCount = sorted.filter(b => earned.has(b.id)).length
    this.contentEl.innerHTML = `
      <div class="ref-ach-cat-hint">${fmt('ref_ach_badge_count_fmt', { done: String(earnedCount), total: String(BADGES.length) })}</div>
      <div class="ref-badge-grid">${sorted.map((bd: BadgeDef) => {
        const on = earned.has(bd.id)
        return `
          <div class="ref-badge-tile ${on ? '' : 'off'} ref-ach-clickable" data-badge="${bd.id}" role="button" tabindex="0">
            ${artImg({ group: 'rozetler', id: bd.id, kind: 'icon', size: 56, cls: 'ref-badge-img', fallbackHtml: `<img src="${ua(on ? A.badgeCompleted : A.badgeLocked)}" alt="" class="ref-badge-img"><span class="ref-badge-emoji">${bd.emoji}</span>` })}
            <span class="ref-badge-lbl">${badgeName(bd)}</span>
          </div>`
      }).join('')}</div>`
    this.contentEl.querySelectorAll<HTMLElement>('[data-badge]').forEach(tile => {
      const open = (): void => {
        const bd = BADGES.find(b => b.id === tile.dataset.badge)
        if (bd) this.showBadgeDetail(bd, earned.has(bd.id))
      }
      tile.addEventListener('click', open)
      tile.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() } })
    })
  }

  /* ── Detay paneli ── */
  private wireAchClicks(): void {
    this.contentEl.querySelectorAll<HTMLElement>('[data-ach]').forEach(card => {
      const open = (): void => {
        const def = ACHIEVEMENTS.find(a => a.id === card.dataset.ach)
        if (def) this.showAchDetail(def)
      }
      card.addEventListener('click', open)
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() } })
    })
  }

  private showAchDetail(def: AchievementDef): void {
    const isDone = this.state ? this.state.achievements.has(def.id) : false
    this.openDetail(`
      <div class="ref-ach-detail__head">
        <span class="ref-ach-detail__emoji">${achIconHtml(def, 56)}</span>
        <div class="ref-ach-detail__title">
          <div class="ref-ach-detail__name">${achievementName(def)}</div>
          <div class="ref-ach-detail__cat">${catLabel(def.id)}</div>
        </div>
        <button class="ref-ach-detail__close" type="button" aria-label="close">✕</button>
      </div>
      <div class="ref-ach-detail__desc">${achievementDesc(def)}</div>
      <div class="ref-ach-detail__rows">
        <div class="ref-ach-detail__row ref-ach-detail__row--reward"><span>${i18n.t('ref_ach_detail_reward_label')}</span><b>${achRewardText(def, this.state ? this.state.dailySettlementBreakdown().total : 0)}</b></div>
        <div class="ref-ach-detail__row"><span>${i18n.t('ref_ach_detail_status_label')}</span><b class="${isDone ? 'ok' : 'lock'}">${isDone ? i18n.t('ref_ach_detail_status_open') : !achievementReachable(def.id) ? i18n.t('ref_ach_unavail') : i18n.t('ref_ach_detail_status_locked')}</b></div>
      </div>
      ${!isDone && !achievementReachable(def.id) ? `<div class="ref-ach-detail__desc">${i18n.t('ref_ach_unavail_hint')}</div>` : ''}`, isDone)
  }

  private showBadgeDetail(bd: BadgeDef, on: boolean): void {
    this.openDetail(`
      <div class="ref-ach-detail__head">
        <span class="ref-ach-detail__emoji">${artImg({ group: 'rozetler', id: bd.id, kind: 'icon', size: 56, fallbackHtml: bd.emoji })}</span>
        <div class="ref-ach-detail__title">
          <div class="ref-ach-detail__name">${badgeName(bd)}</div>
          <div class="ref-ach-detail__cat">${i18n.t('ref_ach_badge_detail_cat')}</div>
        </div>
        <button class="ref-ach-detail__close" type="button" aria-label="close">✕</button>
      </div>
      <div class="ref-ach-detail__desc">${badgeDesc(bd)}</div>
      <div class="ref-ach-detail__rows">
        <div class="ref-ach-detail__row"><span>${i18n.t('ref_ach_detail_status_label')}</span><b class="${on ? 'ok' : 'lock'}">${on ? i18n.t('ref_ach_badge_status_earned') : i18n.t('ref_ach_badge_status_not_yet')}</b></div>
      </div>`)
  }

  private openDetail(html: string, done = false, center = false): void {
    this.closeDetail()
    const overlay = document.createElement('div')
    // `center`: ödül açılışı ekranın ortasında durur → alttaki bildirim bandı hiçbir düğmeyi örtemez.
    overlay.className = 'ref-ach-detail-scrim' + (center ? ' ref-ach-detail-scrim--center' : '')
    const panel = document.createElement('div')
    panel.className = 'ref-ach-detail' + (done ? ' ref-ach-detail--done' : '')
    panel.innerHTML = html
    overlay.appendChild(panel)
    overlay.addEventListener('click', (e) => { if (e.target === overlay) this.closeDetail() })
    panel.querySelector('.ref-ach-detail__close')?.addEventListener('click', () => this.closeDetail())
    this.el.appendChild(overlay)
    this.detailEl = overlay
  }

  private closeDetail(): void {
    this.detailEl?.remove()
    this.detailEl = undefined
  }

  private emptyHtml(ico: string, title: string, desc: string): string {
    return `
      <div class="ref-ach-empty">
        <span class="ref-ach-empty__ico">${ico}</span>
        <div class="ref-ach-empty__title">${title}</div>
        <div class="ref-ach-empty__desc">${desc}</div>
      </div>`
  }

  destroy(): void {
    this.closeDetail()
  }
}
