import { sectionTitle, fmtMoney, demoBanner, refToast } from './refShared'
import { i18n, fmt } from '../../i18n'
import { RefSubTabs } from './RefSubTabs'
import type { RefPage } from './RefApp'
import type { GameState } from '../../game/GameState'
import { PRODUCERS, UPGRADES, type UpgradeDef } from '../../game/Economy'
import { politicsLevelLabel } from '../../game/Empire'
import { EXPANSION_CITIES, canUnlockCity, cityProducerBonus, cityLabel, type CityId, type CityDef } from '../../game/ExpansionMap'
import { TORPIL_CONTACTS, torpilName, torpilRole, torpilDesc, type TorpilId } from '../../game/TorpilNetwork'
import { RESEARCH_NODES, researchCost, researchIsUnlocked, researchPrereqName, researchNodeName, researchNodeDesc } from '../../game/Research'
import {
  RIVAL_FAMILY_DEFS, isRivalUnlocked, nextLockedRivalDef,
  attitudeLabel, mergeRivalCost, rivalFamilyName, rivalStageLabel, rivalPersonalityLabel,
  lobbyAgainstRival, cooperateWithRival, RIVAL_EVENT_MIN_FIRMS, RIVAL_EVENT_MIN_INCOME_PER_DAY,
  type RivalFamilyState, type RivalEvent,
} from '../../game/Rivals'
import {
  DEPARTMENTS, DEPARTMENT_MAX_LEVEL, departmentUpgradeCost, departmentName, departmentBonus,
  guvenlikRivalReduction, type DepartmentId,
} from '../../game/EmpireDepartments'
import { hasMechanic } from '../../game/VictoryUnlocks'
import { REAL_SECONDS_PER_GAME_DAY, MS_PER_GAME_DAY } from '../../game/GameClock'
import { producerName, upgradeName, upgradeDesc } from '../../game/Economy'

/** Şehir bonus kategorisi → mevcut çeviri anahtarı (yoksa ham id gösterilir). */
const CATEGORY_KEYS: Record<string, 'firms_cat_turizm' | 'ref_empire_cat_football' | 'ref_empire_cat_politics' | 'ref_empire_cat_underground' | 'ref_empire_cat_luxury' | 'ref_empire_cat_science' | 'ref_empire_cat_finance'> = {
  sport: 'ref_empire_cat_football', politics: 'ref_empire_cat_politics', dark: 'ref_empire_cat_underground',
  hospitality: 'firms_cat_turizm', luxury: 'ref_empire_cat_luxury', science: 'ref_empire_cat_science', finance: 'ref_empire_cat_finance',
}
function categoryLabel(cat: string): string {
  const k = CATEGORY_KEYS[cat]
  return k ? i18n.t(k) : cat
}

type RowKind = 'dept' | 'res' | 'upg'
type PogKind = 'm' | 'p' | 'r' | 'i' | 'e' | 'f' | 'n'
/** ETA yalnız bu kadar oyun günü içinde ulaşılabilirse gösterilir (30 gün ≈ 6 gerçek dk). */
const ETA_MAX_DAYS = 30

/** Satın alınabilir bir satırın (departman / Ar-Ge / yükseltme) ortak görünümü. */
interface Row {
  kind: RowKind
  id: string
  icon: string
  name: string
  fx: string            // oyuncu dilinde etki
  cost: number
  cur: 'm' | 'p'        // ödeme birimi: para / prestij
  level: number
  max: number           // 0 = tek seferlik
  maxed: boolean
  block?: string        // kilit nedeni (önkoşul)
  blockProg?: { kind: PogKind; need: number }
  afford: boolean
  delta: number         // ≈ gelir artışı (₺/gün), simülasyondan
  tapFrom: number
  tapTo: number
  payback: number       // gün (cost/delta), delta yoksa Infinity
}

/**
 * İmparatorluk sayfası — 3 alt sekme:
 *  Yönet: öneri + departmanlar + Ar-Ge + yükseltmeler + yatırımlar
 *  Şehir: sıradaki şehir hedefi, açık şehirler, torpil & rüşvet
 *  Rakipler: bekleyen olaylar (canlı sayaç), rakip aileler
 */
export class RefEmpirePage implements RefPage {
  readonly el: HTMLElement
  get title() { return i18n.t('ref_empire_title') }
  private state?: GameState
  private tabs: RefSubTabs
  private lastManageSig = ''
  private lastWorldSig = ''
  private lastRivalsSig = ''
  /** Kullanıcının bölüm aç/kapa tercihi (sayfa ömrü boyunca). */
  private secOpen = new Map<string, boolean>()
  private rivalOpen = new Map<string, boolean>()
  /** Son satın alma onayı — birkaç saniye üstte kalır. */
  private lastResult: { text: string; until: number } | null = null

  constructor(state?: GameState) {
    this.state = state
    this.el = document.createElement('div')
    this.el.className = 'ref-page ref-empire-page'

    this.tabs = new RefSubTabs([
      { id: 'manage', label: i18n.t('ref_empire_tab_manage'), icon: '🏗️' },
      { id: 'world',  label: i18n.t('ref_empire_tab_city'),   icon: '🏙️' },
      { id: 'rivals', label: i18n.t('ref_empire_tab_rivals'), icon: '⚔️' },
    ])
    this.el.appendChild(this.tabs.tabsEl)
    this.el.appendChild(this.tabs.section('manage'))
    this.el.appendChild(this.tabs.section('world'))
    this.el.appendChild(this.tabs.section('rivals'))

    this.buildManage()
    this.buildWorld()
    this.buildRivals()
    if (state) {
      this.lastManageSig = this.manageSig(state)
      this.lastWorldSig = this.worldSig(state)
      this.lastRivalsSig = this.rivalsSig(state)
    }
    this.updateLive()

    this.el.addEventListener('click', (e) => this.handleClick(e))
    // Canlı sayaçlar (olay son tarihi, sonuç bandı) — sayfa görünürken saniyede bir.
    window.setInterval(() => {
      if (!this.el.isConnected) return
      this.updateLive()
    }, 1000)
  }

  /* ── Yardımcılar ──────────────────────────────────────────────────── */

  private isOpen(key: string, dflt: boolean): boolean {
    const v = this.secOpen.get(key)
    return v === undefined ? dflt : v
  }

  private realTime(sec: number): string {
    if (sec < 90) return fmt('ref_empire_real_sec_fmt', { n: Math.max(1, Math.round(sec)) })
    if (sec < 5400) return fmt('ref_empire_real_min_fmt', { n: Math.round(sec / 60) })
    return fmt('ref_empire_real_hour_fmt', { n: Math.round(sec / 3600) })
  }

  private paybackText(days: number): string {
    return days < 1 ? i18n.t('ref_empire_payback_lt_day') : fmt('ref_empire_payback_fmt', { days: Math.ceil(days) })
  }

  /** Eksik tutarı günlük gelirle kapatma süresi (oyun günü + gerçek süre). */
  private etaText(missing: number, income: number): string {
    if (income <= 0) return i18n.t('ref_empire_eta_far')
    const days = missing / income
    if (days > ETA_MAX_DAYS) return i18n.t('ref_empire_eta_far')
    const real = this.realTime(days * REAL_SECONDS_PER_GAME_DAY)
    return days < 1
      ? fmt('ref_empire_eta_lt_day_fmt', { real })
      : fmt('ref_empire_eta_fmt', { days: Math.ceil(days), real })
  }

  private countdownText(msLeft: number): string {
    const sec = Math.max(0, Math.ceil(msLeft / 1000))
    const m = Math.floor(sec / 60)
    const r = sec % 60
    return `${m}:${String(r).padStart(2, '0')}`
  }

  /** Gelir/tıklama üzerindeki gerçek etkiyi, durumu geçici değiştirip motordan ölçerek bulur (sonra geri alır). */
  private measure(s: GameState, apply: () => () => void): { dI: number; t0: number; t1: number } {
    const i0 = s.incomePerDay()
    const t0 = s.clickIncomePerTap()
    const undo = apply()
    let i1 = i0
    let t1 = t0
    try {
      i1 = s.incomePerDay()
      t1 = s.clickIncomePerTap()
    } finally {
      undo()
    }
    return { dI: i1 - i0, t0, t1 }
  }

  private fxText(base: string, r: { delta: number; tapFrom: number; tapTo: number }): string {
    if (r.delta > 0.5) return fmt('ref_empire_fx_income_fmt', { fx: base, amount: `<span class="ref-emp-nw">${fmtMoney(Math.round(r.delta))}</span>` })
    if (r.tapTo > r.tapFrom * 1.0001) return fmt('ref_empire_fx_tap_fmt', { fx: base, from: `<span class="ref-emp-nw">${fmtMoney(Math.round(r.tapFrom))}</span>`, to: `<span class="ref-emp-nw">${fmtMoney(Math.round(r.tapTo))}</span>` })
    return base
  }

  /** İlerleme çubuğu iskeleti; metni/genişliği updateLive() doldurur. */
  private progHtml(kind: PogKind, need: number): string {
    return `<div class="ref-emp-prog" data-pk="${kind}" data-need="${need}">
      <div class="ref-emp-prog__bar"><i></i></div><div class="ref-emp-prog__txt"></div></div>`
  }

  private curOf(kind: PogKind, s: GameState): number {
    switch (kind) {
      case 'm': return s.money
      case 'p': return s.prestigePoints
      case 'r': return s.reputation
      case 'i': return s.ipoCount
      case 'e': return s.totalEarned
      case 'f': return Object.values(s.producers).reduce((a, b2) => a + (b2 ?? 0), 0)
      case 'n': return s.incomePerDay()
    }
  }

  /** Bütün canlı öğeleri (ilerleme çubukları, sayaçlar, sonuç bandı) state'ten tazeler — DOM'u yeniden kurmaz. */
  private updateLive(): void {
    const s = this.state
    if (!s) return
    const income = s.incomePerDay()
    this.el.querySelectorAll<HTMLElement>('.ref-emp-prog').forEach((el) => {
      const kind = el.dataset.pk as PogKind
      const need = Number(el.dataset.need)
      const cur = this.curOf(kind, s)
      const pct = need <= 0 ? 100 : Math.max(0, Math.min(100, (cur / need) * 100))
      const bar = el.querySelector<HTMLElement>('.ref-emp-prog__bar > i')
      if (bar) bar.style.width = `${pct}%`
      const txt = el.querySelector<HTMLElement>('.ref-emp-prog__txt')
      const done = cur >= need
      el.classList.toggle('met', done)
      if (!txt) return
      if (kind === 'n') {
        txt.textContent = `${done ? '✓ ' : ''}${fmtMoney(Math.floor(cur))} / ${fmtMoney(need)}${i18n.t('ref_empire_per_day_suffix')}`
      } else if (kind === 'm' || kind === 'e') {
        const base = `${cur < 1 ? '₺0' : fmtMoney(Math.floor(cur))} / ${fmtMoney(need)}`
        txt.textContent = done ? `✓ ${base}` : `${base} · ${this.etaText(need - cur, income)}`
      } else if (kind === 'p') {
        txt.textContent = fmt('ref_empire_prestige_need_fmt', { have: Math.floor(cur), need })
      } else {
        txt.textContent = `${done ? '✓ ' : ''}${Math.floor(cur)} / ${need}`
      }
    })
    const now = Date.now()
    this.el.querySelectorAll<HTMLElement>('.ref-emp-cd').forEach((el) => {
      const expDay = el.dataset.expDay
      const expAt = el.dataset.expAt
      let ms = 0
      let days = 0
      if (expDay) {
        ms = (Number(expDay) - 1) * MS_PER_GAME_DAY - s.gameTimeMs
        days = Math.max(0, Math.ceil(ms / MS_PER_GAME_DAY))
      } else if (expAt) {
        ms = Number(expAt) - now
      }
      el.classList.toggle('urgent', ms < 30_000)
      const key = el.dataset.fmt === 'offer' ? 'ref_empire_offer_expires_fmt' : 'ref_empire_ev_deadline_fmt'
      el.textContent = fmt(key, { time: this.countdownText(ms), days })
    })
    const banner = this.el.querySelector<HTMLElement>('.ref-emp-result')
    if (banner && this.lastResult && now > this.lastResult.until) {
      this.lastResult = null
      banner.remove()
    }
  }

  /* ── İmza tabanlı refresh — yalnız değişen sekme içeriği yeniden kurulur ── */

  private manageSig(s: GameState): string {
    const owned = Object.entries(s.producers).filter(([, c]) => c > 0).map(([id, c]) => `${id}:${c}`).join(',')
    const depts = DEPARTMENTS.map(d => {
      const lvl = s.departments[d.id] ?? 0
      return `${lvl}${s.money >= departmentUpgradeCost(d.id, lvl) ? 1 : 0}`
    }).join('')
    const avail = new Set(s.availableUpgrades().map(u => u.id))
    const research = RESEARCH_NODES.map(n => {
      const lvl = s.research[n.id] ?? 0
      const cost = s.researchCostWithWeekly(researchCost(n, lvl))
      const ok = n.currency === 'prestige' ? s.prestigePoints >= cost : s.money >= cost
      return `${lvl}${ok ? 1 : 0}${researchIsUnlocked(n.id, s.research) ? 1 : 0}`
    }).join('')
    const upgrades = UPGRADES.map(u =>
      `${s.purchasedUpgrades.has(u.id) ? 2 : avail.has(u.id) ? 1 : 0}${s.money >= s.upgradeCostFor(u) ? 1 : 0}`).join('')
    const inc = Math.round(Math.log2(s.incomePerDay() + 1) * 4)
    const rs = this.lastResult ? this.lastResult.until : 0
    return `${owned}|${s.cities.unlocked.length}|${Math.round(s.illegalHeat * 100)}|${s.empire.politics.level}|${depts}|${research}|${upgrades}|${inc}|${rs}|${s.career.jobId ?? '-'}`
  }

  private worldSig(s: GameState): string {
    const cityRep = EXPANSION_CITIES.map(c => {
      const ok = canUnlockCity(c.id, s.cities, s.money, s.reputation, s.ipoCount).ok
      return `${c.id}:${s.cities.unlocked.includes(c.id) ? 1 : 0}:${ok ? 1 : 0}:${Math.round(s.cities.cityReputation[c.id] ?? 0)}`
    }).join(',')
    const torpil = s.torpil.map(t => {
      const def = TORPIL_CONTACTS.find(d => d.id === t.id)
      return `${t.id}:${t.active ? 1 : 0}:${t.giftDue ? 1 : 0}:${def && s.money >= def.hireCost ? 1 : 0}`
    }).join(',')
    const cooldowns = (['lawyer', 'bribe'] as const).map(a => s.undergroundCooldownRemaining(a) > 0 ? 1 : 0).join('')
    return `${cityRep}|${s.cities.activeCity}|${torpil}|${Math.round(s.illegalHeat * 100)}|${cooldowns}|${Math.floor(s.money / 10_000)}`
  }

  private rivalsSig(s: GameState): string {
    const nw = s.financeNetWorth()
    const lobby = this.lobbyCost(s)
    const coop = this.coopCost(s)
    const rivals = s.rivals.filter(r => isRivalUnlocked(r.id, s.totalEarned)).map(r => {
      const base = `${r.id}:${Math.round(r.netWorth / 1000)}:${r.attitude}:${r.relation}:${s.money >= lobby ? 1 : 0}${s.money >= coop ? 1 : 0}${s.money >= mergeRivalCost(r) ? 1 : 0}:${r.netWorth > nw ? 1 : 0}`
      return r.relation === 'bankrupt' ? `${base}:${s.canAcquireBankruptRival(r.id) ? 1 : 0}` : base
    }).join(',')
    const offer = s.pendingRivalOffer ? s.pendingRivalOffer.rivalId : '-'
    const events = s.activeRivalEvents.map(e => `${e.id}:${e.responses.map(r => (s.money >= r.cost ? 1 : 0)).join('')}`).join(',')
    return `${rivals}|${offer}|${events}|${s.rivalEventsUnlocked() ? 1 : 0}`
  }

  refresh(state: GameState): void {
    this.state = state
    const mSig = this.manageSig(state)
    if (mSig !== this.lastManageSig) { this.lastManageSig = mSig; this.buildManage() }
    const wSig = this.worldSig(state)
    if (wSig !== this.lastWorldSig) { this.lastWorldSig = wSig; this.buildWorld() }
    const rSig = this.rivalsSig(state)
    if (rSig !== this.lastRivalsSig) { this.lastRivalsSig = rSig; this.buildRivals() }
    this.updateLive()
  }

  /* ── Aksiyonlar (tek delege dinleyici) ──────────────────────────────── */

  private navTo(tab: string, sub?: string): void {
    this.el.dispatchEvent(new CustomEvent('ref-nav', { bubbles: true, detail: sub ? { tab, sub } : { tab } }))
  }

  /** Shell sözleşmesi: alt sekmeyi aç ve başa kaydır ('manage' | 'city' | 'rivals'; bilinmeyen yok sayılır). */
  openSub(sub: string): void {
    const map: Record<string, string> = { manage: 'manage', city: 'world', rivals: 'rivals' }
    const id = map[sub]
    if (!id) return
    this.tabs.setActive(id)
    if (this.state) this.refresh(this.state)
    const toTop = () => { (this.el.closest<HTMLElement>('.ref-body') ?? this.el.parentElement)?.scrollTo({ top: 0 }) }
    toTop()
    requestAnimationFrame(toTop)
  }

  private confirmPurchase(name: string, cost: number, i0: number, icon: string): void {
    const s = this.state
    if (!s) return
    const dI = s.incomePerDay() - i0
    const text = dI > 0.5
      ? fmt('ref_empire_bought_income_fmt', { name, cost: fmtMoney(cost), amount: fmtMoney(Math.round(dI)) })
      : fmt('ref_empire_bought_fmt', { name, cost: fmtMoney(cost) })
    this.lastResult = { text: `${icon} ${text}`, until: Date.now() + 9000 }
    refToast(`${icon} ${text}`, 'ok')
  }

  private handleClick(e: Event): void {
    const target = e.target as HTMLElement
    const s = this.state

    const secBtn = target.closest<HTMLElement>('[data-sec-toggle]')
    if (secBtn) {
      const key = secBtn.dataset.secToggle!
      const wrap = secBtn.closest<HTMLElement>('.ref-emp-sec')
      if (wrap) {
        const open = !wrap.classList.contains('open')
        wrap.classList.toggle('open', open)
        secBtn.setAttribute('aria-expanded', String(open))
        this.secOpen.set(key, open)
      }
      return
    }
    const rvBtn = target.closest<HTMLElement>('[data-rival-toggle]')
    if (rvBtn) {
      const id = rvBtn.dataset.rivalToggle!
      const card = rvBtn.closest<HTMLElement>('.ref-rival-card')
      if (card) {
        const open = !card.classList.contains('open')
        card.classList.toggle('open', open)
        rvBtn.setAttribute('aria-expanded', String(open))
        this.rivalOpen.set(id, open)
      }
      return
    }
    const navBtn = target.closest<HTMLElement>('[data-nav]')
    if (navBtn) { this.navTo(navBtn.dataset.nav!, navBtn.dataset.navSub); return }
    if (!s) return

    const deptBtn = target.closest<HTMLButtonElement>('[data-upgrade-dept]')
    if (deptBtn && !deptBtn.disabled) {
      const id = deptBtn.dataset.upgradeDept as DepartmentId
      const def = DEPARTMENTS.find(d => d.id === id)
      const cost = s.departmentUpgradeCostFor(id)
      const i0 = s.incomePerDay()
      if (s.upgradeDepartment(id)) {
        this.confirmPurchase(`${def ? departmentName(def) : id} ${fmt('ref_empire_research_level_fmt', { level: s.departments[id], max: DEPARTMENT_MAX_LEVEL })}`, cost, i0, def?.emoji ?? '🏛️')
      } else {
        refToast(i18n.t('ref_empire_insufficient_funds'), 'err')
      }
      this.refresh(s)
      return
    }
    const resBtn = target.closest<HTMLButtonElement>('[data-buy-research]')
    if (resBtn && !resBtn.disabled) {
      const id = resBtn.dataset.buyResearch!
      const node = RESEARCH_NODES.find(n => n.id === id)
      const lvl0 = s.research[id] ?? 0
      const cost = node ? s.researchCostWithWeekly(researchCost(node, lvl0)) : 0
      const i0 = s.incomePerDay()
      if (s.buyResearch(id)) {
        this.confirmPurchase(`${node ? researchNodeName(node) : id} ${fmt('ref_empire_research_level_fmt', { level: s.research[id] ?? 1, max: node?.maxLevel ?? 1 })}`, cost, i0, '🔬')
      } else {
        refToast(i18n.t('ref_empire_insufficient_funds'), 'err')
      }
      this.refresh(s)
      return
    }
    const upgBtn = target.closest<HTMLButtonElement>('[data-buy-upgrade]')
    if (upgBtn && !upgBtn.disabled) {
      const id = upgBtn.dataset.buyUpgrade!
      const def = UPGRADES.find(u => u.id === id)
      const cost = def ? s.upgradeCostFor(def) : 0
      const i0 = s.incomePerDay()
      if (s.buyUpgrade(id)) {
        this.confirmPurchase(def ? upgradeName(def) : id, cost, i0, '⬆️')
      } else {
        refToast(i18n.t('ref_empire_insufficient_funds'), 'err')
      }
      this.refresh(s)
      return
    }

    const btn = target.closest<HTMLElement>('[data-action]')
    if (!btn) return
    if ((btn as HTMLButtonElement).disabled) return
    const action = btn.dataset.action ?? ''
    const sep = action.indexOf(':')
    const kind = sep === -1 ? action : action.slice(0, sep)
    const id = sep === -1 ? '' : action.slice(sep + 1)

    switch (kind) {
      case 'unlock_city': {
        const def = EXPANSION_CITIES.find(c => c.id === id)
        const ok = s.unlockCity(id as CityId)
        refToast(ok && def ? fmt('ref_empire_city_unlocked_fmt', { city: cityLabel(def.id), cost: fmtMoney(def.unlockCost) }) : i18n.t('ref_empire_city_failed'), ok ? 'ok' : 'err')
        break
      }
      case 'set_active': {
        const ok = s.setActiveCity(id as CityId)
        refToast(ok ? i18n.t('ref_empire_active_city_updated') : i18n.t('ref_empire_city_failed'), ok ? 'ok' : 'err')
        break
      }
      case 'torpil_hire': {
        const ok = s.hireTorpil(id as TorpilId)
        refToast(ok ? i18n.t('ref_empire_torpil_joined') : i18n.t('ref_empire_insufficient_funds'), ok ? 'ok' : 'err')
        break
      }
      case 'torpil_gift': {
        const ok = s.payTorpilGift(id as TorpilId)
        refToast(ok ? i18n.t('ref_empire_gift_given') : i18n.t('ref_empire_gift_failed'), ok ? 'ok' : 'err')
        break
      }
      case 'bribe': {
        const ok = s.useUndergroundAction('bribe')
        refToast(ok ? i18n.t('ref_empire_bribe_success') : i18n.t('ref_empire_bribe_failed'), ok ? 'ok' : 'err')
        break
      }
      case 'lawyer': {
        const ok = s.useUndergroundAction('lawyer')
        refToast(ok ? i18n.t('ref_empire_lawyer_hired') : i18n.t('ref_empire_lawyer_failed'), ok ? 'ok' : 'err')
        break
      }
      case 'rival_lobby': {
        const cost = this.lobbyCost(s)
        const ok = s.rivalLobby(id)
        refToast(ok ? fmt('ref_empire_spent_fmt', { msg: i18n.t('ref_empire_lobby_success'), cost: fmtMoney(Math.round(cost)) }) : i18n.t('ref_empire_lobby_failed'), ok ? 'ok' : 'err')
        break
      }
      case 'rival_coop': {
        const cost = this.coopCost(s)
        const ok = s.rivalCooperate(id)
        refToast(ok ? fmt('ref_empire_spent_fmt', { msg: i18n.t('ref_empire_cooperation_success'), cost: fmtMoney(Math.round(cost)) }) : i18n.t('ref_empire_cooperation_failed'), ok ? 'ok' : 'err')
        break
      }
      case 'rival_merge': {
        const rv = s.rivals.find(r => r.id === id)
        const cost = rv ? mergeRivalCost(rv) : 0
        const ok = s.rivalMerge(id)
        refToast(ok ? fmt('ref_empire_spent_fmt', { msg: i18n.t('ref_empire_rival_acquired'), cost: fmtMoney(cost) }) : i18n.t('ref_empire_acquisition_failed'), ok ? 'ok' : 'err')
        break
      }
      case 'rival_acquire': {
        const ok = s.acquireBankruptRival(id)
        refToast(ok ? i18n.t('ref_empire_bankrupt_rival_claimed') : i18n.t('ref_empire_insufficient_funds'), ok ? 'ok' : 'err')
        break
      }
      case 'offer_accept': {
        const ok = s.acceptRivalAllianceOffer()
        refToast(ok ? i18n.t('ref_empire_alliance_accepted') : i18n.t('ref_empire_offer_not_found'), ok ? 'ok' : 'err')
        break
      }
      case 'offer_decline': {
        s.declineRivalAlliance()
        refToast(i18n.t('ref_empire_offer_declined'), 'ok')
        break
      }
      case 'rival_event': {
        const [eventId, responseId] = id.split('@')
        if (eventId && responseId) {
          const m0 = s.money
          const r0 = s.reputation
          const ok = s.resolveRivalEvent(eventId, responseId)
          if (ok) {
            const dm = m0 - s.money
            const dr = s.reputation - r0
            refToast(fmt('ref_empire_ev_result_fmt', {
              cost: fmtMoney(Math.max(0, Math.round(dm))),
              rep: `${dr >= 0 ? '+' : '−'}${Math.abs(Math.round(dr * 10) / 10)}`,
            }), 'ok')
          } else {
            refToast(i18n.t('ref_action_failed'), 'err')
          }
        }
        break
      }
      default: return
    }
    this.refresh(s)
  }

  /* ── Bölüm iskeleti (aç/kapa + sayı) ───────────────────────────────── */

  private section(key: string, title: string, count: string, bodyHtml: string, dflt: boolean, hot = false): HTMLElement {
    const open = this.isOpen(key, dflt)
    const sec = document.createElement('div')
    sec.className = `ref-emp-sec${open ? ' open' : ''}${hot ? ' hot' : ''}`
    sec.innerHTML = `
      <button type="button" class="ref-emp-sec__hd" data-sec-toggle="${key}" aria-expanded="${open}">
        <span class="ref-emp-sec__title">${title}</span>
        <span class="ref-emp-sec__count">${count}</span>
        <span class="ref-emp-sec__chev" aria-hidden="true">▾</span>
      </button>
      <div class="ref-emp-sec__body">${bodyHtml}</div>`
    return sec
  }

  /* ── 🏗️ YÖNET ─────────────────────────────────────────────────────── */

  private collectRows(s: GameState): { depts: Row[]; res: Row[]; upg: Row[] } {
    const depts: Row[] = DEPARTMENTS.map((d) => {
      const level = s.departments[d.id] ?? 0
      const maxed = level >= DEPARTMENT_MAX_LEVEL
      const cost = departmentUpgradeCost(d.id, level)
      const row: Row = {
        kind: 'dept', id: d.id, icon: d.emoji, name: departmentName(d), fx: departmentBonus(d),
        cost, cur: 'm', level, max: DEPARTMENT_MAX_LEVEL, maxed, afford: !maxed && s.money >= cost,
        delta: 0, tapFrom: 0, tapTo: 0, payback: Infinity,
      }
      if (!maxed) {
        const m = this.measure(s, () => {
          const prev = s.departments[d.id]
          s.departments[d.id] = (prev ?? 0) + 1
          return () => { s.departments[d.id] = prev as number }
        })
        row.delta = m.dI; row.tapFrom = m.t0; row.tapTo = m.t1
        row.fx = this.fxText(row.fx, row)
      }
      return row
    })

    const res: Row[] = RESEARCH_NODES.map((n) => {
      const level = s.research[n.id] ?? 0
      const maxed = level >= n.maxLevel
      const cost = s.researchCostWithWeekly(researchCost(n, level))
      const prestige = n.currency === 'prestige'
      const unlocked = researchIsUnlocked(n.id, s.research)
      const row: Row = {
        kind: 'res', id: n.id, icon: '🔬', name: researchNodeName(n), fx: researchNodeDesc(n),
        cost, cur: prestige ? 'p' : 'm', level, max: n.maxLevel, maxed,
        afford: !maxed && unlocked && (prestige ? s.prestigePoints >= cost : s.money >= cost),
        delta: 0, tapFrom: 0, tapTo: 0, payback: Infinity,
      }
      if (!unlocked && !maxed) row.block = fmt('ref_empire_req_prereq_fmt', { name: researchPrereqName(n.id) ?? '?' })
      if (!maxed && unlocked) {
        const m = this.measure(s, () => {
          const prev = s.research[n.id]
          s.research[n.id] = level + 1
          return () => { if (prev === undefined) delete s.research[n.id]; else s.research[n.id] = prev }
        })
        row.delta = m.dI; row.tapFrom = m.t0; row.tapTo = m.t1
        row.fx = this.fxText(row.fx, row)
      }
      return row
    })

    const available = new Set(s.availableUpgrades().map(u => u.id))
    const upg: Row[] = UPGRADES.map((u: UpgradeDef) => {
      const owned = s.purchasedUpgrades.has(u.id)
      const cost = s.upgradeCostFor(u)
      const avail = available.has(u.id)
      const row: Row = {
        kind: 'upg', id: u.id, icon: '⬆️', name: upgradeName(u), fx: upgradeDesc(u),
        cost, cur: 'm', level: owned ? 1 : 0, max: 0, maxed: owned,
        afford: !owned && avail && s.money >= cost,
        delta: 0, tapFrom: 0, tapTo: 0, payback: Infinity,
      }
      if (!owned && !avail) {
        if (u.requiresUpgrade && !s.purchasedUpgrades.has(u.requiresUpgrade)) {
          const pre = UPGRADES.find(x => x.id === u.requiresUpgrade)
          row.block = fmt('ref_empire_req_prereq_fmt', { name: pre ? upgradeName(pre) : u.requiresUpgrade })
        } else if (u.requiresProducer && (s.producers[u.requiresProducer] ?? 0) <= 0) {
          const p = PRODUCERS.find(x => x.id === u.requiresProducer)
          row.block = fmt('ref_empire_req_producer_fmt', { name: p ? producerName(p) : u.requiresProducer })
        } else if (u.requiresTotalEarned != null) {
          row.block = fmt('ref_empire_req_earned_fmt', { amount: fmtMoney(u.requiresTotalEarned) })
          row.blockProg = { kind: 'e', need: u.requiresTotalEarned }
        }
      }
      if (!owned && avail) {
        const m = this.measure(s, () => {
          s.purchasedUpgrades.add(u.id)
          return () => { s.purchasedUpgrades.delete(u.id) }
        })
        row.delta = m.dI; row.tapFrom = m.t0; row.tapTo = m.t1
        row.fx = this.fxText(row.fx, row)
      }
      return row
    })

    for (const r of [...depts, ...res, ...upg]) {
      r.payback = r.delta > 0.5 && r.cur === 'm' ? r.cost / r.delta : Infinity
    }
    return { depts, res, upg }
  }

  private static sortRows(rows: Row[]): Row[] {
    const grp = (r: Row) => (r.maxed ? 4 : r.block ? 3 : r.afford ? 0 : 2)
    return [...rows].sort((a, b) => {
      const ga = grp(a); const gb = grp(b)
      if (ga !== gb) return ga - gb
      if (ga === 0) {
        if (a.payback !== b.payback) return a.payback - b.payback
      }
      return a.cost - b.cost
    })
  }

  private rowHtml(r: Row): string {
    const attr = r.kind === 'dept' ? `data-upgrade-dept="${r.id}"` : r.kind === 'res' ? `data-buy-research="${r.id}"` : `data-buy-upgrade="${r.id}"`
    const costTxt = r.cur === 'p' ? `${r.cost} ⭐` : fmtMoney(r.cost)
    const lvl = r.max > 0 ? `<small>${fmt('ref_empire_research_level_fmt', { level: r.level, max: r.max })}</small>` : ''
    const pips = r.max > 0 && r.max <= 10
      ? `<span class="ref-emp-pips" aria-hidden="true">${Array.from({ length: r.max }, (_, i) => `<i class="${i < r.level ? 'on' : ''}"></i>`).join('')}</span>` : ''
    let right: string
    let below = ''
    let cls: string
    if (r.maxed) {
      cls = 'is-max'
      right = `<span class="ref-emp-tag max">${r.kind === 'upg' ? i18n.t('ref_empire_upgrade_owned') : i18n.t('ref_empire_dept_badge_max')}</span>`
    } else if (r.block) {
      cls = 'is-blocked'
      right = `<span class="ref-emp-tag lock">🔒</span>`
      below = `<div class="ref-emp-block">${r.block}</div>${r.blockProg ? this.progHtml(r.blockProg.kind, r.blockProg.need) : ''}`
    } else if (r.afford) {
      cls = 'is-buy'
      right = `<button type="button" class="ref-emp-buy" ${attr}>${costTxt}</button>`
      if (r.payback < Infinity) below = `<div class="ref-emp-payback">${this.paybackText(r.payback)}</div>`
    } else {
      cls = 'is-wait'
      right = `<button type="button" class="ref-emp-buy" ${attr} disabled aria-label="${i18n.t('ref_empire_insufficient_funds')}">🔒 ${costTxt}</button>`
      below = this.progHtml(r.cur === 'p' ? 'p' : 'm', r.cost)
    }
    return `
      <div class="ref-emp-row ${cls}">
        <div class="ref-emp-row__ico">${r.icon}</div>
        <div class="ref-emp-row__main">
          <div class="ref-emp-row__name">${r.name} ${lvl}${pips}</div>
          <div class="ref-emp-row__fx">${r.fx}</div>
          ${below}
        </div>
        <div class="ref-emp-row__act">${right}</div>
      </div>`
  }

  private rowsBody(rows: Row[], hideMaxedRows: boolean): string {
    const sorted = RefEmpirePage.sortRows(rows)
    const maxed = sorted.filter(r => r.maxed)
    const rest = sorted.filter(r => !r.maxed)
    let html = rest.map(r => this.rowHtml(r)).join('')
    if (maxed.length) {
      html += hideMaxedRows
        ? `<div class="ref-emp-done">✓ ${fmt('ref_empire_sec_maxed_fmt', { n: maxed.length })}</div>`
        : maxed.map(r => this.rowHtml(r)).join('')
    }
    return html
  }

  private buildManage(): void {
    const wrap = this.tabs.section('manage')
    wrap.innerHTML = ''
    const s = this.state
    if (!s) { wrap.appendChild(demoBanner(i18n.t('ref_empire_rnd_preview_note'))); return }

    const { depts, res, upg } = this.collectRows(s)
    const income = s.incomePerDay()

    // ── Son satın alma onayı ──
    if (this.lastResult && Date.now() < this.lastResult.until) {
      const b = document.createElement('div')
      b.className = 'ref-emp-result'
      b.setAttribute('role', 'status')
      b.textContent = this.lastResult.text
      wrap.appendChild(b)
    }

    // ── Sıradaki öneri / hedef ──
    wrap.appendChild(this.buildRecommendation(s, [...depts, ...res, ...upg], income))

    // ── Özet satırı (tek satır) ──
    const firmCount = Object.values(s.producers).filter(c => c > 0).length
    const deptCount = DEPARTMENTS.filter(d => (s.departments[d.id] ?? 0) > 0).length
    const sum = document.createElement('div')
    sum.className = 'ref-emp-chips'
    sum.innerHTML = `
      <span>💰 <b>${fmtMoney(Math.round(income))}</b>${i18n.t('ref_empire_per_day_suffix')}</span>
      <span>🏢 <b>${firmCount}</b></span>
      <span>🏛️ <b>${deptCount}/${DEPARTMENTS.length}</b></span>
      <span>🏙️ <b>${s.cities.unlocked.length}/${EXPANSION_CITIES.length}</b></span>`
    wrap.appendChild(sum)

    // ── Departmanlar ──
    const buyableD = depts.filter(r => r.afford).length
    wrap.appendChild(this.section('dept', i18n.t('ref_empire_departments_title'),
      buyableD > 0 ? fmt('ref_empire_sec_affordable_fmt', { n: buyableD, total: depts.length }) : `${depts.length}`,
      this.rowsBody(depts, false), true, buyableD > 0))

    // ── Ar-Ge ──
    const buyableR = res.filter(r => r.afford).length
    wrap.appendChild(this.section('res', i18n.t('ref_empire_research_tree_title'),
      buyableR > 0 ? fmt('ref_empire_sec_affordable_fmt', { n: buyableR, total: res.length }) : `${res.length}`,
      this.rowsBody(res, false), buyableR > 0, buyableR > 0))

    // ── Yükseltmeler ──
    const buyableU = upg.filter(r => r.afford).length
    wrap.appendChild(this.section('upg', i18n.t('ref_empire_upgrades_title'),
      buyableU > 0 ? fmt('ref_empire_sec_affordable_fmt', { n: buyableU, total: upg.length }) : `${upg.length}`,
      this.rowsBody(upg, true), buyableU > 0, buyableU > 0))

    // ── Yatırımlar (Firmalar sayfasındaki "İmparatorluk yatırımları"na yönlendirir) ──
    wrap.appendChild(this.buildInvestments(s))
  }

  private buildRecommendation(s: GameState, rows: Row[], income: number): HTMLElement {
    const card = document.createElement('div')
    card.className = 'ref-emp-rec'
    const live = rows.filter(r => !r.maxed && !r.block && r.cur === 'm')
    const pickable = live.filter(r => r.afford && r.delta > 0.5)
    pickable.sort((a, b) => a.payback - b.payback)
    const best = pickable[0]

    if (best) {
      const attr = best.kind === 'dept' ? `data-upgrade-dept="${best.id}"` : best.kind === 'res' ? `data-buy-research="${best.id}"` : `data-buy-upgrade="${best.id}"`
      card.classList.add('buy')
      card.innerHTML = `
        <div class="ref-emp-rec__tag">⭐ ${i18n.t('ref_empire_next_pick_title')}</div>
        <div class="ref-emp-rec__name">${best.icon} ${best.name}</div>
        <div class="ref-emp-rec__fx">${best.fx}</div>
        <div class="ref-emp-rec__meta">${this.paybackText(best.payback)}</div>
        <button type="button" class="ref-emp-buy ref-emp-buy--lg" ${attr}>${i18n.t('ref_empire_buy_now')} · ${fmtMoney(best.cost)}</button>`
      return card
    }
    // Karşılanabilir bir öneri yok → en yakın hedef (gelir artıran, en erken alınabilir)
    const goals = live.filter(r => !r.afford && r.delta > 0.5).sort((a, b) => a.cost - b.cost)
    const goal = goals[0]
    if (goal && income > 0) {
      card.classList.add('goal')
      card.innerHTML = `
        <div class="ref-emp-rec__tag">🎯 ${i18n.t('ref_empire_next_goal_title')}</div>
        <div class="ref-emp-rec__name">${goal.icon} ${goal.name}</div>
        <div class="ref-emp-rec__fx">${goal.fx}</div>
        ${this.progHtml('m', goal.cost)}`
      return card
    }
    // Hiç gelir yok: yeni oyuncu — gelir kaynağına yönlendir
    const hasJob = s.career.jobId != null || s.career.isEntrepreneur
    card.classList.add('start')
    card.innerHTML = `
      <div class="ref-emp-rec__tag">🎯 ${i18n.t('ref_empire_next_goal_title')}</div>
      <div class="ref-emp-rec__name">${i18n.t(hasJob ? 'ref_empire_goal_firms_title' : 'ref_empire_goal_job_title')}</div>
      <div class="ref-emp-rec__fx">${i18n.t('ref_empire_no_income_goal')}</div>
      <button type="button" class="ref-emp-buy ref-emp-buy--lg" data-nav="${hasJob ? 'firms' : 'career'}">${i18n.t(hasJob ? 'ref_empire_go_firms' : 'ref_empire_go_career')}</button>`
    return card
  }

  private buildInvestments(s: GameState): HTMLElement {
    const owned = (pred: (p: typeof PRODUCERS[number]) => boolean) => PRODUCERS.filter(p => pred(p) && (s.producers[p.id] ?? 0) > 0)
    const sportOwned    = owned(p => p.category === 'sport')
    const politicsOwned = owned(p => p.category === 'politics')
    const darkOwned     = owned(p => p.category === 'dark' || !!p.illegal)
    const luxOwned      = owned(p => p.category === 'luxury')
    const sciOwned      = owned(p => p.category === 'science')
    const finOwned      = owned(p => p.category === 'finance')
    const cats = [
      { icon: '⚽', name: i18n.t('ref_empire_cat_football'),    owned: sportOwned },
      { icon: '🏛️', name: i18n.t('ref_empire_cat_politics'),    owned: politicsOwned },
      { icon: '🔥', name: i18n.t('ref_empire_cat_underground'), owned: darkOwned },
      { icon: '💎', name: i18n.t('ref_empire_cat_luxury'),      owned: luxOwned },
      { icon: '🔬', name: i18n.t('ref_empire_cat_science'),     owned: sciOwned },
      { icon: '📊', name: i18n.t('ref_empire_cat_finance'),     owned: finOwned },
    ]
    const active = cats.filter(c => c.owned.length > 0)
    let body = ''
    if (active.length === 0) {
      body = `<div class="ref-emp-empty">
        <div class="ref-emp-empty__txt">${i18n.t('ref_empire_invest_empty_cta')}</div>
        <button type="button" class="ref-emp-buy ref-emp-buy--lg" data-nav="firms" data-nav-sub="empire">${i18n.t('ref_empire_invest_go')}</button>
      </div>`
    } else {
      body = `<div class="ref-empire-cat-grid">${active.map(c => {
        const income = Math.round(c.owned.reduce((sum, p) => sum + s.producerIncome(p), 0))
        return `<div class="ref-empire-cat-card">
          <span class="ref-empire-cat-card__ico">${c.icon}</span>
          <div class="ref-empire-cat-card__name">${c.name}</div>
          <div class="ref-empire-cat-card__meta">${c.owned.length} ${i18n.t('ref_empire_assets_label')} · ${fmtMoney(income)}${i18n.t('ref_empire_per_day_suffix')}</div>
        </div>`
      }).join('')}</div>`
      if (politicsOwned.length > 0) {
        body += `<div class="ref-politics-card">
          <div class="ref-politics-card__level"><span>🏛️</span><b>${politicsLevelLabel(s.empire.politics.level)}</b></div>
          <div class="ref-politics-card__offices">${politicsOwned.map(p => `<span class="ref-politics-tag">${p.emoji} ${producerName(p)} (${s.producers[p.id]})</span>`).join('')}</div>
        </div>`
      }
      if (darkOwned.length > 0) {
        const heat = Math.round(s.illegalHeat * 100)
        const heatFill = heat < 30 ? 'high' : heat < 60 ? 'medium' : 'low'
        body += `<div class="ref-dark-card">
          <div class="ref-dark-card__row"><span>${i18n.t('ref_empire_police_heat_label')}</span><span>${heat}%</span></div>
          <div class="ref-perf-track"><div class="ref-perf-fill ${heatFill}" style="width:${heat}%"></div></div>
          <div class="ref-dark-card__ops">${darkOwned.map(p => `<span class="ref-dark-tag">${p.emoji} ${producerName(p)} (${s.producers[p.id]})</span>`).join('')}</div>
        </div>`
      }
      if (active.length < cats.length) {
        body += `<button type="button" class="ref-emp-link" data-nav="firms" data-nav-sub="empire">${i18n.t('ref_empire_invest_more_cta')} →</button>`
      }
    }
    return this.section('inv', i18n.t('ref_empire_investments_title'), `${active.length}/${cats.length}`, body, active.length > 0)
  }

  /* ── 🏙️ ŞEHİR ──────────────────────────────────────────────────────── */

  private gainChips(c: CityDef): string {
    if (!c.categoryBonuses) return `<span class="ref-city-bonus-chip">${i18n.t('ref_empire_city_no_bonuses_label')}</span>`
    return Object.entries(c.categoryBonuses).map(([cat, val]) =>
      `<span class="ref-city-bonus-chip">+%${Math.round(val * 100)} ${categoryLabel(cat)}</span>`).join('')
  }

  private cityReqs(c: CityDef, s: GameState): string {
    const reqRow = (label: string, kind: PogKind, need: number) =>
      `<div class="ref-emp-req"><span class="ref-emp-req__lbl">${label}</span>${this.progHtml(kind, need)}</div>`
    let html = reqRow(i18n.t('ref_empire_city_req_cost'), 'm', c.unlockCost)
    html += reqRow(i18n.t('ref_empire_city_kpi_reputation'), 'r', c.repReq)
    if (c.ipoReq > 0) html += reqRow(i18n.t('ref_empire_city_req_ipo'), 'i', c.ipoReq)
    void s
    return html
  }

  private missingList(c: CityDef, s: GameState): string {
    const parts: string[] = []
    if (s.money < c.unlockCost) parts.push(fmtMoney(Math.ceil(c.unlockCost - s.money)))
    if (s.reputation < c.repReq) parts.push(`${Math.ceil(c.repReq - s.reputation)} ${i18n.t('ref_empire_city_kpi_reputation')}`)
    if (s.ipoCount < c.ipoReq) parts.push(`${i18n.t('ref_empire_city_req_ipo')} ${c.ipoReq}`)
    return parts.join(' · ')
  }

  private unlockBtn(c: CityDef, s: GameState): string {
    const ok = canUnlockCity(c.id, s.cities, s.money, s.reputation, s.ipoCount).ok
    return `<button class="ref-city-mgmt-btn${ok ? ' ref-city-mgmt-btn--unlock' : ' ref-city-mgmt-btn--off'}" type="button"
        data-action="unlock_city:${c.id}" ${ok ? '' : 'disabled'}>${fmt('ref_empire_city_unlock_button_fmt', { cost: fmtMoney(c.unlockCost) })}</button>
      ${ok ? '' : `<div class="ref-emp-missing">${fmt('ref_empire_city_unlock_blocked_fmt', { list: this.missingList(c, s) })}</div>`}`
  }

  private buildWorld(): void {
    const wrap = this.tabs.section('world')
    wrap.innerHTML = ''
    const s = this.state
    if (!s) { wrap.appendChild(demoBanner(i18n.t('ref_empire_demo_city_panel'))); return }

    const unlocked = s.cities.unlocked
    const activeCity = s.cities.activeCity
    const next = EXPANSION_CITIES.find(c => !unlocked.includes(c.id))

    // ── Yolculuk ──
    wrap.appendChild(sectionTitle(i18n.t('ref_empire_city_journey_title'), fmt('ref_empire_city_journey_subtitle_fmt', { count: String(unlocked.length) })))
    const journey = document.createElement('div')
    journey.className = 'ref-cities-journey'
    journey.innerHTML = `<div class="ref-cities-journey__inner">${
      EXPANSION_CITIES.map((c, i) => {
        const isUnlocked = unlocked.includes(c.id)
        const isNext = next?.id === c.id
        const isLast = i === EXPANSION_CITIES.length - 1
        return `
          <div class="ref-journey-stop${isUnlocked ? ' ref-journey-stop--unlocked' : ''}${isNext ? ' ref-journey-stop--next' : ''}">
            <div class="ref-journey-node">${isUnlocked ? c.emoji : isNext ? '🎯' : '🔒'}</div>
            <div class="ref-journey-label">${cityLabel(c.id)}</div>
          </div>
          ${!isLast ? `<div class="ref-journey-connector${isUnlocked ? ' on' : ''}"></div>` : ''}`
      }).join('')
    }</div>`
    wrap.appendChild(journey)

    // ── Sıradaki şehir ──
    const nextCard = document.createElement('div')
    nextCard.className = 'ref-emp-nextcity'
    if (next) {
      nextCard.innerHTML = `
        <div class="ref-emp-rec__tag">🎯 ${i18n.t('ref_empire_city_next_title')}</div>
        <div class="ref-emp-nextcity__head"><span class="ref-emp-nextcity__emoji">${next.emoji}</span><b>${cityLabel(next.id)}</b></div>
        <div class="ref-emp-nextcity__gain"><span>${i18n.t('ref_empire_city_gain_title')}</span>${this.gainChips(next)}</div>
        <div class="ref-emp-nextcity__reqs">${this.cityReqs(next, s)}</div>
        ${this.unlockBtn(next, s)}`
    } else {
      nextCard.classList.add('done')
      nextCard.innerHTML = `<div class="ref-emp-nextcity__head"><span class="ref-emp-nextcity__emoji">🏆</span><b>${i18n.t('ref_empire_city_all_done')}</b></div>`
    }
    wrap.appendChild(nextCard)

    // ── Açık şehirler + aktif şehir ──
    wrap.appendChild(sectionTitle(i18n.t('ref_empire_city_mgmt_title'), fmt('ref_empire_city_mgmt_subtitle_fmt', { city: cityLabel(activeCity) })))
    const note = document.createElement('div')
    note.className = 'ref-emp-note'
    const financeBonus = Math.round(cityProducerBonus(s.cities, 'finance') * 100)
    note.textContent = i18n.t('ref_empire_city_active_explain') + (financeBonus > 0 ? ` (${i18n.t('ref_empire_city_kpi_finance_bonus')} +%${financeBonus})` : '')
    wrap.appendChild(note)
    const mgmt = document.createElement('div')
    mgmt.className = 'ref-city-mgmt-list'
    mgmt.innerHTML = EXPANSION_CITIES.filter(c => unlocked.includes(c.id)).map(c => {
      const isActive = c.id === activeCity
      return `
        <div class="ref-city-mgmt-card ref-city-mgmt-card--unlocked${isActive ? ' is-active' : ''}">
          <div class="ref-city-mgmt-card__head">
            <span class="ref-city-mgmt-card__emoji">${c.emoji}</span>
            <div class="ref-city-mgmt-card__info">
              <div class="ref-city-mgmt-card__name">${cityLabel(c.id)}</div>
              <div class="ref-city-mgmt-card__bonuses">${this.gainChips(c)}</div>
            </div>
            ${isActive
              ? `<span class="ref-city-active-badge">${i18n.t('ref_empire_city_active_badge')}</span>`
              : `<button class="ref-city-mgmt-btn" type="button" data-action="set_active:${c.id}">${i18n.t('ref_empire_city_set_active_button')}</button>`}
          </div>
        </div>`
    }).join('')
    wrap.appendChild(mgmt)

    // ── Diğer kilitli şehirler ──
    const others = EXPANSION_CITIES.filter(c => !unlocked.includes(c.id) && c.id !== next?.id)
    if (others.length > 0) {
      const body = others.map(c => `
        <div class="ref-city-mgmt-card ref-city-mgmt-card--locked">
          <div class="ref-city-mgmt-card__head">
            <span class="ref-city-mgmt-card__emoji">🔒</span>
            <div class="ref-city-mgmt-card__info">
              <div class="ref-city-mgmt-card__name">${cityLabel(c.id)}</div>
              <div class="ref-city-mgmt-card__bonuses">${this.gainChips(c)}</div>
            </div>
          </div>
          <div class="ref-emp-nextcity__reqs">${this.cityReqs(c, s)}</div>
          ${this.unlockBtn(c, s)}
        </div>`).join('')
      wrap.appendChild(this.section('others', i18n.t('ref_empire_city_other_title'), `${others.length}`, `<div class="ref-city-mgmt-list">${body}</div>`, false))
    }

    // ── Bölgesel bonuslar ──
    const regionalCities = EXPANSION_CITIES.filter(c => c.categoryBonuses)
    const regional = regionalCities.map(c => {
      const isOwned = unlocked.includes(c.id)
      return `
        <div class="ref-city-bonus-row${isOwned ? ' ref-city-bonus-row--owned' : ''}">
          <span class="ref-city-bonus-row__ico">${c.emoji}</span>
          <div class="ref-city-bonus-row__info">
            <span class="ref-city-bonus-row__city">${cityLabel(c.id)}</span>
          </div>
          <span class="ref-city-bonus-row__val">${this.gainChips(c)}</span>
        </div>`
    }).join('')
    wrap.appendChild(this.section('regional', i18n.t('ref_empire_regional_bonuses_title'), `${regionalCities.length}`, `<div class="ref-city-bonus-table">${regional}</div>`, false))

    // ── Torpil Ağı ──
    const torpil = TORPIL_CONTACTS.map(def => {
      const st = s.torpil.find(t => t.id === def.id)
      const active = !!st?.active
      const giftDue = !!st?.giftDue
      let right: string
      if (!active) {
        right = s.money >= def.hireCost
          ? `<button class="ref-world-btn" type="button" data-action="torpil_hire:${def.id}">${fmt('ref_empire_torpil_meet_fmt', { cost: fmtMoney(def.hireCost) })}</button>`
          : `<span class="ref-world-city-row__reason">🔒 ${fmtMoney(def.hireCost)}</span>`
      } else if (giftDue) {
        right = `<button class="ref-world-btn warn" type="button" data-action="torpil_gift:${def.id}">${fmt('ref_empire_torpil_gift_fmt', { cost: fmtMoney(def.giftCost) })}</button>`
      } else {
        right = `<span class="ref-torpil-ok">${i18n.t('ref_empire_torpil_active_label')}</span>`
      }
      return `
        <div class="ref-torpil-row ${active ? 'active' : ''} ${giftDue ? 'gift-due' : ''}">
          <span class="ref-torpil-row__ico">${def.emoji}</span>
          <div class="ref-torpil-row__main">
            <div class="ref-torpil-row__name">${torpilName(def)} <small>· ${torpilRole(def)}</small></div>
            <div class="ref-torpil-row__desc">${torpilDesc(def)}</div>
          </div>
          ${right}
        </div>`
    }).join('')
    const activeTorpil = s.torpil.filter(t => t.active).length
    wrap.appendChild(this.section('torpil', i18n.t('ref_empire_torpil_section_title'), `${activeTorpil}/${TORPIL_CONTACTS.length}`, `<div class="ref-torpil-panel">${torpil}</div>`, false))

    // ── Rüşvet & Koruma ──
    const heat = Math.round(s.illegalHeat * 100)
    const bribeCooldown = s.undergroundCooldownRemaining('bribe') > 0
    const lawyerCooldown = s.undergroundCooldownRemaining('lawyer') > 0
    const bribeCost = Math.floor(s.money * 0.05)
    const rushvet = `
      <div class="ref-rushvet-panel">
        <div class="ref-dark-card__row"><span>${i18n.t('ref_empire_police_heat_label')}</span><span>${heat}%</span></div>
        <div class="ref-perf-track"><div class="ref-perf-fill ${heat < 30 ? 'high' : heat < 60 ? 'medium' : 'low'}" style="width:${heat}%"></div></div>
        <div class="ref-rushvet-actions">
          <button class="ref-world-btn danger" type="button" data-action="bribe" ${bribeCooldown || bribeCost <= 0 ? 'disabled' : ''}>
            ${fmt('ref_empire_bribe_button_fmt', { cost: bribeCost > 0 ? fmtMoney(bribeCost) : '—' })}${bribeCooldown ? ` (${i18n.t('ref_empire_action_cooldown_label')})` : ''}
          </button>
          <button class="ref-world-btn" type="button" data-action="lawyer" ${lawyerCooldown ? 'disabled' : ''}>
            ${fmt('ref_empire_lawyer_button_fmt', { cost: fmtMoney(Math.round(s.incomePerDay() * 0.5)) })}${lawyerCooldown ? ` (${i18n.t('ref_empire_action_cooldown_label')})` : ''}
          </button>
        </div>
        <div class="ref-rushvet-note">${i18n.t('ref_empire_bribe_note')}</div>
      </div>`
    wrap.appendChild(this.section('bribe', i18n.t('ref_empire_bribe_section_title'), `${heat}%`, rushvet, false))
  }

  /* ── ⚔️ RAKİPLER ──────────────────────────────────────────────────── */

  private lobbyCost(s: GameState): number { return s.rivalLobbyCost() }

  private coopCost(s: GameState): number { return s.rivalCooperateCost() }

  /** Rakip saldırı olaylarının gerçek kapısı (firma sayısı + günlük gelir) — canlı ilerlemeyle. */
  private gateHtml(s: GameState): string {
    if (s.rivalEventsUnlocked()) return ''
    const row = (label: string, kind: PogKind, need: number) =>
      `<div class="ref-emp-req"><span class="ref-emp-req__lbl">${label}</span>${this.progHtml(kind, need)}</div>`
    return `<div class="ref-emp-gate">
      <div class="ref-emp-rec__tag">🛡️ ${i18n.t('ref_empire_rivals_gate_title')}</div>
      <div class="ref-emp-meta">${fmt('ref_empire_rivals_gate_desc', { firms: RIVAL_EVENT_MIN_FIRMS, income: fmtMoney(RIVAL_EVENT_MIN_INCOME_PER_DAY) })}</div>
      <div class="ref-emp-nextcity__reqs">${row(i18n.t('ref_empire_gate_firms'), 'f', RIVAL_EVENT_MIN_FIRMS)}${row(i18n.t('ref_empire_gate_income'), 'n', RIVAL_EVENT_MIN_INCOME_PER_DAY)}</div>
    </div>`
  }

  private missing(s: GameState, cost: number): string {
    return fmt('ref_empire_missing_fmt', { amount: fmtMoney(Math.ceil(cost - s.money)) })
  }

  private eventHtml(s: GameState, ev: RivalEvent): string {
    const red = guvenlikRivalReduction(s.departments['guvenlik'] ?? 0)
    const dmg: string[] = []
    if (ev.reputationDamage > 0) dmg.push(`${i18n.t('ref_empire_city_kpi_reputation')} −${Math.round(ev.reputationDamage * (1 - red) * 10) / 10}`)
    if (ev.moneyDamage > 0) dmg.push(`${i18n.t('ref_empire_city_req_cost')} −${fmtMoney(Math.floor(ev.moneyDamage * (1 - red)))}`)
    const responses = ev.responses.map(r => {
      const can = r.cost <= 0 || s.money >= r.cost
      const bits: string[] = []
      bits.push(r.cost > 0 ? fmt('ref_empire_ev_cost_fmt', { cost: fmtMoney(r.cost) }) : i18n.t('ref_empire_ev_free'))
      if (r.reputationDelta !== 0) bits.push(`${i18n.t('ref_empire_city_kpi_reputation')} ${r.reputationDelta > 0 ? '+' : '−'}${Math.abs(r.reputationDelta)}`)
      if (r.id === 'buy_out') bits.push(i18n.t('ref_empire_ev_resp_buy_out'))
      else if (r.id === 'alliance') bits.push(i18n.t('ref_empire_ev_resp_alliance'))
      else if (r.id === 'price_war' || r.id === 'legal') bits.push(i18n.t('ref_empire_ev_resp_hit'))
      return `
        <div class="ref-emp-resp${can ? '' : ' off'}">
          <button class="ref-world-btn" type="button" data-action="rival_event:${ev.id}@${r.id}" ${can ? '' : 'disabled'}>${r.emoji} ${r.label}</button>
          <div class="ref-emp-resp__txt">${bits.join(' · ')}${can ? '' : `<br><b>${this.missing(s, r.cost)}</b>`}</div>
        </div>`
    }).join('')
    return `
      <div class="ref-rival-offer-banner attack">
        <div class="ref-rival-offer-banner__head">⚔️ ${ev.headline}</div>
        <div class="ref-emp-cd" data-exp-day="${ev.expiresAtDay}"></div>
        <div class="ref-rival-offer-banner__msg">${ev.description}</div>
        ${dmg.length ? `<div class="ref-emp-damage">${i18n.t('ref_empire_ev_damage_title')}: ${dmg.join(' · ')}</div>` : ''}
        <div class="ref-emp-resps">${responses}</div>
      </div>`
  }

  private rivalCard(s: GameState, rival: RivalFamilyState, playerNW: number, lobby: number, coop: number, count: number): string {
    const def = RIVAL_FAMILY_DEFS.find(d => d.id === rival.id)
    const att = rival.attitude
    const attPct = Math.max(0, Math.min(100, Math.round((att + 100) / 2)))
    const ahead = rival.netWorth > playerNW
    const gone = rival.relation === 'merged' || rival.relation === 'bankrupt'
    const hostile = !gone && att < 0
    const open = this.rivalOpen.get(rival.id) ?? (!gone && (hostile || count <= 2))
    const globalLobby = hasMechanic(s.victoryMechanics, 'global_lobby')

    const head = `
      <button type="button" class="ref-rival-card__head" data-rival-toggle="${rival.id}" aria-expanded="${open}">
        <span class="ref-rival-card__emoji">${rival.emoji}</span>
        <div class="ref-rival-card__info">
          <div class="ref-rival-card__name">${def ? rivalFamilyName(def) : rival.name}</div>
          <div class="ref-rival-card__meta">${gone ? (rival.relation === 'merged' ? i18n.t('rival_card_acquired') : i18n.t('rival_card_bankrupt')) : `${attitudeLabel(att)} · ${hostile ? i18n.t('ref_empire_rel_attack_risk') : i18n.t('ref_empire_rel_no_attack')}`}</div>
        </div>
        <div class="ref-rival-card__worth ${ahead && !gone ? 'ahead' : ''}">
          ${fmtMoney(Math.round(rival.netWorth))}
          <small>${gone ? '' : ahead ? i18n.t('rival_ahead') : i18n.t('rival_behind')}</small>
        </div>
      </button>`

    let body = ''
    if (rival.relation === 'bankrupt') {
      const acquireCost = s.bankruptRivalAcquireCost(rival.id)
      const can = s.canAcquireBankruptRival(rival.id)
      body = `<div class="ref-emp-act">
        <button class="ref-world-btn sm acquire" type="button" data-action="rival_acquire:${rival.id}" ${can ? '' : 'disabled'}>${can ? fmt('rival_action_acquire', { cost: fmtMoney(acquireCost) }) : fmt('rival_action_no_funds', { cost: fmtMoney(acquireCost) })}</button>
        <div class="ref-emp-act__txt">${can ? '' : this.missing(s, acquireCost)}</div></div>`
    } else if (!gone) {
      const lobbySim = { ...rival }; lobbyAgainstRival(lobbySim, lobby, globalLobby)
      const coopSim = { ...rival }; cooperateWithRival(coopSim)
      const mergeCost = mergeRivalCost(rival)
      const act = (action: string, cls: string, label: string, cost: number, desc: string) => {
        const can = s.money >= cost
        return `<div class="ref-emp-act${can ? '' : ' off'}">
          <button class="ref-world-btn sm ${cls}" type="button" data-action="${action}:${rival.id}" ${can ? '' : 'disabled'}>${label}</button>
          <div class="ref-emp-act__txt">${desc}${can ? '' : `<br><b>${this.missing(s, cost)}</b>`}</div></div>`
      }
      body = `
        <div class="ref-rival-relation">
          <span class="ref-rival-relation__lbl">${attitudeLabel(att)}</span>
          <div class="ref-perf-track sm"><div class="ref-perf-fill ${att >= 20 ? 'high' : att >= -20 ? 'medium' : 'low'}" style="width:${attPct}%"></div></div>
        </div>
        <div class="ref-emp-meta">${def ? `${rivalStageLabel(def)} · ${rivalPersonalityLabel(def)}` : ''}</div>
        ${act('rival_lobby', 'danger', fmt('rival_action_lobby', { cost: fmtMoney(Math.round(lobby)) }), lobby,
          fmt('ref_empire_act_lobby_fmt', { from: fmtMoney(Math.round(rival.netWorth)), to: fmtMoney(Math.round(lobbySim.netWorth)), att: attitudeLabel(lobbySim.attitude) }))}
        ${act('rival_coop', '', fmt('rival_action_cooperate', { cost: fmtMoney(Math.round(coop)) }), coop,
          fmt('ref_empire_act_coop_fmt', { att: attitudeLabel(coopSim.attitude) }) + (coopSim.relation === 'allied' && rival.relation !== 'allied' ? ` ${i18n.t('ref_empire_act_coop_ally')}` : ''))}
        ${act('rival_merge', 'gold', fmt('rival_action_buy', { cost: fmtMoney(mergeCost) }), mergeCost, i18n.t('ref_empire_act_buy_desc'))}`
    }
    return `<div class="ref-rival-card ${gone ? 'gone' : ''} ${rival.relation}${open ? ' open' : ''}">${head}<div class="ref-rival-card__body">${body}</div></div>`
  }

  private buildRivals(): void {
    const wrap = this.tabs.section('rivals')
    wrap.innerHTML = ''
    const s = this.state
    if (!s) { wrap.appendChild(demoBanner(i18n.t('ref_empire_demo_rivals_panel'))); return }

    // ── Bekleyen ittifak teklifi (üstte, sayaçla) ──
    if (s.pendingRivalOffer) {
      const offer = s.pendingRivalOffer
      const banner = document.createElement('div')
      banner.className = 'ref-rival-offer-banner'
      banner.innerHTML = `
        <div class="ref-rival-offer-banner__head">🤝 ${offer.rivalName} — ${i18n.t('rival_offer_title')}</div>
        <div class="ref-emp-cd" data-exp-at="${offer.expiresAt}" data-fmt="offer"></div>
        <div class="ref-rival-offer-banner__msg">${offer.message}</div>
        <div class="ref-rival-offer-banner__actions">
          <button class="ref-world-btn" type="button" data-action="offer_accept">${i18n.t('rival_offer_accept')}</button>
          <button class="ref-world-btn danger" type="button" data-action="offer_decline">${i18n.t('rival_offer_decline')}</button>
        </div>`
      wrap.appendChild(banner)
    }

    // ── Bekleyen rakip olayları ──
    for (const ev of s.activeRivalEvents) {
      const holder = document.createElement('div')
      holder.innerHTML = this.eventHtml(s, ev)
      wrap.appendChild(holder.firstElementChild!)
    }

    // ── Rakip aileler ──
    const activeRivals = s.rivals.filter(r => isRivalUnlocked(r.id, s.totalEarned))
    wrap.appendChild(sectionTitle(i18n.t('ref_empire_rival_families'), `${activeRivals.length} ${i18n.t('ref_empire_rival_active_suffix')}`))
    const nextDef = nextLockedRivalDef(s.totalEarned)

    if (activeRivals.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'ref-empire-empty-state'
      empty.innerHTML = `
        <div class="ref-empire-empty-state__ico">⚔️</div>
        <div class="ref-empire-empty-state__title">${i18n.t('ref_empire_rivals_locked_title')}</div>
        <div class="ref-empire-empty-state__desc">${i18n.t('ref_empire_rivals_locked_desc')}</div>
        ${this.gateHtml(s)}
        ${nextDef ? `<div class="ref-emp-req ref-emp-req--stack"><span class="ref-emp-req__lbl">${rivalFamilyName(nextDef)} · ${fmt('ref_empire_rivals_progress_lbl', { goal: fmtMoney(nextDef.minPlayerEarned) })}</span>${this.progHtml('e', nextDef.minPlayerEarned)}</div>` : ''}`
      wrap.appendChild(empty)
      return
    }

    if (!s.rivalEventsUnlocked()) {
      const g = document.createElement('div')
      g.innerHTML = this.gateHtml(s)
      wrap.appendChild(g.firstElementChild!)
    }
    const list = document.createElement('div')
    list.className = 'ref-rival-list'
    const playerNW = s.financeNetWorth()
    const lobby = this.lobbyCost(s)
    const coop = this.coopCost(s)
    const sorted = [...activeRivals].sort((a, b) => {
      const ga = a.relation === 'merged' ? 2 : a.relation === 'bankrupt' ? 1 : 0
      const gb = b.relation === 'merged' ? 2 : b.relation === 'bankrupt' ? 1 : 0
      return ga - gb || a.attitude - b.attitude
    })
    list.innerHTML = sorted.map(r => this.rivalCard(s, r, playerNW, lobby, coop, activeRivals.length)).join('')
    wrap.appendChild(list)

    // ── Kilitli sonraki rakip ──
    if (nextDef) {
      const lockedCard = document.createElement('div')
      lockedCard.className = 'ref-rival-card locked-next'
      lockedCard.innerHTML = `
        <div class="ref-rival-card__head ref-rival-card__head--static">
          <span class="ref-rival-card__emoji">🔒</span>
          <div class="ref-rival-card__info">
            <div class="ref-rival-card__name">${rivalFamilyName(nextDef)}</div>
            <div class="ref-rival-card__meta">${fmt('rival_locked_unlock_hint', { cost: fmtMoney(nextDef.minPlayerEarned) })}</div>
          </div>
        </div>
        <div class="ref-rival-card__body" style="display:block">${this.progHtml('e', nextDef.minPlayerEarned)}</div>`
      wrap.appendChild(lockedCard)
    }
  }
}
