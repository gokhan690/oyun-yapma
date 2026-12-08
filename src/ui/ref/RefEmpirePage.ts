import { sectionTitle, fmtMoney, demoBanner, refToast, dailyNetIncomeOf, escapeHtml } from './refShared'
import { i18n, fmt } from '../../i18n'
import { RefSubTabs } from './RefSubTabs'
import type { RefPage } from './RefApp'
import type { GameState, AttentionItem } from '../../game/GameState'
import { PRODUCERS, UPGRADES, type UpgradeDef } from '../../game/Economy'
import {
  politicsLevelLabel, leagueName, stadiumUpgradeCost, leagueUpgradeCost, leagueUpgradeRequirements,
  canUpgradeLeague, simulateMatch, footballClubDef, type FootballClubState,
} from '../../game/Empire'
import { enemyDef, enemyName, enemyTitle, enemyBackstory, enemyResolveLabel, enemyResolveDesc, type EnemyDef } from '../../game/MentorEnemy'
import { UNDERGROUND_TREE_NODES } from '../../game/UndergroundTree'
import { UNDERGROUND_MARKET, type UndergroundMarketAction } from '../../game/UndergroundMarket'
import { HEAT_SHIELD_DURATION_MS } from '../../game/Underground'
import { HEAT_SHIELD_COOLDOWN_MS } from '../../game/GameState'
import { tRaw } from '../../i18n'
import { plural } from './extras/opportunities'
import { EXPANSION_CITIES, cityLabel, type CityId } from '../../game/ExpansionMap'
import { BRANCH_MIN_UNITS, type CityMeta, type CityStep, type CityUnlockStatus } from '../../game/Cities'
import { COUNTRIES, countryDisplayName } from '../../game/Countries'
import { openCitySheet, shareBarHtml, sectorLabel } from './RefCityPage'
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
  departmentTask, type DepartmentId,
} from '../../game/EmpireDepartments'
import { hasMechanic } from '../../game/VictoryUnlocks'
import { REAL_SECONDS_PER_GAME_DAY, MS_PER_GAME_DAY } from '../../game/GameClock'
import { producerName, upgradeName, upgradeDesc } from '../../game/Economy'
import { artImg, artCover } from './refArt'

/** Paket ikonu (madalyon); görsel yoksa / yüklenemezse emoji yedeği. Dekoratif: alt boş. */
function ico(group: string, id: string, size: number, fallback: string, cls = ''): string {
  return artImg({ group, id, kind: 'icon', size, fallback, cls })
}
/** Yuvarlak portre (kare WebP, yüz kırpılmaz); görsel yoksa emoji yedeği. */
function face(group: string, id: string, size: number, fallback: string, cls = ''): string {
  return artImg({ group, id, kind: 'portrait', size, round: true, fallback, cls })
}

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
  delta: number         // ≈ gelir artışı (₺/gün): motorun önizlemesi, yoksa ölçüm
  noEffect?: boolean    // alınabilir ama şu an gelire etkisi yok (sıfır etkili yükseltme)
  raidPct?: number      // baskın riski yükseltmesi: riskteki indirim yüzdesi
  payback: number       // gün (cost/delta), delta yoksa Infinity
  task?: { label: string; ready: boolean; claimed: boolean }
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
  /** EMP-02: etki önizlemeleri (motorda ~2 gelir hesabı/satır) ekonomi durumu değişmedikçe yeniden hesaplanmaz. */
  private previewCache: {
    key: string
    dept: Map<string, number>
    res: Map<string, number>
    upg: Map<string, { deltaPerDay: number; hasEffect: boolean }>
  } | null = null
  private lastWorldSig = ''
  private lastRivalsSig = ''
  /** Kullanıcının bölüm aç/kapa tercihi (sayfa ömrü boyunca). */
  private secOpen = new Map<string, boolean>()
  private rivalOpen = new Map<string, boolean>()
  /** Son satın alma onayı — birkaç saniye üstte kalır. */
  private lastResult: { text: string; until: number } | null = null
  /** Açık satır ayrıntıları, 'tümünü göster' bölümleri, açık sözlük notları. */
  private rowOpen = new Set<string>()
  private showAll = new Set<string>()
  private glossOpen = new Set<string>()
  /** Onay bekleyen pahalı düğmeler (eylem → bitiş zamanı) ve çift dokunma koruması. */
  private armed = new Map<string, number>()
  private lastTap = new Map<string, number>()
  private fbCache = new Map<string, number>()
  private liveTimer: number | null = null
  /** Motorun dikkat öğeleri (her yenilemede okunur): rozet ve kancalar buradan okunur. */
  private attn: AttentionItem[] = []
  /** Açılmış "sahip olduklarım" bölümleri ve yeni alınan satırın kısa vurgu anahtarı. */
  private ownedOpen = new Set<string>()
  private popKey: string | null = null
  private popTimer: number | null = null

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

    if (state) this.refreshAttn(state)
    this.buildManage()
    this.buildWorld()
    this.buildRivals()
    if (state) {
      this.lastManageSig = this.manageSig(state)
      this.lastWorldSig = this.worldSig(state)
      this.lastRivalsSig = this.rivalsSig(state)
    }
    if (state) this.updateBadges(state)
    this.updateLive()

    this.el.addEventListener('click', (e) => this.handleClick(e))
    this.el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      const card = (e.target as HTMLElement).closest<HTMLElement>('[role="button"][data-city-open]')
      if (!card || !this.state) return
      e.preventDefault()
      openCitySheet({ state: this.state, cityId: card.dataset.cityOpen as CityId })
    })
    // Canlı sayaçlar (olay son tarihi, sonuç bandı) — sayfa görünürken saniyede bir.
    this.liveTimer = window.setInterval(() => {
      if (!this.el.isConnected) return
      this.updateLive()
    }, 1000)
  }

  /** RefApp.destroy() çağırır: canlı sayaç aralığı (eskiden hiç temizlenmiyordu) bırakılır. */
  destroy(): void {
    if (this.liveTimer !== null) { window.clearInterval(this.liveTimer); this.liveTimer = null }
    if (this.popTimer !== null) { window.clearTimeout(this.popTimer); this.popTimer = null }
  }

  /** Dikkat öğelerini motordan yeniden okur (tek kaynak: state.attentionItems()). */
  private refreshAttn(s: GameState): void {
    this.attn = s.attentionItems()
  }

  /** Bu tür (ve varsa alt kimlik) öğe şu an var mı? */
  private attnHas(kind: string, sub?: string): boolean {
    return this.attn.some(i => i.kind === kind && (sub === undefined || i.sub === sub))
  }

  /** Motor türünü Empire alt sekmesine eşler. SUGGEST türleri (department_upgrade, firm_*) rozet almaz. */
  private static readonly SUB_OF_KIND: Record<string, 'manage' | 'world' | 'rivals'> = {
    reward_department: 'manage', rival_offer: 'rivals', rival_event: 'rivals', enemy: 'rivals', city_unlock: 'world',
  }

  /** Bir alt sekmenin rozet sayısı = o sekmeye eşlenen dikkat öğelerinin sayısı (nav ile aynı kaynak). */
  private attnCount(sub: 'manage' | 'world' | 'rivals'): number {
    return this.attn.filter(i => RefEmpirePage.SUB_OF_KIND[i.kind] === sub).length
  }

  /** Yeni alınan satır kısa süre vurgulanır (≤ 400 ms; reduced-motion'da CSS kapatır). */
  private markPop(key: string): void {
    this.popKey = key
    if (this.popTimer !== null) window.clearTimeout(this.popTimer)
    this.popTimer = window.setTimeout(() => { this.popKey = null; this.popTimer = null }, 600)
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
    return days <= 1 ? i18n.t('ref_empire_payback_lt_day') : fmt('ref_empire_payback_fmt', { days: Math.ceil(days) })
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

  /** Gelir üzerindeki gerçek etkiyi, durumu geçici değiştirip motordan ölçerek bulur (sonra geri alır). */
  private measure(s: GameState, apply: () => () => void): number {
    const i0 = s.baselineIncomePerDay()
    const undo = apply()
    let i1 = i0
    try {
      i1 = s.baselineIncomePerDay()
    } finally {
      undo()
    }
    return i1 - i0
  }

  private fxText(base: string, delta: number): string {
    if (delta > 0.5) return fmt('ref_empire_fx_income_fmt', { fx: base, amount: `<span class="ref-emp-nw">${fmtMoney(Math.round(delta))}</span>` })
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
      if (expAt && ms <= 0) {
        // Süresi dolan ittifak teklifi günlük tick temizleyene kadar kabul edilemez görünür.
        el.textContent = i18n.t('ref_empire_offer_expired')
        el.closest('.ref-rival-offer-banner')?.querySelectorAll<HTMLButtonElement>('button[data-action]').forEach(b => { b.disabled = true })
      }
    })
    this.applyArmed()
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
    const tasks = DEPARTMENTS.map(d => (s.departmentTaskReady(d.id) ? 1 : 0) + (s.departmentTasksClaimed.includes(d.id) ? 2 : 0)).join('')
    const fb = s.empire.football.map(c => `${c.clubId}${c.leagueLevel}${c.stadiumLevel}${c.wins}${Math.floor(c.fanBase / 250)}${c.lastMatch?.gameDay ?? 0}${s.money >= stadiumUpgradeCost(c.stadiumLevel) ? 1 : 0}${s.money >= leagueUpgradeCost(c.leagueLevel) ? 1 : 0}`).join(',')
    const ug = UNDERGROUND_TREE_NODES.map(n => { const c = s.undergroundTreeNodeCost(n.id); return `${s.undergroundTree[n.id] ?? 0}${c !== null && s.money >= c ? 1 : 0}` }).join('')
    const te = [...new Set(PRODUCERS.map(p => p.tier))].map(t => { const st = s.tierEfficiencyStatus(t); return `${st.level}${st.reason ?? '-'}${Math.round(st.cost)}` }).join(',')
    return `${tasks}|${fb}|${ug}|${owned}|${s.cities.unlocked.length}|${Math.round(s.illegalHeat)}|${s.empire.politics.level}|${depts}|${research}|${upgrades}|${inc}|${rs}|${s.career.jobId ?? '-'}|${te}`
  }

  private worldSig(s: GameState): string {
    const next = s.nextCityToUnlock()
    const incs = s.cityBranchIncomes()
    const cityRep = s.cityPath().map(c => {
      if (!s.cities.unlocked.includes(c.id)) {
        if (!next || next.id !== c.id) return c.id
        const st = s.cityUnlockStatus(c.id)
        return `${c.id}:n:${st.reqs.map(r => `${r.ok ? 1 : 0}${r.kind === 'share' ? r.have : ''}`).join('')}:${Math.round(Math.log2(st.cost + 1) * 6)}`
      }
      const sh = s.cityShare(c.id)
      return `${c.id}:${sh.pct}:${sh.tier}:${s.cityBranches(c.id).length}:${Math.round(Math.log2((incs.get(c.id) ?? 0) + 1) * 8)}`
    }).join(',')
    const step = s.cityNextStep()
    const stepSig = `${step.kind}:${'n' in step ? step.n : ''}:${'missing' in step ? Math.round(Math.log2(step.missing + 1) * 6) : ''}`
    const attB = this.attn.find(i => i.kind === 'city_branch')?.sub ?? '-'
    const legacy = s.legacyFranchiseBonus()
    const torpil = s.torpil.map(t => {
      const def = TORPIL_CONTACTS.find(d => d.id === t.id)
      return `${t.id}:${t.active ? 1 : 0}:${t.giftDue ? 1 : 0}:${def && s.money >= def.hireCost ? 1 : 0}`
    }).join(',')
    const cooldowns = (['lawyer', 'bribe'] as const).map(a => Math.ceil(s.undergroundCooldownRemaining(a) / 60_000)).join('')
    const can = (['bribe', 'lawyer'] as const).map(a => (s.canUseUnderground(a).ok ? 1 : 0)).join('')
    const hs = s.heatShieldStatus()
    const um = s.undergroundMarketActive.join(',')
    // Düğme etiketleri (rüşvet / avukat / kalkan bedeli) gelire ve nakde bağlı: değişince bölüm yeniden kurulur (bayat etiket yok).
    const prices = `${Math.round(s.undergroundActionCost('lawyer'))}:${Math.round(s.undergroundActionCost('bribe'))}:${Math.round(hs.cost)}`
    return `${s.illegalIncomePerDay() > 0 ? 1 : 0}${can}|${hs.reason ?? '-'}:${Math.ceil(hs.remainingMs / 1000 / 10)}:${Math.ceil(hs.cooldownMs / 1000 / 10)}|${um}|${cityRep}|${stepSig}|${attB}|${legacy}|${s.cities.activeCity}|${torpil}|${Math.round(s.illegalHeat)}|${cooldowns}|${Math.floor(s.money / 10_000)}|${prices}`
  }

  private rivalsSig(s: GameState): string {
    const nw = s.empireNetWorth()
    const coop = this.coopCost(s)
    const rivals = s.rivals.filter(r => isRivalUnlocked(r.id, s.totalEarned)).map(r => {
      const lobby = this.lobbyCost(s, r.id)
      // Fiyatlar (lobi / işbirliği / satın alma) değer olarak da imzada: bayat etiket olmasın.
      const base = `${r.id}:${Math.round(r.netWorth / 1000)}:${r.attitude}:${r.relation}:${Math.round(lobby)}:${Math.round(coop)}:${Math.round(mergeRivalCost(r))}:${s.money >= lobby ? 1 : 0}${s.money >= coop ? 1 : 0}${s.money >= mergeRivalCost(r) ? 1 : 0}:${r.netWorth > nw ? 1 : 0}`
      return r.relation === 'bankrupt' ? `${base}:${s.canAcquireBankruptRival(r.id) ? 1 : 0}` : base
    }).join(',')
    const offer = s.pendingRivalOffer ? s.pendingRivalOffer.rivalId : '-'
    const events = s.activeRivalEvents.map(e => `${e.id}:${e.responses.map(r => `${Math.round(r.cost)}${s.money >= r.cost ? 1 : 0}`).join('')}`).join(',')
    const me = s.mentorEnemy
    const enemy = me?.enemyId ? `${me.enemyId}${me.enemyResolved ? 1 : 0}${this.enemyOptions(s).map(o => (s.money >= o.cost ? 1 : 0)).join('')}` : '-'
    const cityBits = `${s.cities.branches?.length ?? 0}:${s.cities.unlocked.length}:${JSON.stringify(s.cities.presence ?? {})}:${JSON.stringify(s.cities.taken ?? {})}`
    return `${rivals}|${cityBits}|${offer}|${events}|${s.rivalEventsUnlocked() ? 1 : 0}|${enemy}|${Math.round(Math.log2(s.incomePerDay() + 1) * 4)}`
  }

  /** Alt sekme düğmelerine dikkat rozeti: hazır görev / bekleyen olay-teklif-düşman. */
  private setBadge(tabId: string, n: number): void {
    const btn = this.tabs.tabsEl.querySelector<HTMLElement>(`[data-tab="${tabId}"]`)
    if (!btn) return
    let el = btn.querySelector<HTMLElement>('.ref-emp-badge')
    if (n > 0) {
      if (!el) { el = document.createElement('span'); el.className = 'ref-emp-badge'; btn.appendChild(el) }
      el.textContent = String(n)
    } else el?.remove()
  }

  /** Hazır (alınabilir) departman görevi sayısı. */
  claimableCount(): number {
    const s = this.state
    return s ? DEPARTMENTS.filter(d => s.departmentTaskReady(d.id)).length : 0
  }

  /** Rozetler motorun attentionItems() öğelerinden okunur (düşman dahil, sub: rivals). */
  private updateBadges(_s: GameState): void {
    this.setBadge('manage', this.attnCount('manage'))
    this.setBadge('world', this.attnCount('world'))
    this.setBadge('rivals', this.attnCount('rivals'))
  }

  /** Onay bekleyen düğmelerin etiketini (4 sn) uygular / süresi dolanı geri alır. */
  private applyArmed(): void {
    const now = Date.now()
    this.el.querySelectorAll<HTMLButtonElement>('[data-confirm]').forEach((b) => {
      const key = b.dataset.action ?? ''
      const until = this.armed.get(key) ?? 0
      const on = until > now && !b.disabled
      if (!on && until) this.armed.delete(key)
      b.classList.toggle('armed', on)
      const want = on ? b.dataset.clabel! : b.dataset.label!
      if (b.textContent !== want) b.textContent = want
    })
  }

  private confirmBtn(cls: string, action: string, label: string, clabel: string, disabled = false, extra = ''): string {
    return `<button class="${cls}" type="button" data-action="${action}" data-confirm="1" data-label="${label.replace(/"/g, '&quot;')}" data-clabel="${clabel.replace(/"/g, '&quot;')}"${extra ? ` ${extra}` : ''} ${disabled ? 'disabled' : ''}>${label}</button>`
  }

  refresh(state: GameState): void {
    this.state = state
    this.refreshAttn(state)
    this.updateBadges(state)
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
    // 'city:<şehir>[:<firma>]' → harita + o şehrin ayrıntısı (dikkat şeridi / koç).
    let cityTarget: { id: CityId; pid?: string } | null = null
    if (sub.startsWith('city:')) {
      const [, cid, pid] = sub.split(':')
      if (cid && this.state?.cities.unlocked.includes(cid as CityId)) cityTarget = { id: cid as CityId, pid }
      sub = 'city'
    }
    const id = map[sub]
    if (!id) return
    this.tabs.setActive(id)
    if (this.state) this.refresh(this.state)
    const toTop = () => { (this.el.closest<HTMLElement>('.ref-body') ?? this.el.parentElement)?.scrollTo({ top: 0 }) }
    toTop()
    requestAnimationFrame(toTop)
    if (cityTarget && this.state) openCitySheet({ state: this.state, cityId: cityTarget.id, focusProducerId: cityTarget.pid })
  }

  /** Aynı denetime 450 ms içinde gelen ikinci dokunuşu yok sayar. */
  private isDoubleTap(key: string): boolean {
    const now = Date.now()
    const last = this.lastTap.get(key) ?? 0
    if (now - last < 450) return true
    this.lastTap.set(key, now)
    return false
  }

  private confirmPurchase(name: string, cost: number, i0: number, icon: string, costText?: string): void {
    const s = this.state
    if (!s) return
    const dI = s.baselineIncomePerDay() - i0
    const c = costText ?? fmtMoney(cost)
    const text = dI > 0.5
      ? fmt('ref_empire_bought_income_fmt', { name, cost: c, amount: fmtMoney(Math.round(dI)) })
      : fmt('ref_empire_bought_fmt', { name, cost: c })
    this.lastResult = { text: `${icon} ${text}`, until: Date.now() + 9000 }
    refToast(`${icon} ${text}`, 'ok')
  }

  private handleClick(e: Event): void {
    const target = e.target as HTMLElement
    const s = this.state

    const glossBtn = target.closest<HTMLElement>('[data-gloss]')
    if (glossBtn) {
      const k = glossBtn.dataset.gloss!
      const open = !this.glossOpen.has(k)
      if (open) this.glossOpen.add(k); else this.glossOpen.delete(k)
      this.el.querySelectorAll<HTMLElement>(`[data-gloss="${k}"]`).forEach((b) => {
        b.setAttribute('aria-expanded', String(open))
        const note = b.nextElementSibling as HTMLElement | null
        if (note?.classList.contains('ref-emp-gloss')) note.hidden = !open
      })
      return
    }
    const rowBtn = target.closest<HTMLElement>('[data-row-toggle]')
    if (rowBtn) {
      const k = rowBtn.dataset.rowToggle!
      const row = rowBtn.closest<HTMLElement>('.ref-emp-row')
      const open = !this.rowOpen.has(k)
      if (open) this.rowOpen.add(k); else this.rowOpen.delete(k)
      row?.classList.toggle('open', open)
      rowBtn.setAttribute('aria-expanded', String(open))
      return
    }
    const ownBtn = target.closest<HTMLElement>('[data-owned-toggle]')
    if (ownBtn) {
      const k = ownBtn.dataset.ownedToggle!
      if (this.ownedOpen.has(k)) this.ownedOpen.delete(k); else this.ownedOpen.add(k)
      this.buildManage()
      return
    }
    const allBtn = target.closest<HTMLElement>('[data-show-all]')
    if (allBtn) {
      const k = allBtn.dataset.showAll!
      if (this.showAll.has(k)) this.showAll.delete(k); else this.showAll.add(k)
      this.buildManage()
      return
    }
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

    const cityBtn = target.closest<HTMLElement>('[data-city-open]')
    if (cityBtn) {
      openCitySheet({ state: s, cityId: cityBtn.dataset.cityOpen as CityId })
      return
    }

    const claimBtn = target.closest<HTMLButtonElement>('[data-claim-dept]')
    if (claimBtn && !claimBtn.disabled) {
      if (this.isDoubleTap('claim:' + claimBtn.dataset.claimDept)) return
      const id = claimBtn.dataset.claimDept as DepartmentId
      const def = DEPARTMENTS.find(d => d.id === id)
      const rep0 = s.reputation
      if (s.claimDepartmentTask(id)) {
        const dr = Math.round((s.reputation - rep0) * 10) / 10
        const text = fmt('ref_empire_task_done_fmt', { name: def ? departmentName(def) : id, level: s.departments[id] ?? 0, rep: `${dr >= 0 ? '+' : '−'}${Math.abs(dr)}` })
        this.lastResult = { text: `🎁 ${text}`, until: Date.now() + 9000 }
        refToast(`🎁 ${text}`, 'ok')
      } else refToast(i18n.t('ref_action_failed'), 'err')
      this.refresh(s)
      return
    }
    const deptBtn = target.closest<HTMLButtonElement>('[data-upgrade-dept]')
    if (deptBtn && !deptBtn.disabled) {
      if (this.isDoubleTap('dept:' + deptBtn.dataset.upgradeDept)) return
      const id = deptBtn.dataset.upgradeDept as DepartmentId
      const def = DEPARTMENTS.find(d => d.id === id)
      const cost = s.departmentUpgradeCostFor(id)
      const i0 = s.baselineIncomePerDay()
      if (s.upgradeDepartment(id)) {
        this.markPop(`dept:${id}`)
        this.confirmPurchase(`${def ? departmentName(def) : id} ${fmt('ref_empire_research_level_fmt', { level: s.departments[id], max: DEPARTMENT_MAX_LEVEL })}`, cost, i0, def?.emoji ?? '🏛️')
      } else {
        refToast(i18n.t('ref_empire_insufficient_funds'), 'err')
      }
      this.refresh(s)
      return
    }
    const resBtn = target.closest<HTMLButtonElement>('[data-buy-research]')
    if (resBtn && !resBtn.disabled) {
      if (this.isDoubleTap('res:' + resBtn.dataset.buyResearch)) return
      const id = resBtn.dataset.buyResearch!
      const node = RESEARCH_NODES.find(n => n.id === id)
      const lvl0 = s.research[id] ?? 0
      const cost = node ? s.researchCostWithWeekly(researchCost(node, lvl0)) : 0
      const i0 = s.baselineIncomePerDay()
      if (s.buyResearch(id)) {
        this.markPop(`res:${id}`)
        const pp = node?.currency === 'prestige'
        this.confirmPurchase(`${node ? researchNodeName(node) : id} ${fmt('ref_empire_research_level_fmt', { level: s.research[id] ?? 1, max: node?.maxLevel ?? 1 })}`, cost, i0, '🔬', pp ? `${cost} ⭐` : undefined)
      } else {
        refToast(i18n.t('ref_empire_insufficient_funds'), 'err')
      }
      this.refresh(s)
      return
    }
    const upgBtn = target.closest<HTMLButtonElement>('[data-buy-upgrade]')
    if (upgBtn && !upgBtn.disabled) {
      if (this.isDoubleTap('upg:' + upgBtn.dataset.buyUpgrade)) return
      const id = upgBtn.dataset.buyUpgrade!
      const def = UPGRADES.find(u => u.id === id)
      const cost = def ? s.upgradeCostFor(def) : 0
      const i0 = s.baselineIncomePerDay()
      if (s.buyUpgrade(id)) {
        this.markPop(`upg:${id}`)
        this.confirmPurchase(def ? upgradeName(def) : id, cost, i0, '⬆️')
      } else {
        refToast(i18n.t('ref_empire_insufficient_funds'), 'err')
      }
      this.refresh(s)
      return
    }

    const tierBtn = target.closest<HTMLButtonElement>('[data-tier-eff]')
    if (tierBtn && !tierBtn.disabled) {
      if (this.isDoubleTap('tier:' + tierBtn.dataset.tierEff)) return
      const tier = Number(tierBtn.dataset.tierEff)
      const st0 = s.tierEfficiencyStatus(tier)
      const i0 = s.baselineIncomePerDay()
      if (s.buyTierEfficiency(tier)) {
        this.markPop(`te:${tier}`)
        this.confirmPurchase(fmt('v4_emp_tier_fmt', { n: tier }) + ` ${st0.level + 1}/${st0.max}`, st0.cost, i0, '🏭')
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

    // Pahalı / geri alınamaz eylem: ilk dokunuş "Onayla" ister, ikincisi uygular.
    if (btn.dataset.confirm) {
      const until = this.armed.get(action) ?? 0
      if (until < Date.now()) {
        this.armed.set(action, Date.now() + 4000)
        this.applyArmed()
        return
      }
      this.armed.delete(action)
    }
    if (this.isDoubleTap(action)) return

    switch (kind) {
      case 'unlock_city': {
        const quote = Number(btn.dataset.quote)
        const st0 = s.cityUnlockStatus(id as CityId)
        const ok = s.unlockCity(id as CityId, Number.isFinite(quote) && quote > 0 ? quote : undefined)
        if (ok) refToast(fmt('city2_unlock_done_toast', { city: cityLabel(id as CityId), cost: fmtMoney(Number.isFinite(quote) && quote > 0 ? quote : st0.cost) }), 'ok')
        else if (st0.ok && Number.isFinite(quote) && quote !== st0.cost) refToast(i18n.t('v4_emp_price_changed'), 'err')
        else refToast(i18n.t('ref_empire_city_failed'), 'err')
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
      case 'heat_shield': {
        const ok = s.activateHeatShield()
        refToast(ok ? i18n.t('ref_empire_hs_ok') : i18n.t('ref_action_failed'), ok ? 'ok' : 'err')
        break
      }
      case 'um_toggle': {
        const wasOn = s.undergroundMarketActive.includes(id as UndergroundMarketAction)
        const ok = s.toggleUndergroundMarket(id as UndergroundMarketAction)
        refToast(ok ? i18n.t(wasOn ? 'ref_empire_um_off_toast' : 'ref_empire_um_on_toast') : i18n.t('ref_action_failed'), ok ? 'ok' : 'err')
        break
      }
      case 'lawyer': {
        const ok = s.useUndergroundAction('lawyer')
        refToast(ok ? i18n.t('ref_empire_lawyer_hired') : i18n.t('ref_empire_lawyer_failed'), ok ? 'ok' : 'err')
        break
      }
      case 'enemy_resolve': {
        const m0 = s.money
        const r0 = s.reputation
        const i0 = s.baselineIncomePerDay()
        const ok = s.resolveEnemy(id)
        if (ok) {
          const dr = Math.round((s.reputation - r0) * 10) / 10
          refToast(fmt('ref_empire_enemy_resolved_toast_fmt', {
            cost: fmtMoney(Math.max(0, Math.round(m0 - s.money))),
            rep: `${dr >= 0 ? '+' : '−'}${Math.abs(dr)}`,
            gain: fmtMoney(Math.max(0, Math.round(s.baselineIncomePerDay() - i0))),
          }), 'ok')
        } else refToast(i18n.t('ref_empire_insufficient_funds'), 'err')
        break
      }
      case 'fb_stadium':
      case 'fb_league': {
        const club = s.empire.football.find(c => c.clubId === id)
        const def = footballClubDef(id)
        const cost = club ? (kind === 'fb_stadium' ? stadiumUpgradeCost(club.stadiumLevel) : leagueUpgradeCost(club.leagueLevel)) : 0
        const i0 = s.baselineIncomePerDay()
        const ok = kind === 'fb_stadium' ? s.upgradeFootballStadium(id) : s.upgradeFootballLeague(id)
        if (ok) this.confirmPurchase(`${def ? producerName(def) : id} · ${kind === 'fb_stadium' ? i18n.t('ref_empire_fb_stadium_name') : club ? leagueName(club.leagueLevel) : ''}`, cost, i0, '⚽')
        else refToast(i18n.t('ref_empire_insufficient_funds'), 'err')
        break
      }
      case 'ug_tree': {
        const node = UNDERGROUND_TREE_NODES.find(n => n.id === id)
        const cost = s.undergroundTreeNodeCost(id) ?? 0
        const i0 = s.baselineIncomePerDay()
        const ok = s.buyUndergroundTreeNode(id)
        if (ok && node) this.confirmPurchase(tRaw(`ref_empire_ugn_${id}`) ?? node.name, cost, i0, node.emoji)
        else refToast(i18n.t('ref_empire_insufficient_funds'), 'err')
        break
      }
      case 'rival_lobby':
      case 'rival_coop':
      case 'rival_merge': {
        // Düğmenin gösterdiği fiyat motora verilir; eski fiyatsa işlem yapılmaz ve "fiyat değişti" denir.
        const quote = Number(btn.dataset.quote)
        const cur = kind === 'rival_lobby' ? s.rivalLobbyCost(id) : kind === 'rival_coop' ? s.rivalCooperateCost() : (() => { const rv = s.rivals.find(r => r.id === id); return rv ? mergeRivalCost(rv) : Infinity })()
        const ok = kind === 'rival_lobby' ? s.rivalLobby(id, quote) : kind === 'rival_coop' ? s.rivalCooperate(id, quote) : s.rivalMerge(id, quote)
        if (ok) {
          const okMsg = kind === 'rival_lobby' ? 'ref_empire_lobby_success' : kind === 'rival_coop' ? 'ref_empire_cooperation_success' : 'ref_empire_rival_acquired'
          refToast(fmt('ref_empire_spent_fmt', { msg: i18n.t(okMsg), cost: fmtMoney(Math.round(quote)) }), 'ok')
        } else if (Number.isFinite(cur) && cur !== quote && s.money >= cur) {
          refToast(i18n.t('v4_emp_price_changed'), 'err')
        } else {
          refToast(i18n.t(kind === 'rival_lobby' ? 'ref_empire_lobby_failed' : kind === 'rival_coop' ? 'ref_empire_cooperation_failed' : 'ref_empire_acquisition_failed'), 'err')
        }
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
    // Önizleme anahtarı: satın alma/seviye/şehir/itibar ve gelirin kaba kovası (manageSig ile aynı hassasiyet).
    const pkey = [
      Object.entries(s.producers).filter(([, c]) => c > 0).map(([id, c]) => `${id}:${c}`).join(','),
      [...s.purchasedUpgrades].join(','),
      Object.entries(s.research).map(([k, v]) => `${k}${v}`).join(','),
      DEPARTMENTS.map((d) => s.departments[d.id] ?? 0).join(','),
      s.cities.unlocked.length, s.empire.politics.level, Math.round(s.illegalHeat),
      s.prestigeIncomeMultiplier().toFixed(3),
      Math.round(Math.log2(s.incomePerDay() + 1) * 16),
    ].join('|')
    const cache = this.previewCache && this.previewCache.key === pkey
      ? this.previewCache
      : { key: pkey, dept: new Map<string, number>(), res: new Map<string, number>(), upg: new Map<string, { deltaPerDay: number; hasEffect: boolean }>() }
    this.previewCache = cache
    const depts: Row[] = DEPARTMENTS.map((d) => {
      const level = s.departments[d.id] ?? 0
      const maxed = level >= DEPARTMENT_MAX_LEVEL
      const cost = departmentUpgradeCost(d.id, level)
      const row: Row = {
        kind: 'dept', id: d.id, icon: d.emoji, name: departmentName(d), fx: departmentBonus(d),
        cost, cur: 'm', level, max: DEPARTMENT_MAX_LEVEL, maxed, afford: !maxed && s.money >= cost,
        delta: 0, payback: Infinity,
        task: { label: departmentTask(d), ready: s.departmentTaskReady(d.id), claimed: s.departmentTasksClaimed.includes(d.id) },
      }
      if (!maxed) {
        let dd = cache.dept.get(d.id)
        if (dd === undefined) {
          dd = this.measure(s, () => {
            const prev = s.departments[d.id]
            s.departments[d.id] = (prev ?? 0) + 1
            return () => { s.departments[d.id] = prev as number }
          })
          cache.dept.set(d.id, dd)
        }
        row.delta = dd
        row.fx = this.fxText(row.fx, row.delta)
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
        delta: 0, payback: Infinity,
      }
      // Pasif düğümlerin gerçek etkisi motorda "pasif gelir çarpanı"dır (açıklama metni ne derse desin).
      if (n.effect === 'passive') row.fx = fmt('ref_empire_res_passive_fx_fmt', { pct: Math.round(n.valuePerLevel * 1000) / 10 })
      if (!unlocked && !maxed) row.block = fmt('ref_empire_req_prereq_fmt', { name: researchPrereqName(n.id) ?? '?' })
      if (!maxed && unlocked) {
        // Prestij düğümünde kazanç (₺/gün) ve bedel (⭐) ayrı gösterilir; kazanç yalnız seviye etkisini ölçer.
        let g = cache.res.get(n.id)
        if (g === undefined) {
          const rp = s.researchEffectPreview(n.id)
          g = rp ? rp.gainPerDay : 0
          cache.res.set(n.id, g)
        }
        row.delta = g
        if (!prestige) row.fx = this.fxText(row.fx, row.delta)
      }
      return row
    })

    const available = new Set(s.availableUpgrades().map(u => u.id))
    const upg: Row[] = UPGRADES.map((u: UpgradeDef) => {
      const owned = s.purchasedUpgrades.has(u.id)
      const cost = s.upgradeCostFor(u)
      // Firma bağlı yükseltme: firmaya sahip değilsen etkisi yoktur — kilitli göster, koşulunu yaz.
      const firmGate = !owned && !!u.producerId && (s.producers[u.producerId] ?? 0) <= 0
      const avail = available.has(u.id) && !firmGate
      const row: Row = {
        kind: 'upg', id: u.id, icon: '⬆️', name: upgradeName(u), fx: upgradeDesc(u),
        cost, cur: 'm', level: owned ? 1 : 0, max: 0, maxed: owned,
        afford: false, delta: 0, payback: Infinity,
      }
      if (!owned && !avail) {
        if (u.requiresUpgrade && !s.purchasedUpgrades.has(u.requiresUpgrade)) {
          const pre = UPGRADES.find(x => x.id === u.requiresUpgrade)
          row.block = fmt('ref_empire_req_prereq_fmt', { name: pre ? upgradeName(pre) : u.requiresUpgrade })
        } else if (firmGate && u.producerId) {
          const p = PRODUCERS.find(x => x.id === u.producerId)
          row.block = fmt('ref_empire_req_producer_fmt', { name: p ? producerName(p) : u.producerId })
        } else if (u.requiresProducer && (s.producers[u.requiresProducer] ?? 0) <= 0) {
          const p = PRODUCERS.find(x => x.id === u.requiresProducer)
          row.block = fmt('ref_empire_req_producer_fmt', { name: p ? producerName(p) : u.requiresProducer })
        } else if (u.requiresTotalEarned != null) {
          row.block = fmt('ref_empire_req_earned_fmt', { amount: fmtMoney(u.requiresTotalEarned) })
          row.blockProg = { kind: 'e', need: u.requiresTotalEarned }
        }
      }
      if (!owned && avail) {
        let pv = cache.upg.get(u.id)
        if (!pv) {
          const raw = s.upgradeEffectPreview(u.id)
          pv = { deltaPerDay: raw.deltaPerDay, hasEffect: raw.hasEffect }
          cache.upg.set(u.id, pv)
        }
        row.delta = pv.deltaPerDay
        if (u.effect === 'raid_mult') {
          // Baskın riski yükseltmesi: gelire dokunmaz (₺0 değil); etkisi riskte gösterilir.
          row.raidPct = Math.round((1 - u.value) * 100)
          row.noEffect = false
        } else {
          row.noEffect = !pv.hasEffect
        }
        row.afford = s.money >= cost && !row.noEffect
        row.fx = this.fxText(row.fx, row.delta)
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

  /** Tek satırlık kompakt satır; ayrıntı (etki, geri dönüş, ilerleme) dokununca açılır. */
  private lineRow(o: { key: string; cls: string; icon: string; name: string; lvl?: string; sub: string; act: string; more: string; attr?: string }): string {
    const open = this.rowOpen.has(o.key)
    return `
      <div class="ref-emp-row ${o.cls}${open ? ' open' : ''}"${o.attr ? ` ${o.attr}` : ''}>
        <button type="button" class="ref-emp-row__main" data-row-toggle="${o.key}" aria-expanded="${open}">
          <span class="ref-emp-row__ico" aria-hidden="true">${o.icon}</span>
          <span class="ref-emp-row__txt">
            <span class="ref-emp-row__name">${o.name}${o.lvl ? ` <small>${o.lvl}</small>` : ''}</span>
            <span class="ref-emp-row__sub">${o.sub}</span>
          </span>
          <span class="ref-emp-row__chev" aria-hidden="true">▾</span>
        </button>
        <div class="ref-emp-row__act">${o.act}</div>
        <div class="ref-emp-row__more">${o.more}</div>
      </div>`
  }

  private rowHtml(r: Row): string {
    const attr = r.kind === 'dept' ? `data-upgrade-dept="${r.id}"` : r.kind === 'res' ? `data-buy-research="${r.id}"` : `data-buy-upgrade="${r.id}"`
    const prestige = r.cur === 'p'
    const costTxt = prestige ? `${r.cost} ⭐` : fmtMoney(r.cost)
    const lvl = r.max > 0 ? fmt('ref_empire_research_level_fmt', { level: r.level, max: r.max }) : ''
    const pips = r.max > 0 && r.max <= 10
      ? `<span class="ref-emp-pips" aria-hidden="true">${Array.from({ length: r.max }, (_, i) => `<i class="${i < r.level ? 'on' : ''}"></i>`).join('')}</span>` : ''
    let right: string
    let sub = ''
    let more = `<div class="ref-emp-row__fx">${r.fx}</div>${pips}`
    let cls: string
    // Prestij düğümü: kazanç ve bedel ayrı değerler olarak (bedel düşülerek kazanç görünmesin).
    if (prestige && !r.maxed && r.delta > 0.5) {
      more = `<div class="ref-emp-pair"><span>${i18n.t('v4_emp_gain_lbl')} <b>+${fmtMoney(Math.round(r.delta))}${i18n.t('ref_empire_per_day_suffix')}</b></span><span>${i18n.t('v4_emp_cost_lbl')} <b>${r.cost} ⭐</b></span></div>${more}`
    }
    if (r.maxed) {
      cls = 'is-max'
      right = `<span class="ref-emp-tag max">${r.kind === 'upg' ? i18n.t('ref_empire_upgrade_owned') : i18n.t('ref_empire_dept_badge_max')}</span>`
    } else if (r.block) {
      cls = 'is-blocked'
      right = `<span class="ref-emp-tag lock" aria-hidden="true">🔒</span>`
      sub = r.block
      if (r.blockProg) more += this.progHtml(r.blockProg.kind, r.blockProg.need)
    } else if (r.noEffect) {
      // Alınabilir ama gelire etkisi yok: "değerli" gibi gösterilmez.
      cls = 'is-wait is-noeffect'
      right = `<button type="button" class="ref-emp-buy" ${attr} disabled>${costTxt}</button>`
      sub = i18n.t('v4_emp_upg_no_effect')
    } else if (r.afford) {
      cls = 'is-buy'
      right = `<button type="button" class="ref-emp-buy" ${attr}>${costTxt}</button>`
      if (r.raidPct !== undefined) {
        sub = fmt('v4_emp_raid_fmt', { pct: r.raidPct })
      } else if (r.payback < Infinity) {
        sub = this.paybackText(r.payback)
        more += this.glossBlock('payback')
      }
    } else {
      cls = 'is-wait'
      right = `<button type="button" class="ref-emp-buy" ${attr} disabled aria-label="${i18n.t('ref_empire_insufficient_funds')}">🔒 ${costTxt}</button>`
      sub = prestige ? fmt('ref_empire_prestige_need_fmt', { have: Math.floor(this.state?.prestigePoints ?? 0), need: r.cost }) : this.state ? this.missing(this.state, r.cost) : ''
      more += this.progHtml(prestige ? 'p' : 'm', r.cost)
    }
    if (r.task) {
      const t = r.task
      const st = t.claimed ? i18n.t('ref_empire_task_claimed') : t.ready ? i18n.t('ref_empire_task_ready') : i18n.t('ref_empire_task_pending')
      more += `<div class="ref-emp-task-line">${fmt('ref_empire_task_label_fmt', { task: t.label })} · <b>${st}</b></div>`
      if (t.ready && !r.maxed && !sub) sub = `🎁 ${i18n.t('ref_empire_task_ready')}`
    }
    const attn = r.kind === 'dept' && this.attnHas('department_upgrade', r.id) ? ` data-att="department_upgrade" data-att-sub="${r.id}"` : ''
    const pop = this.popKey === `${r.kind}:${r.id}` ? ' is-pop' : ''
    // Yalnız departmanlar paket ikonu alır: Ar-Ge'nin yarısı aynı "atom" simgesini, yükseltmelerin yarısı hiç simge taşımıyor (karışık liste emojiden kötü).
    const rowIcon = r.kind === 'dept' ? ico('imparatorluk-departmanlari', r.id, 40, r.icon) : r.icon
    return this.lineRow({ key: `${r.kind}:${r.id}`, cls: cls + pop, icon: rowIcon, name: r.name, lvl, sub, act: right, more, attr: attn.trim() || undefined })
  }

  /** Sözlük: terim adı düğmesi + gizli açıklama (yeni oyuncu için tek cümle). */
  private glossBlock(term: 'heat' | 'torpil' | 'ipo' | 'payback' | 'lobby'): string {
    const open = this.glossOpen.has(term)
    const names: Record<string, string> = {
      heat: i18n.t('ref_empire_term_heat'), torpil: i18n.t('ref_empire_term_torpil'), ipo: i18n.t('ref_empire_term_ipo'),
      payback: i18n.t('ref_empire_term_payback'), lobby: i18n.t('ref_empire_term_lobby'),
    }
    const texts: Record<string, string> = {
      heat: i18n.t('ref_empire_gloss_heat'), torpil: i18n.t('ref_empire_gloss_torpil'), ipo: i18n.t('ref_empire_gloss_ipo'),
      payback: i18n.t('ref_empire_gloss_payback'), lobby: i18n.t('ref_empire_gloss_lobby'),
    }
    return `<button type="button" class="ref-emp-gloss-btn" data-gloss="${term}" aria-expanded="${open}"><span aria-hidden="true">ⓘ</span> ${fmt('ref_empire_gloss_what_fmt', { term: names[term]! })}</button><div class="ref-emp-gloss" ${open ? '' : 'hidden'}>${texts[term]}</div>`
  }

  /** Bölüm satırları: yalnız alınabilirler (en iyi 3) + "tümünü göster"; alınabilir yoksa hepsi. Sahip olunanlar açılır. */
  private rowsBody(key: string, rows: Row[], prefix = ''): string {
    const sorted = RefEmpirePage.sortRows(rows)
    const maxed = sorted.filter(r => r.maxed)
    const rest = sorted.filter(r => !r.maxed)
    const aff = rest.filter(r => r.afford || r.task?.ready)
    const all = this.showAll.has(key) || aff.length === 0
    const shown = all ? rest : aff.slice(0, 3)
    let html = prefix + shown.map(r => this.rowHtml(r)).join('')
    if (!all && rest.length > shown.length) {
      html += `<button type="button" class="ref-emp-link" data-show-all="${key}">${fmt('ref_empire_show_all_fmt', { n: rest.length })}</button>`
    } else if (all && aff.length > 0 && rest.length > 3) {
      html += `<button type="button" class="ref-emp-link" data-show-all="${key}">${i18n.t('ref_empire_show_less')}</button>`
    }
    if (maxed.length) {
      const open = this.ownedOpen.has(key)
      html += `<button type="button" class="ref-emp-link ref-emp-owned-toggle" data-owned-toggle="${key}" aria-expanded="${open}">${fmt('v4_emp_owned_toggle_fmt', { n: maxed.length })} ${open ? '▴' : '▾'}</button>`
      if (open) html += `<div class="ref-emp-rows ref-emp-owned">${maxed.map(r => this.rowHtml(r)).join('')}</div>`
    }
    return html
  }

  private buildManage(): void {
    const wrap = this.tabs.section('manage')
    wrap.innerHTML = ''
    const s = this.state
    if (!s) { wrap.appendChild(demoBanner(i18n.t('ref_empire_rnd_preview_note'))); return }

    const { depts, res, upg } = this.collectRows(s)
    const income = dailyNetIncomeOf(s) // aynı kaynak kabuk üst çubuğu (Günlük net gelir)

    // ── Son satın alma onayı ──
    if (this.lastResult && Date.now() < this.lastResult.until) {
      const b = document.createElement('div')
      b.className = 'ref-emp-result'
      b.setAttribute('role', 'status')
      b.textContent = this.lastResult.text
      wrap.appendChild(b)
    }

    // ── Hazır departman görevleri (dikkat) ──
    const readyTasks = DEPARTMENTS.filter(d => s.departmentTaskReady(d.id))
    if (readyTasks.length > 0) {
      const tc = document.createElement('div')
      tc.className = 'ref-emp-tasks'
      tc.innerHTML = `<div class="ref-emp-rec__tag">🎁 ${plural('v4_fp_dept_ready_one_fmt', 'v4_fp_dept_ready_other_fmt', readyTasks.length)}</div>${readyTasks.map(d => `
        <div class="ref-emp-task" data-att="reward_department" data-att-sub="${d.id}">
          <span class="ref-emp-task__txt"><b>${ico('imparatorluk-departmanlari', d.id, 28, d.emoji, 'emp-inl')}${departmentName(d)}</b><small>${i18n.t('ref_empire_task_reward')}</small></span>
          <button type="button" class="ref-emp-buy" data-claim-dept="${d.id}">${i18n.t('ref_rw_claim')}</button>
        </div>`).join('')}`
      wrap.appendChild(tc)
    }

    // ── Sıradaki öneri / hedef ──
    wrap.appendChild(this.buildRecommendation(s, [...depts, ...res, ...upg], income))

    // ── Özet satırı (tek satır) ──
    const firmCount = Object.values(s.producers).filter(c => c > 0).length
    const deptCount = DEPARTMENTS.filter(d => (s.departments[d.id] ?? 0) > 0).length
    const sum = document.createElement('div')
    sum.className = 'ref-emp-chips'
    // Aynı kaynak kabuğun üst çubuğu (dailyNetIncomeOf): iki ayrı "/gün" değeri ekranda bulunmaz.
    sum.innerHTML = `
      <span>💰 ${i18n.t('ref_dash_total_daily_income_label')} <b>${fmtMoney(dailyNetIncomeOf(s))}</b>${i18n.t('ref_empire_per_day_suffix')}</span>
      <span>🏢 <b>${firmCount}</b></span>
      <span>🏛️ <b>${deptCount}/${DEPARTMENTS.length}</b></span>
      <span>🏙️ <b>${s.cities.unlocked.length}/${s.cityPath().length}</b></span>`
    wrap.appendChild(sum)

    // ── Departmanlar ──
    const buyableD = depts.filter(r => r.afford).length
    wrap.appendChild(this.section('dept', i18n.t('ref_empire_departments_title'),
      buyableD > 0 ? fmt('ref_empire_sec_affordable_fmt', { n: buyableD, total: depts.length }) : `${depts.length}`,
      this.rowsBody('dept', depts), buyableD > 0 || readyTasks.length > 0, buyableD > 0 || readyTasks.length > 0))

    // ── Ar-Ge ──
    const buyableR = res.filter(r => r.afford).length
    wrap.appendChild(this.section('res', i18n.t('ref_empire_research_tree_title'),
      buyableR > 0 ? fmt('ref_empire_sec_affordable_fmt', { n: buyableR, total: res.length }) : `${res.length}`,
      this.rowsBody('res', res), buyableR > 0, buyableR > 0))

    // ── Yükseltmeler ──
    // Hepsi alındıysa açık bir "bitti" durumu ve sonraki adım (IPO / prestij) gösterilir.
    const buyableU = upg.filter(r => r.afford).length
    const ownedU = upg.filter(r => r.maxed).length
    const allBought = upg.length > 0 && ownedU === upg.length
    const allBoughtHtml = allBought ? `
      <div class="ref-emp-allbought" role="status">
        <div class="ref-emp-rec__tag">✓ ${i18n.t('v4_emp_all_upg_title')}</div>
        <div class="ref-emp-rec__fx">${i18n.t('v4_emp_all_upg_desc')}</div>
        <button type="button" class="ref-emp-buy ref-emp-buy--lg" data-nav="market" data-nav-sub="ins">${i18n.t('v4_emp_all_upg_go_btn')}</button>
      </div>` : ''
    wrap.appendChild(this.section('upg', i18n.t('ref_empire_upgrades_title'),
      buyableU > 0 ? fmt('ref_empire_sec_affordable_fmt', { n: buyableU, total: upg.length }) : allBought ? `${ownedU}/${upg.length}` : `${upg.length}`,
      this.rowsBody('upg', upg, allBoughtHtml), buyableU > 0 || allBought, buyableU > 0))

    // ── Yatırımlar (Firmalar sayfasındaki "İmparatorluk yatırımları"na yönlendirir) ──
    wrap.appendChild(this.buildInvestments(s))

    // ── Kademe verimliliği (geç oyun): yatırımların altında; kilit açılmadan görünmez ──
    const te = this.tierEffHtml(s)
    if (te) wrap.appendChild(this.section('tier', i18n.t('v4_emp_tier_title'), te.count, te.body, false))
  }

  /** Kademe verimliliği satırları. Kilitliyse boş (bölüm hiç çizilmez). */
  private tierEffHtml(s: GameState): { count: string; body: string } | null {
    const tiers = [...new Set(PRODUCERS.map(p => p.tier))].sort((a, b) => a - b)
    const sts = tiers.map(t => s.tierEfficiencyStatus(t))
    if (sts.every(st => st.reason === 'locked')) return null
    const rows = sts.map(st => {
      const name = fmt('v4_emp_tier_fmt', { n: st.tier })
      const lvl = `${st.level}/${st.max}`
      const can = st.reason === null
      let sub: string
      if (st.reason === 'locked') sub = i18n.t('v4_emp_tier_locked')
      else if (st.reason === 'maxed') sub = i18n.t('ref_empire_dept_badge_max')
      else if (st.reason === 'no_firm') sub = i18n.t('v4_emp_tier_no_firm')
      else if (st.reason === 'money') sub = this.missing(s, st.cost)
      else sub = fmt('v4_emp_tier_gain_fmt', { gain: fmtMoney(st.gainPerDay) })
      const act = st.reason === 'maxed'
        ? `<span class="ref-emp-tag max">${i18n.t('ref_empire_dept_badge_max')}</span>`
        : `<button type="button" class="ref-emp-buy" data-tier-eff="${st.tier}" data-quote="${st.cost}" ${can ? '' : 'disabled'}>${can ? '' : '🔒 '}${fmtMoney(st.cost)}</button>`
      return this.lineRow({
        // Kademe verimliliği asla "en iyi hamle" gibi vurgulanmaz (is-buy vurgusu yok); alım düğmesi yeter.
        key: `te:${st.tier}`, cls: st.reason === 'maxed' ? 'is-max' : 'is-tier', icon: '🏭', name, lvl,
        sub, act, more: `<div class="ref-emp-row__fx">${i18n.t('v4_emp_tier_hint')}</div>`,
      })
    }).join('')
    const bought = sts.filter(st => st.level > 0).length
    return { count: `${bought}/${sts.length}`, body: `<div class="ref-emp-meta">${i18n.t('v4_emp_tier_hint')}</div><div class="ref-emp-rows">${rows}</div>` }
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
        <div class="ref-emp-rec__tag">⭐ ${i18n.t('hp_empire_pick_title')}</div>
        <div class="ref-emp-rec__name">${best.icon} ${best.name}</div>
        <div class="ref-emp-rec__fx">${best.fx}</div>
        <div class="ref-emp-rec__meta">${this.paybackText(best.payback)}</div>
        ${this.glossBlock('payback')}
        <button type="button" class="ref-emp-buy ref-emp-buy--lg" ${attr}>${i18n.t('ref_empire_buy_now')} · ${fmtMoney(best.cost)}</button>`
      return card
    }
    // Karşılanabilir bir öneri yok → en yakın hedef (gelir artıran, en erken alınabilir).
    // Sahip olunan firma varken "ilk işletmeni kur" asla gösterilmez: gelir 0 olsa bile hedef/sonraki adım gösterilir.
    const ownsFirm = Object.values(s.producers).some(c => c > 0)
    const goals = live.filter(r => !r.afford && r.delta > 0.5).sort((a, b) => a.cost - b.cost)
    const goal = goals[0]
    if (goal && (income > 0 || ownsFirm)) {
      card.classList.add('goal')
      card.innerHTML = `
        <div class="ref-emp-rec__tag">🎯 ${i18n.t('ref_empire_next_goal_title')}</div>
        <div class="ref-emp-rec__name">${goal.icon} ${goal.name}</div>
        <div class="ref-emp-rec__fx">${goal.fx}</div>
        ${this.progHtml('m', goal.cost)}`
      return card
    }
    if (ownsFirm) {
      // Firma var, bu sekmede alınacak bir şey kalmadı: gerçek bir sonraki adımı göster.
      const ipo = s.ipoAdvice()
      card.classList.add('goal')
      if (ipo.ready) {
        card.innerHTML = `
          <div class="ref-emp-rec__tag">🎯 ${i18n.t('ref_empire_next_goal_title')}</div>
          <div class="ref-emp-rec__name">📈 ${i18n.t('v4_emp_rec_ipo_title')}</div>
          <div class="ref-emp-rec__fx">${fmt('v4_emp_rec_ipo_fx_fmt', { pct: String(Math.round(ipo.gainPct)) })}</div>
          <button type="button" class="ref-emp-buy ref-emp-buy--lg" data-nav="market" data-nav-sub="ins">${i18n.t('v4_emp_rec_ipo_btn')}</button>`
        return card
      }
      card.innerHTML = `
        <div class="ref-emp-rec__tag">🎯 ${i18n.t('ref_empire_next_goal_title')}</div>
        <div class="ref-emp-rec__name">${i18n.t('v4_emp_rec_done_title')}</div>
        <div class="ref-emp-rec__fx">${i18n.t('v4_emp_rec_done_fx')}</div>
        <button type="button" class="ref-emp-buy ref-emp-buy--lg" data-nav="firms">${i18n.t('v4_emp_rec_done_btn')}</button>`
      return card
    }
    // Hiç firma yok: yeni oyuncu — gelir kaynağına / ilk firmaya yönlendir
    const hasJob = s.career.jobId != null || s.career.isEntrepreneur
    // Firmalar henüz kilitliyse "işletmelere git" kilitli bir sayfaya götürürdü: önce kariyer hamleleri.
    const firmsOpen = s.firmsPurchaseUnlocked()
    const toFirms = hasJob && firmsOpen
    card.classList.add('start')
    card.innerHTML = `
      <div class="ref-emp-rec__tag">🎯 ${i18n.t('ref_empire_next_goal_title')}</div>
      <div class="ref-emp-rec__name">${i18n.t(toFirms ? 'ref_empire_goal_firms_title' : hasJob ? 'hp_empire_goal_moves_title' : 'ref_empire_goal_job_title')}</div>
      <div class="ref-emp-rec__fx">${i18n.t(toFirms ? 'hp_empire_goal_firms_desc' : hasJob ? 'hp_empire_goal_moves_desc' : 'ref_empire_no_income_goal')}</div>
      <button type="button" class="ref-emp-buy ref-emp-buy--lg" data-nav="${toFirms ? 'firms' : 'career'}">${i18n.t(toFirms ? 'ref_empire_go_firms' : 'ref_empire_go_career')}</button>`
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
      { id: 'futbol',  icon: '⚽', name: i18n.t('ref_empire_cat_football'),    owned: sportOwned },
      { id: 'siyaset', icon: '🏛️', name: i18n.t('ref_empire_cat_politics'),    owned: politicsOwned },
      { id: 'yeralti', icon: '🔥', name: i18n.t('ref_empire_cat_underground'), owned: darkOwned },
      { id: 'luks',    icon: '💎', name: i18n.t('ref_empire_cat_luxury'),      owned: luxOwned },
      { id: 'bilim',   icon: '🔬', name: i18n.t('ref_empire_cat_science'),     owned: sciOwned },
      { id: 'finans',  icon: '📊', name: i18n.t('ref_empire_cat_finance'),     owned: finOwned },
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
          <span class="ref-empire-cat-card__ico">${ico('imparatorluk-kategorileri', c.id, 40, c.icon)}</span>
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
        const heat = Math.round(s.illegalHeat)
        const heatFill = heat < 30 ? 'high' : heat < 60 ? 'medium' : 'low'
        body += `<div class="ref-dark-card">
          <div class="ref-dark-card__row"><span>${i18n.t('ref_empire_police_heat_label')}</span><span>${heat}%</span></div>
          <div class="ref-perf-track"><div class="ref-perf-fill ${heatFill}" style="width:${heat}%"></div></div>
          <div class="ref-dark-card__ops">${darkOwned.map(p => `<span class="ref-dark-tag">${p.emoji} ${producerName(p)} (${s.producers[p.id]})</span>`).join('')}</div>
          ${this.glossBlock('heat')}
        </div>`
        body += this.undergroundTreeHtml(s)
      }
      if (sportOwned.length > 0) body += this.footballHtml(s)
      if (active.length < cats.length) {
        body += `<button type="button" class="ref-emp-link" data-nav="firms" data-nav-sub="empire">${i18n.t('ref_empire_invest_more_cta')} →</button>`
      }
    }
    const hot = this.investAffordable(s)
    return this.section('inv', i18n.t('ref_empire_investments_title'),
      hot > 0 ? fmt('ref_empire_sec_affordable_fmt', { n: hot, total: this.investTotal(s) }) : `${active.length}/${cats.length}`,
      body, hot > 0, hot > 0)
  }

  /** Futbol + yeraltı ağacında şu an satın alınabilir yükseltme sayısı. */
  private investAffordable(s: GameState): number {
    let n = 0
    for (const c of s.empire.football) {
      if (s.money >= stadiumUpgradeCost(c.stadiumLevel)) n++
      if (c.leagueLevel < 4 && canUpgradeLeague(c) && s.money >= leagueUpgradeCost(c.leagueLevel)) n++
    }
    if (PRODUCERS.some(p => (p.category === 'dark' || p.illegal) && (s.producers[p.id] ?? 0) > 0)) {
      for (const node of UNDERGROUND_TREE_NODES) {
        const c = s.undergroundTreeNodeCost(node.id)
        if (c !== null && s.money >= c) n++
      }
    }
    return n
  }

  private investTotal(s: GameState): number {
    let n = s.empire.football.length * 2
    if (PRODUCERS.some(p => (p.category === 'dark' || p.illegal) && (s.producers[p.id] ?? 0) > 0)) n += UNDERGROUND_TREE_NODES.length
    return n
  }

  /** Beklenen günlük maç geliri (motorun kendi simülasyonundan; sabit sayı kopyalanmaz). */
  private fbExpected(club: FootballClubState): number {
    const key = `${club.leagueLevel}:${club.stadiumLevel}`
    const hit = this.fbCache.get(key)
    if (hit !== undefined) return hit
    let sum = 0
    const n = 2000
    for (let i = 0; i < n; i++) sum += simulateMatch(club).bonus
    const v = Math.round(sum / n / 10) * 10
    this.fbCache.set(key, v)
    return v
  }

  private footballHtml(s: GameState): string {
    const rows: string[] = []
    for (const club of s.empire.football) {
      const def = footballClubDef(club.clubId)
      const name = def ? producerName(def) : club.clubId
      const lm = club.lastMatch
      const last = lm
        ? fmt('ref_empire_fb_last_match_fmt', { score: lm.score, bonus: fmtMoney(lm.bonus), fans: lm.fanGain })
        : i18n.t('ref_empire_fb_no_match')
      rows.push(this.lineRow({
        key: `fb:${club.clubId}`, cls: 'is-info', icon: def?.emoji ?? '⚽', name, lvl: leagueName(club.leagueLevel),
        sub: fmt('ref_empire_fb_fans_wins_fmt', { fans: club.fanBase.toLocaleString(), wins: club.wins }),
        act: '', more: `<div class="ref-emp-row__fx">${last}</div>`,
      }))
      // Stadyum
      const sCost = stadiumUpgradeCost(club.stadiumLevel)
      const from = this.fbExpected(club)
      const to = this.fbExpected({ ...club, stadiumLevel: club.stadiumLevel + 1 })
      const sOk = s.money >= sCost
      rows.push(this.lineRow({
        key: `fbs:${club.clubId}`, cls: sOk ? 'is-buy' : 'is-wait', icon: '🏟️', name: i18n.t('ref_empire_fb_stadium_name'),
        lvl: fmt('ref_empire_fb_stadium_lv_fmt', { n: club.stadiumLevel }),
        sub: sOk ? fmt('ref_empire_fb_stadium_fx_fmt', { from: fmtMoney(from), to: fmtMoney(to) }) : this.missing(s, sCost),
        act: `<button type="button" class="ref-emp-buy" data-action="fb_stadium:${club.clubId}" ${sOk ? '' : 'disabled'}>${sOk ? '' : '🔒 '}${fmtMoney(sCost)}</button>`,
        more: sOk ? '' : `<div class="ref-emp-row__fx">${fmt('ref_empire_fb_stadium_fx_fmt', { from: fmtMoney(from), to: fmtMoney(to) })}</div>`,
      }))
      // Lig
      if (club.leagueLevel >= 4) {
        rows.push(this.lineRow({ key: `fbl:${club.clubId}`, cls: 'is-max', icon: '🏆', name: i18n.t('ref_empire_fb_league_name'), sub: i18n.t('ref_empire_fb_league_max'), act: `<span class="ref-emp-tag max">${i18n.t('ref_empire_dept_badge_max')}</span>`, more: '' }))
      } else {
        const lCost = leagueUpgradeCost(club.leagueLevel)
        const req = leagueUpgradeRequirements(club)
        const reqOk = canUpgradeLeague(club)
        const ok = reqOk && s.money >= lCost
        const dI = this.measure(s, () => { club.leagueLevel++; return () => { club.leagueLevel-- } })
        const reqTxt = fmt('ref_empire_fb_league_req_fmt', { fans: `${club.fanBase.toLocaleString()}/${req.minFans.toLocaleString()}`, wins: `${club.wins}/${req.minWins}` })
        const sub = !reqOk ? reqTxt : s.money >= lCost ? fmt('ref_empire_fb_league_fx_fmt', { amount: fmtMoney(Math.round(dI)) }) : this.missing(s, lCost)
        rows.push(this.lineRow({
          key: `fbl:${club.clubId}`, cls: ok ? 'is-buy' : 'is-wait', icon: '📈', name: i18n.t('ref_empire_fb_league_name'),
          lvl: fmt('ref_empire_fb_league_up_fmt', { from: leagueName(club.leagueLevel), to: leagueName(club.leagueLevel + 1) }), sub,
          act: `<button type="button" class="ref-emp-buy" data-action="fb_league:${club.clubId}" ${ok ? '' : 'disabled'}>${ok ? '' : '🔒 '}${fmtMoney(lCost)}</button>`,
          more: `<div class="ref-emp-row__fx">${fmt('ref_empire_fb_league_fx_fmt', { amount: fmtMoney(Math.round(Math.max(0, dI))) })}</div><div class="ref-emp-row__fx">${reqTxt}</div>`,
        }))
      }
    }
    return `<div class="ref-emp-subhead">⚽ ${i18n.t('ref_empire_cat_football')}</div><div class="ref-emp-rows">${rows.join('')}</div>`
  }

  private undergroundTreeHtml(s: GameState): string {
    const rows = UNDERGROUND_TREE_NODES.map((node) => {
      const lv = s.undergroundTree[node.id] ?? 0
      const nodeCost = s.undergroundTreeNodeCost(node.id)   // null = son seviyede
      const maxed = nodeCost === null
      const cost = nodeCost ?? 0
      const ok = !maxed && s.money >= cost
      const name = tRaw(`ref_empire_ugn_${node.id}`) ?? node.name
      const fx = (tRaw(`ref_empire_ugd_${node.id}`) ?? node.description).replace('{pct}', String(Math.round(node.effectPerLevel * 100)))
      return this.lineRow({
        key: `ug:${node.id}`, cls: maxed ? 'is-max' : ok ? 'is-buy' : 'is-wait', icon: ico('yer-alti-agaci', node.id, 40, node.emoji), name,
        lvl: fmt('ref_empire_research_level_fmt', { level: lv, max: node.maxLevel }),
        sub: maxed ? '' : ok ? fx : this.missing(s, cost),
        act: maxed ? `<span class="ref-emp-tag max">${i18n.t('ref_empire_dept_badge_max')}</span>`
          : `<button type="button" class="ref-emp-buy" data-action="ug_tree:${node.id}" ${ok ? '' : 'disabled'}>${ok ? '' : '🔒 '}${fmtMoney(cost)}</button>`,
        more: `<div class="ref-emp-row__fx">${fx}</div>`,
      })
    }).join('')
    return `<div class="ref-emp-subhead">🕶️ ${i18n.t('ref_empire_ug_title')}</div><div class="ref-emp-rows">${rows}</div><div class="ref-emp-meta">${i18n.t('ref_empire_ug_note')}</div>`
  }

  /* ── 🏙️ ŞEHİR HARİTASI ─────────────────────────────────────────────── */

  /** Eski 5 şehrin "açılış bonusu" çipleri (kazanılmış hak; yeni şehirlerde yok). */
  private legacyChips(id: CityId): string {
    const def = EXPANSION_CITIES.find((c) => c.id === id)
    if (!def?.categoryBonuses) return ''
    return Object.entries(def.categoryBonuses).map(([cat, val]) =>
      `<span class="cc-chip">+%${Math.round(val * 100)} ${categoryLabel(cat)}</span>`).join('')
  }

  /** Açılış koşulları: canlı ilerleme çubukları (para/itibar/IPO) + pay ve sıra satırları. */
  private cityReqRows(st: CityUnlockStatus): string {
    const bar = (label: string, body: string): string => `<div class="ref-emp-req"><span class="ref-emp-req__lbl">${label}</span>${body}</div>`
    return st.reqs.map((r) => {
      switch (r.kind) {
        case 'money': return bar(i18n.t('city2_req_money'), this.progHtml('m', r.need))
        case 'rep': return bar(i18n.t('city2_req_rep'), this.progHtml('r', r.need))
        case 'ipo': return bar(i18n.t('city2_req_ipo'), this.progHtml('i', r.need)) + this.glossBlock('ipo')
        case 'share': {
          const pct = Math.max(0, Math.min(100, Math.round((r.have / r.need) * 100)))
          return bar(fmt('city2_req_share', { city: cityLabel(r.cityId as CityId) }),
            `<div class="cc-prog${r.ok ? ' met' : ''}"><div class="cc-prog__bar"><i style="width:${pct}%"></i></div><div class="cc-prog__txt">${r.ok ? '✓ ' : ''}${r.have}% / ${r.need}%</div></div>`)
        }
        default: return `<div class="cc-missing">${fmt('city2_req_order', { city: cityLabel(r.cityId as CityId) })}</div>`
      }
    }).join('')
  }

  private cityMissingList(st: CityUnlockStatus): string {
    return st.reqs.filter((r) => !r.ok).map((r) => {
      switch (r.kind) {
        case 'money': return fmtMoney(Math.ceil(r.need - r.have))
        case 'rep': return `${Math.ceil(r.need - r.have)} ${i18n.t('city2_req_rep')}`
        case 'ipo': return `${i18n.t('city2_req_ipo')} ${r.need}`
        case 'share': return fmt('city2_req_share', { city: cityLabel(r.cityId as CityId) }) + ` ${r.need}%`
        default: return fmt('city2_req_order', { city: cityLabel(r.cityId as CityId) })
      }
    }).join(' · ')
  }

  /** "Sıradaki" satırı: motorun cityNextStep() çıktısı, tek cümle + varsa tek düğme. */
  private cityStepHtml(s: GameState, step: CityStep): string {
    const name = (id: CityId): string => cityLabel(id)
    let text = ''
    let extra = ''
    let attr = ''
    switch (step.kind) {
      case 'unlock': {
        text = fmt('city2_step_unlock', { city: name(step.cityId), cost: fmtMoney(step.cost) })
        extra = `<button class="cc-btn" type="button" data-action="unlock_city:${step.cityId}" data-quote="${step.cost}" data-n="${step.cost}"><span class="cc-btn__l1">${fmt('city2_unlock_btn', { cost: fmtMoney(step.cost) })}</span></button>`
        if (this.attnHas('city_unlock', step.cityId)) attr = ` data-att="city_unlock" data-att-sub="${step.cityId}"`
        break
      }
      case 'save': {
        text = fmt('city2_step_save', { city: name(step.cityId), missing: fmtMoney(Math.ceil(step.missing)) })
        const cost = s.cityUnlockStatus(step.cityId).cost
        extra = `<div class="cc-step__reqs"><div class="ref-emp-req"><span class="ref-emp-req__lbl">${i18n.t('city2_req_money')}</span>${this.progHtml('m', cost)}</div></div>`
        break
      }
      case 'branches':
        text = fmt('city2_step_branches', { city: name(step.cityId), n: step.n, target: step.targetPct })
        extra = `<button class="cc-btn" type="button" data-city-open="${step.cityId}"><span class="cc-btn__l1">${i18n.t('city2_step_btn')}</span></button>`
        break
      case 'firms':
        text = fmt('city2_step_firms', { city: name(step.cityId), n: step.more, target: step.targetPct, units: BRANCH_MIN_UNITS })
        extra = `<button class="cc-btn" type="button" data-city-open="${step.cityId}"><span class="cc-btn__l1">${i18n.t('city2_step_btn')}</span></button>`
        break
      case 'order':
        text = fmt('city2_step_order', { prev: name(step.prevId) })
        break
      case 'rep':
        text = fmt('city2_step_rep', { city: name(step.cityId), need: step.need, have: step.have })
        extra = `<div class="cc-step__reqs"><div class="ref-emp-req"><span class="ref-emp-req__lbl">${i18n.t('city2_req_rep')}</span>${this.progHtml('r', step.need)}</div></div>`
        break
      case 'ipo':
        text = fmt('city2_step_ipo', { city: name(step.cityId), need: step.need, have: step.have })
        break
      default:
        text = i18n.t('city2_step_done')
    }
    return `<div class="cc-step"${attr}>
      <div class="cc-step__txt" data-step="${step.kind}"><span aria-hidden="true">🎯</span> ${text}</div>
      ${extra}
    </div>`
  }

  private openCityCard(s: GameState, meta: CityMeta, incomes: Map<string, number>, attSub: string | null): string {
    const info = s.cityShare(meta.id)
    const n = s.cityBranches(meta.id).length
    const income = incomes.get(meta.id) ?? 0
    const hq = s.cities.activeCity === meta.id
    const name = cityLabel(meta.id)
    const stateTxt = hq ? i18n.t('city2_hq') : i18n.t('city2_state_open')
    const scrim = `<div class="cc-card__scrim-row"><span class="cc-card__name">${escapeHtml(name)}</span><span class="cc-card__state">${stateTxt}</span></div>`
    const lead = info.tier >= 3 ? i18n.t('city2_dominant') : info.tier >= 2 ? i18n.t('city2_leader') : ''
    const att = attSub ? ` data-att="city_branch" data-att-sub="${attSub}"` : ''
    return `<div class="cc-card cc-card--open${hq ? ' cc-card--hq' : ''}" role="button" tabindex="0" data-city-open="${meta.id}" data-pct="${info.pct}" aria-label="${escapeHtml(name)}"${att}>
      <div class="cc-card__cover">${artCover({ group: meta.art.group, id: meta.art.id, fallback: meta.emoji, scrim })}</div>
      <div class="cc-card__body">
        ${shareBarHtml(info, { compact: true })}
        <div class="cc-card__row">
          <span>${fmt('city2_share_pct', { pct: info.pct })}</span>
          ${lead ? `<span class="cc-lead">★ ${lead}</span>` : ''}
          <span>${fmt('city2_n_branches', { n })}</span>
          <b data-n="${income}">${fmt('city2_per_day', { amount: fmtMoney(income) })}</b>
        </div>
        ${this.legacyChips(meta.id) ? `<div class="cc-card__row">${this.legacyChips(meta.id)}</div>` : ''}
      </div>
    </div>`
  }

  private nextCityCard(s: GameState, meta: CityMeta): string {
    const st = s.cityUnlockStatus(meta.id)
    const name = cityLabel(meta.id)
    const can = st.ok
    const scrim = `<div class="cc-card__scrim-row"><span class="cc-card__name">🔒 ${escapeHtml(name)}</span><span class="cc-card__state">${can ? i18n.t('city2_state_can') : i18n.t('city2_state_locked')}</span></div>`
    const att = this.attnHas('city_unlock', meta.id) ? ` data-att="city_unlock" data-att-sub="${meta.id}"` : ''
    const sectors = meta.sectors.map((x) => `<span class="cc-chip">★ ${sectorLabel(x)}</span>`).join('')
    const btn = `<button class="cc-btn${can ? '' : ' is-off'}" type="button" data-action="unlock_city:${meta.id}" data-quote="${st.cost}" data-n="${st.cost}" ${can ? '' : 'disabled'}><span class="cc-btn__l1">${fmt('city2_unlock_btn', { cost: fmtMoney(st.cost) })}</span></button>`
    return `<div class="cc-card cc-card--next cc-card--locked" data-city-next="${meta.id}"${att}>
      <div class="cc-card__cover">${artCover({ group: meta.art.group, id: meta.art.id, fallback: '🔒', scrim })}</div>
      <div class="cc-card__next-body">
        <div class="cc-card__row">${sectors}${this.legacyChips(meta.id)}</div>
        <div class="cc-step__reqs">${this.cityReqRows(st)}</div>
        ${btn}
        ${can ? '' : `<div class="cc-missing">${fmt('city2_unlock_missing', { list: this.cityMissingList(st) })}</div>`}
      </div>
    </div>`
  }

  private lockedCityRow(s: GameState, meta: CityMeta): string {
    const st = s.cityUnlockStatus(meta.id)
    return `<div class="cc-row" data-city-locked="${meta.id}">
      <span class="cc-row__lock" aria-hidden="true">🔒</span>
      <span class="cc-row__name">${escapeHtml(cityLabel(meta.id))}</span>
      <span class="cc-row__cond">${fmt('city2_row_cond', { cost: fmtMoney(st.cost), rep: meta.repReq })}</span>
    </div>`
  }

  private mapHtml(s: GameState): string {
    const path = s.cityPath()
    const next = s.nextCityToUnlock()
    const incomes = s.cityBranchIncomes()
    const attB = this.attn.find((i) => i.kind === 'city_branch')
    const attCity = attB?.sub?.split(':')[0]
    const attSub = attB?.sub ?? null
    const open = s.cities.unlocked.length
    const branches = s.cities.branches?.length ?? 0
    const legacy = s.legacyFranchiseBonus()
    let html = this.cityStepHtml(s, s.cityNextStep())
    html += `<div class="cc-sum">${fmt('city2_summary', { open, total: path.length, branches, income: fmtMoney(s.branchIncomeTotal()) })}</div>`
    if (legacy > 0) html += `<div class="cc-legacy">${fmt('city2_legacy', { pct: Math.round(legacy * 100) })}</div>`
    const regions: { id: 'home' | 'abroad' | 'world'; title: string }[] = [
      { id: 'home', title: fmt('city2_region_home', { country: countryDisplayName(s.country) }) },
      { id: 'abroad', title: i18n.t('city2_region_abroad') },
      { id: 'world', title: i18n.t('city2_region_world') },
    ]
    for (const reg of regions) {
      const list = path.filter((c) => c.region === reg.id)
      if (list.length === 0) continue
      const openN = list.filter((c) => s.cities.unlocked.includes(c.id)).length
      let lastCountry = ''
      const cards = list.map((meta) => {
        let sub = ''
        if (reg.id === 'abroad' && meta.country !== lastCountry) {
          lastCountry = meta.country
          const flag = COUNTRIES.find((c) => c.id === meta.country)?.flag ?? ''
          sub = `<div class="cc-country">${flag} ${escapeHtml(countryDisplayName(meta.country))}</div>`
        }
        let card: string
        if (s.cities.unlocked.includes(meta.id)) card = this.openCityCard(s, meta, incomes, attCity === meta.id ? attSub : null)
        else if (next && next.id === meta.id) card = this.nextCityCard(s, meta)
        else card = this.lockedCityRow(s, meta)
        return sub + card
      }).join('')
      html += `<section class="cc-region" data-region="${reg.id}">
        <div class="cc-region__head"><h3>${reg.title}</h3><span>${openN}/${list.length}</span></div>
        <div class="cc-path">${cards}</div></section>`
    }
    return html
  }

  private buildWorld(): void {
    const wrap = this.tabs.section('world')
    wrap.innerHTML = ''
    const s = this.state
    if (!s) { wrap.appendChild(demoBanner(i18n.t('ref_empire_demo_city_panel'))); return }

    // ── Harita: sıradaki adım + bölgelere ayrılmış şehir yolu ──
    const map = document.createElement('div')
    map.className = 'cc-map ref-cities-journey'
    map.innerHTML = this.mapHtml(s)
    wrap.appendChild(map)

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
          <span class="ref-torpil-row__ico">${face('network-kisileri', def.id, 48, def.emoji)}</span>
          <div class="ref-torpil-row__main">
            <div class="ref-torpil-row__name">${torpilName(def)} <small>· ${torpilRole(def)}</small></div>
            <div class="ref-torpil-row__desc">${torpilDesc(def)}</div>
          </div>
          ${right}
        </div>`
    }).join('')
    const activeTorpil = s.torpil.filter(t => t.active).length
    wrap.appendChild(this.section('torpil', i18n.t('ref_empire_torpil_section_title'), `${activeTorpil}/${TORPIL_CONTACTS.length}`, `${this.glossBlock('torpil')}<div class="ref-torpil-panel">${torpil}</div>`, false))

    // ── Rüşvet & Koruma ──
    const heat = Math.round(s.illegalHeat)
    // Bedeller motorun undergroundActionCost'undan (tahsil edilenle aynı sayı).
    const bribeCost = Math.floor(s.undergroundActionCost('bribe'))
    const lawyerCost = Math.round(s.undergroundActionCost('lawyer'))
    // Nedenler motorun canUseUnderground'undan gelir (bekleme / ısı yok / yasa dışı iş yok / para yetmiyor).
    const why = (id: 'bribe' | 'lawyer', cost: number): string => {
      const c = s.canUseUnderground(id)
      if (c.ok) return ''
      return this.undergroundReason(s, id, c.reason ?? '', cost)
    }
    const bribeWhy = why('bribe', bribeCost)
    const lawyerWhy = why('lawyer', lawyerCost)
    const bribeLabel = fmt('ref_empire_bribe_button_fmt', { cost: bribeCost > 0 ? fmtMoney(bribeCost) : '—' })
    const lawyerLabel = fmt('ref_empire_lawyer_button_fmt', { cost: fmtMoney(lawyerCost) })
    const rushvet = `
      <div class="ref-rushvet-panel">
        <div class="ref-dark-card__row"><span>${i18n.t('ref_empire_police_heat_label')}</span><span>${heat}%</span></div>
        <div class="ref-perf-track"><div class="ref-perf-fill ${heat < 30 ? 'high' : heat < 60 ? 'medium' : 'low'}" style="width:${heat}%"></div></div>
        ${this.glossBlock('heat')}
        <div class="ref-rushvet-actions">
          <div class="ref-rushvet-act">
            ${this.confirmBtn('ref-world-btn danger', 'bribe', bribeLabel, `✔ ${i18n.t('ref_empire_confirm_btn')}`, !!bribeWhy)}
            ${bribeWhy ? `<div class="ref-emp-act__txt">${bribeWhy}</div>` : ''}
          </div>
          <div class="ref-rushvet-act">
            ${this.confirmBtn('ref-world-btn', 'lawyer', lawyerLabel, `✔ ${i18n.t('ref_empire_confirm_btn')}`, !!lawyerWhy)}
            ${lawyerWhy ? `<div class="ref-emp-act__txt">${lawyerWhy}</div>` : ''}
          </div>
        </div>
        <div class="ref-rushvet-note">${i18n.t('ref_empire_bribe_note')}</div>
        ${this.heatShieldHtml(s)}
        ${this.undergroundMarketHtml(s)}
      </div>`
    wrap.appendChild(this.section('bribe', i18n.t('ref_empire_bribe_section_title'), `${heat}%`, rushvet, false))
    this.applyArmed()
  }

  /** Isı kalkanı: motorun heatShieldStatus()'u (bedel, kalan süre, bekleme, neden). */
  private heatShieldHtml(s: GameState): string {
    const st = s.heatShieldStatus()
    const why = st.reason === 'active' ? fmt('ref_empire_hs_active_fmt', { time: this.countdownText(st.remainingMs) })
      : st.reason === 'cooldown' ? fmt('ref_empire_cooldown_left_fmt', { time: this.countdownText(st.cooldownMs) })
      : st.reason === 'no_illegal' ? i18n.t('ref_empire_hs_no_illegal')
      : st.reason === 'insufficient' ? this.missing(s, st.cost) : ''
    const label = fmt('ref_empire_hs_btn_fmt', { cost: fmtMoney(st.cost) })
    return `
      <div class="ref-rushvet-act ref-hs">
        <div class="ref-emp-rec__tag">🛡️ ${i18n.t('ref_empire_hs_title')}</div>
        <div class="ref-rushvet-note">${fmt('ref_empire_hs_desc_fmt', { min: String(Math.round(HEAT_SHIELD_DURATION_MS / 60_000)), cool: String(Math.round(HEAT_SHIELD_COOLDOWN_MS / 60_000)) })}</div>
        ${this.confirmBtn('ref-world-btn', 'heat_shield', label, `✔ ${i18n.t('ref_empire_confirm_btn')}`, !st.canActivate)}
        ${why ? `<div class="ref-emp-act__txt" data-hs-why>${why}</div>` : ''}
      </div>`
  }

  /** Yeraltı pazarı: yalnız motorda gerçek etkisi olan (gelir çarpanı) eylemler; günlük bedel ve ısı artışı açıkça yazılır. */
  private undergroundMarketHtml(s: GameState): string {
    const rows = UNDERGROUND_MARKET.filter(d => d.incomeMult).map(d => {
      const st = s.undergroundMarketStatus(d.id)
      const name = i18n.t(`ref_empire_um_${d.id}` as never)
      const eff = `${fmt('ref_empire_um_income_fmt', { pct: String(Math.round((d.incomeMult ?? 0) * 100)) })} · ${fmt('ref_empire_um_cost_fmt', { cost: fmtMoney(st.dailyCost), heat: String(st.heatGain) })}`
      const btn = st.active
        ? `<button class="ref-world-btn" type="button" data-action="um_toggle:${d.id}">${i18n.t('ref_empire_um_turn_off')}</button>`
        : this.confirmBtn('ref-world-btn', `um_toggle:${d.id}`, i18n.t('ref_empire_um_turn_on'), `✔ ${i18n.t('ref_empire_confirm_btn')} · ${fmtMoney(st.dailyCost)}`, !st.canToggleOn)
      const why = st.reason === 'insufficient' ? this.missing(s, st.dailyCost) : ''
      return `<div class="ref-rushvet-act ref-um${st.active ? ' on' : ''}">
          <div class="ref-um__head"><b>${ico('yer-alti-pazari', d.id, 32, d.emoji, 'emp-inl')}${name}</b>${st.active ? ` <span class="ref-um__on">${i18n.t('ref_empire_um_active')}</span>` : ''}</div>
          <div class="ref-emp-act__txt">${eff}</div>
          ${btn}
          ${why ? `<div class="ref-emp-act__txt">${why}</div>` : ''}
        </div>`
    }).join('')
    if (!rows) return ''
    return `<div class="ref-um-wrap"><div class="ref-emp-rec__tag">🕶️ ${i18n.t('ref_empire_um_title')}</div><div class="ref-rushvet-note">${i18n.t('ref_empire_um_note')}</div>${rows}</div>`
  }

  /** canUseUnderground nedenini (motor Türkçe metin ya da kod verebilir) oyuncunun dilindeki cümleye çevirir. */
  private undergroundReason(s: GameState, id: 'bribe' | 'lawyer', reason: string, cost: number): string {
    const r = reason.toLowerCase()
    if (/bekleme|cooldown/.test(r)) return fmt('ref_empire_cooldown_left_fmt', { time: this.countdownText(s.undergroundCooldownRemaining(id)) })
    if (/ısı|isi|heat/.test(r)) return i18n.t('ref_empire_bribe_no_heat')
    if (/yasa|illegal|no_illegal/.test(r)) return i18n.t('ref_empire_lawyer_no_illegal')
    if (/para|cost|afford|funds/.test(r)) return this.missing(s, cost)
    return reason || i18n.t('ref_action_failed')
  }

  /* ── ⚔️ RAKİPLER ──────────────────────────────────────────────────── */

  private lobbyCost(s: GameState, rivalId?: string): number { return s.rivalLobbyCost(rivalId) }

  private coopCost(s: GameState): number { return s.rivalCooperateCost() }

  /** Rakip saldırı olaylarının gerçek kapısı (firma sayısı + günlük gelir) — canlı ilerlemeyle. */
  private gateHtml(s: GameState): string {
    if (s.rivalEventsUnlocked()) return ''
    const row = (label: string, kind: PogKind, need: number) =>
      `<div class="ref-emp-req"><span class="ref-emp-req__lbl">${label}</span>${this.progHtml(kind, need)}</div>`
    return `<div class="ref-emp-gate">
      <div class="ref-emp-rec__tag">🛡️ ${i18n.t('ref_empire_rivals_gate_title')}</div>
      <div class="ref-emp-meta">${fmt('hp_rivals_gate_desc', { firms: RIVAL_EVENT_MIN_FIRMS, income: fmtMoney(RIVAL_EVENT_MIN_INCOME_PER_DAY) })}</div>
      <div class="ref-emp-nextcity__reqs">${row(i18n.t('ref_empire_gate_firms'), 'f', RIVAL_EVENT_MIN_FIRMS)}${row(i18n.t('ref_empire_gate_income'), 'n', RIVAL_EVENT_MIN_INCOME_PER_DAY)}</div>
    </div>`
  }

  private missing(s: GameState, cost: number): string {
    return fmt('ref_empire_missing_fmt', { amount: fmtMoney(Math.ceil(cost - s.money)) })
  }

  /** Bir saldırı yanıtının gerçek sonucu: motorun rivalEventOutcome'u (ücretli yanıt hasarı önler; "yok say" = süre dolması). */
  private evOutcome(s: GameState, ev: RivalEvent, resp: RivalEvent['responses'][number] | null) {
    return s.rivalEventOutcome(ev.id, resp ? resp.id : null)
      ?? { cost: resp?.cost ?? 0, moneyDamage: 0, reputationDamage: 0, reputationDelta: 0, totalMoney: resp?.cost ?? 0, waivesDamage: false }
  }

  private evSummary(o: { totalMoney: number; reputationDamage: number; reputationDelta: number }): string {
    const bits: string[] = []
    if (o.totalMoney > 0) bits.push(`−${fmtMoney(Math.round(o.totalMoney))}`)
    const rep = Math.round((o.reputationDelta - o.reputationDamage) * 10) / 10
    if (rep !== 0) bits.push(`${i18n.t('ref_empire_city_kpi_reputation')} ${rep > 0 ? '+' : '−'}${Math.abs(rep)}`)
    return bits.length ? bits.join(' · ') : i18n.t('ref_empire_ev_free')
  }

  private eventHtml(s: GameState, ev: RivalEvent): string {
    const idle = this.evOutcome(s, ev, null)
    const responses = ev.responses.map(r => {
      const o = this.evOutcome(s, ev, r)
      const can = r.cost <= 0 || s.money >= r.cost
      const note = o.waivesDamage
        ? i18n.t('ref_empire_ev_avoids')
        : o.moneyDamage > 0 || o.reputationDamage > 0 ? i18n.t('ref_empire_ev_still_hit') : ''
      const ce = s.rivalEventCityEffect(ev.id, r.id)
      const cityTxt = ce ? `<br>${fmt('city2_ev_city', { city: cityLabel(ce.cityId), from: ce.from, to: ce.to })}` : ''
      // Cevabın rakibe yan etkisi (motorun resolveRivalEvent'iyle aynı kural): tutum değişimi / satın alma.
      const rv = s.rivals.find(x => x.id === ev.rivalId)
      let fx = ''
      if (rv) {
        if (r.id === 'buy_out') fx = i18n.t('fl2_rv_ev_fx_merge')
        else {
          const to = r.id === 'price_war' || r.id === 'legal' ? Math.max(-100, Math.min(0, rv.attitude - 20))
            : r.id === 'alliance' ? Math.min(100, rv.attitude + 30) : rv.attitude
          const d = to - rv.attitude
          if (d !== 0) fx = fmt('fl2_rv_ev_fx_att_fmt', { n: `${d > 0 ? '+' : '−'}${Math.abs(d)}` })
        }
      }
      const txt = `<b>${fmt('ref_empire_ev_total_fmt', { total: this.evSummary(o) })}</b>${note ? `<br>${note}` : ''}${fx ? `<br>${fx}` : ''}${cityTxt}${can ? '' : `<br>${this.missing(s, r.cost)}`}`
      const label = `${r.emoji} ${r.label}`
      const btn = r.cost > 0
        ? this.confirmBtn('ref-world-btn', `rival_event:${ev.id}@${r.id}`, label, `✔ ${i18n.t('ref_empire_confirm_btn')}`, !can)
        : `<button class="ref-world-btn" type="button" data-action="rival_event:${ev.id}@${r.id}" ${can ? '' : 'disabled'}>${label}</button>`
      return `
        <div class="ref-emp-resp${can ? '' : ' off'}">
          ${btn}
          <div class="ref-emp-resp__txt">${txt}</div>
        </div>`
    }).join('')
    return `
      <div class="ref-rival-offer-banner attack" data-att="rival_event">
        <div class="ref-rival-offer-banner__head">⚔️ ${ev.headline}</div>
        <div class="ref-emp-cd" data-exp-day="${ev.expiresAtDay}"></div>
        <div class="ref-rival-offer-banner__msg">${ev.description}</div>
        <div class="ref-emp-damage">${fmt('ref_empire_ev_if_ignored_fmt', { total: this.evSummary(idle) })}</div>
        <div class="ref-emp-resps">${responses}</div>
      </div>`
  }

  /* ── Düşman paneli ─────────────────────────────────────────────── */

  /** Çözüm seçenekleri: bedel ve itibar YALNIZ motorun enemyResolveOptions()'ından (gösterilen = kesilen); ad/açıklama düşman tanımından. */
  private enemyOptions(s: GameState): { method: string; label: string; desc: string; cost: number; rep: number }[] {
    const id = s.mentorEnemy?.enemyId
    if (!id) return []
    const def = enemyDef(id)
    return s.enemyResolveOptions().options.map(e => {
      const o = def.resolveMethods.find(x => x.method === e.method)
      return { method: e.method, label: o ? enemyResolveLabel(id, o) : e.method, desc: o ? enemyResolveDesc(id, o) : '', cost: e.cost, rep: Math.round(s.reputationGainPreview(e.reputationDelta)) }
    })
  }

  /** Düşmanın şu an günlük gelirden aldığı pay: cezayı geçici kaldırıp motordan ölçülür. */
  private enemyLoss(s: GameState): number {
    const m = s.mentorEnemy
    if (!m?.enemyId || m.enemyResolved) return 0
    const i0 = s.baselineIncomePerDay()
    m.enemyResolved = true
    let i1 = i0
    try { i1 = s.baselineIncomePerDay() } finally { m.enemyResolved = false }
    return Math.max(0, i1 - i0)
  }

  private enemyHtml(s: GameState): string {
    const m = s.mentorEnemy
    if (!m?.enemyId) return ''
    const def: EnemyDef = enemyDef(m.enemyId)
    if (m.enemyResolved) {
      return `<div class="ref-emp-enemy done"><div class="ref-emp-enemy__head ref-emp-enemy__who">${face('rakip-kisiler', def.id, 48, def.emoji, 'emp-enemy-face')}<span>${enemyName(def)} · ${i18n.t('enemy_defeated')}</span></div><div class="ref-emp-meta">${i18n.t('ref_empire_enemy_resolved_note')}</div></div>`
    }
    const loss = this.enemyLoss(s)
    const opts = this.enemyOptions(s).map(o => {
      const can = s.money >= o.cost
      const rep = o.rep === 0 ? '±0' : `${o.rep > 0 ? '+' : '−'}${Math.abs(o.rep)}`
      const label = `${o.label} · ${fmtMoney(o.cost)}`
      // Geri dönüş: bedel / günlük kayıp. Kayıp küçükken bedel kötü bir pazarlıktır — söylenir (itibar etkisi ayrı bir kazanç olabilir).
      const days = loss > 0 ? Math.ceil(o.cost / loss) : 0
      const payback = loss <= 0 ? '' : days > 60
        ? `<br><span class="ref-emp-payback bad">${fmt('hp_enemy_payback_bad_fmt', { days: String(days) })}</span>`
        : `<br><span class="ref-emp-payback">${days <= 1 ? i18n.t('ref_empire_payback_lt_day') : fmt('hp_enemy_payback_fmt', { days: String(days) })}</span>`
      return `
        <div class="ref-emp-resp${can ? '' : ' off'}">
          ${this.confirmBtn('ref-world-btn', `enemy_resolve:${o.method}`, label, `✔ ${i18n.t('ref_empire_confirm_btn')} · ${fmtMoney(o.cost)}`, !can)}
          <div class="ref-emp-resp__txt">${o.desc}<br><b>${i18n.t('ref_empire_city_kpi_reputation')} ${rep}</b>${payback}${can ? '' : `<br>${this.missing(s, o.cost)}`}</div>
        </div>`
    }).join('')
    return `
      <div class="ref-emp-enemy" data-att="enemy">
        <div class="ref-rival-offer-banner__head ref-emp-enemy__who">${face('rakip-kisiler', def.id, 56, def.emoji, 'emp-enemy-face')}<span>${enemyName(def)} <small>· ${enemyTitle(def)}</small></span></div>
        <div class="ref-rival-offer-banner__msg">${enemyBackstory(def)}</div>
        <div class="ref-emp-damage">${fmt('enemy_daily_penalty', { pct: Math.round(s.enemyResolveOptions().incomePenaltyPct) })} · ${fmt('ref_empire_enemy_loss_fmt', { amount: fmtMoney(Math.round(loss)) })}</div>
        <div class="ref-emp-meta">${fmt('hp_enemy_after_fmt', { gain: fmtMoney(Math.round(loss)) })}</div>
        <div class="ref-emp-rec__tag ref-emp-enemy__how">${i18n.t('enemy_resolve_methods_title')}</div>
        <div class="ref-emp-resps">${opts}</div>
      </div>`
  }

  private rivalCard(s: GameState, rival: RivalFamilyState, playerNW: number, _lobby: number, coop: number, count: number): string {
    const lobby = this.lobbyCost(s, rival.id)
    const def = RIVAL_FAMILY_DEFS.find(d => d.id === rival.id)
    const att = rival.attitude
    const attPct = Math.max(0, Math.min(100, Math.round((att + 100) / 2)))
    const ahead = rival.netWorth > playerNW
    const gone = rival.relation === 'merged' || rival.relation === 'bankrupt'
    const hostile = !gone && att < 0
    const acquirable = rival.relation === 'bankrupt' && s.canAcquireBankruptRival(rival.id)
    const open = this.rivalOpen.get(rival.id) ?? (acquirable || (!gone && (hostile || count <= 2)))
    const globalLobby = hasMechanic(s.victoryMechanics, 'global_lobby')

    const head = `
      <button type="button" class="ref-rival-card__head" data-rival-toggle="${rival.id}" aria-expanded="${open}">
        <span class="ref-rival-card__emoji">${rival.emoji}</span>
        <div class="ref-rival-card__info">
          <div class="ref-rival-card__name">${def ? rivalFamilyName(def) : rival.name}</div>
          <div class="ref-rival-card__meta">${gone ? (rival.relation === 'merged' ? i18n.t('rival_card_acquired') : (acquirable ? `${i18n.t('rival_card_bankrupt')} · ${fmtMoney(s.bankruptRivalAcquireCost(rival.id))}` : i18n.t('rival_card_bankrupt'))) : `${attitudeLabel(att)} · ${hostile ? i18n.t('ref_empire_rel_attack_risk') : i18n.t('ref_empire_rel_no_attack')}`}</div>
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
      // v5: eylemin şehirlerdeki pay etkisi (motorun uygulayacağı aynı hesap) — en çok 3 şehir.
      const cityLine = (a: 'lobby' | 'coop' | 'merge'): string => {
        const list = s.rivalCityImpact(rival.id, a).filter(x => x.to !== x.from).slice(0, 3)
        return list.length ? `<br>${fmt('city2_rv_cities', { list: list.map(x => `${cityLabel(x.cityId)} ${x.from}% → ${x.to}%`).join(' · ') })}` : ''
      }
      const act = (action: string, cls: string, label: string, cost: number, desc: string, confirm = false) => {
        const can = s.money >= cost
        // Gösterilen fiyat (tam değer) düğmede: motor eski fiyatla işlemi reddeder.
        const quote = `data-quote="${cost}"`
        const btn = confirm
          ? this.confirmBtn(`ref-world-btn sm ${cls}`, `${action}:${rival.id}`, label, `✔ ${i18n.t('ref_empire_confirm_btn')}`, !can, quote)
          : `<button class="ref-world-btn sm ${cls}" type="button" data-action="${action}:${rival.id}" ${quote} ${can ? '' : 'disabled'}>${label}</button>`
        return `<div class="ref-emp-act${can ? '' : ' off'}">
          ${btn}
          <div class="ref-emp-act__txt">${desc}${can ? '' : `<br><b>${this.missing(s, cost)}</b>`}</div></div>`
      }
      body = `
        <div class="ref-rival-relation">
          <span class="ref-rival-relation__lbl">${attitudeLabel(att)}</span>
          <div class="ref-perf-track sm"><div class="ref-perf-fill ${att >= 20 ? 'high' : att >= -20 ? 'medium' : 'low'}" style="width:${attPct}%"></div></div>
        </div>
        <div class="ref-emp-meta">${def ? `${rivalStageLabel(def)} · ${rivalPersonalityLabel(def)}` : ''}</div>
        ${act('rival_lobby', 'danger', fmt('rival_action_lobby', { cost: fmtMoney(Math.round(lobby)) }), lobby,
          fmt('ref_empire_act_lobby_fmt', { from: fmtMoney(Math.round(rival.netWorth)), to: fmtMoney(Math.round(lobbySim.netWorth)), att: attitudeLabel(lobbySim.attitude) }) + cityLine('lobby'))}
        ${act('rival_coop', '', fmt('rival_action_cooperate', { cost: fmtMoney(Math.round(coop)) }), coop,
          fmt('ref_empire_act_coop_fmt', { att: attitudeLabel(coopSim.attitude) }) + (coopSim.relation === 'allied' && rival.relation !== 'allied' ? ` ${i18n.t('ref_empire_act_coop_ally')}` : '') + cityLine('coop'))}
        ${act('rival_merge', 'gold', fmt('rival_action_buy', { cost: fmtMoney(mergeCost) }), mergeCost, i18n.t('ref_empire_act_buy_desc') + cityLine('merge'), true)}
        ${this.glossBlock('lobby')}`
    }
    return `<div class="ref-rival-card ${gone ? 'gone' : ''} ${rival.relation}${open ? ' open' : ''}">${head}<div class="ref-rival-card__body">${body}</div></div>`
  }

  private buildRivals(): void {
    const wrap = this.tabs.section('rivals')
    wrap.innerHTML = ''
    const s = this.state
    if (!s) { wrap.appendChild(demoBanner(i18n.t('ref_empire_demo_rivals_panel'))); return }

    // ── Düşman (görünmez gelir cezası) ──
    const enemyEl = this.enemyHtml(s)
    if (enemyEl) {
      const h = document.createElement('div')
      h.innerHTML = enemyEl
      wrap.appendChild(h.firstElementChild!)
    }

    // ── Bekleyen ittifak teklifi (üstte, sayaçla) ──
    if (s.pendingRivalOffer) {
      const offer = s.pendingRivalOffer
      const banner = document.createElement('div')
      banner.className = 'ref-rival-offer-banner'
      banner.setAttribute('data-att', 'rival_offer')
      banner.innerHTML = `
        <div class="ref-rival-offer-banner__head">🤝 ${offer.rivalName} — ${i18n.t('rival_offer_title')}</div>
        <div class="ref-emp-cd" data-exp-at="${offer.expiresAt}" data-fmt="offer"></div>
        <div class="ref-rival-offer-banner__msg">${offer.message}</div>
        <div class="ref-emp-meta">${(() => { const rv = s.rivals.find(x => x.id === offer.rivalId); return rv ? fmt('fl2_rv_offer_effect_fmt', { att: attitudeLabel(Math.min(100, rv.attitude + 25)) }) : '' })()}</div>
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
    wrap.appendChild(sectionTitle(i18n.t('ref_empire_rival_families'), `${activeRivals.filter(r => r.relation !== 'bankrupt' && r.relation !== 'merged').length} ${i18n.t('ref_empire_rival_active_suffix')}`))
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
    const playerNW = s.empireNetWorth()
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
