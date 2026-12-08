import { ua, starsHtml, demoBanner, fmtMoney, refToast, escapeHtml, dailyNetIncomeOf } from './refShared'
import { i18n, fmt } from '../../i18n'
import type { Translations } from '../../i18n/keys'
import { REF_ASSETS_V2_GENERIC } from './refAssetsV2Generic'
import { RefSubTabs } from './RefSubTabs'
import { artImg, artCover, hasArt, siblingKey, friendKey } from './refArt'
import type { RefPage } from './RefApp'
import { MAX_CHILDREN, type GameState } from '../../game/GameState'
import { VISIT_SIBLING_COST, visitSibling, siblingInheritance } from '../../game/Siblings'
import type { Sibling } from '../../game/Siblings'
import {
  RESIDENCES, VEHICLES, PETS, WELLBEING_ACTIVITIES, HOME_ROOMS,
  lifestyleMonthlyExpense, lifestyleRentalIncome, lifestyleReputationBonus, lifestyleVehicleIncomeMult,
  stressLabelKey, stressIncomePenalty, dailyStressDelta, homeRoomDailyStressReduction, hasHomeRoom,
  residenceName, residenceDesc, vehicleName, vehicleDesc,
  homeRoomName, homeRoomBonus, wellbeingName, wellbeingDesc, petName, petDesc,
  residenceSellValue, vehicleSellValue, defaultRentalIncome, defaultVehicleRentalIncome,
  type ResidenceId, type VehicleId, type PetId, type WellbeingActivityId, type HomeRoomId,
} from '../../game/Lifestyle'
import { TRAVEL_DESTINATIONS, travelName, travelDesc, travelBonus, type TravelDestinationId } from '../../game/Travel'
import { HOBBIES, hobbyMonthlyCost, hobbyName, hobbyBonus, hobbyDesc, type HobbyId } from '../../game/Hobby'
import { gameDay } from '../../game/GameClock'
import {
  DYNASTY_LEGACY_ITEMS, CHILD_EDUCATION_MAX, CHILD_CAREER_EFFECTS, INERT_CHILD_SETTINGS, HEIR_ROLES, CHILD_EDUCATION_PATHS, CHILD_CAREERS, SUCCESSION_START_AGE,
  gameYearsElapsed, childCareerDef, spouseOptionsForPlayer, spouseSatisfactionMult,
  spouseBonusLabel, legacyItemLabel, legacyItemBonusLabel, childCareerName,
  heirRoleDef, heirRoleName, heirRoleDesc, eduPathName, eduPathDesc,
  heirCareerPassiveBonus, spouseProducerBonus, dynastyGenerationBonus,
  type ChildRecord, type DynastyLegacyItemId, type DynastyState, type HeirRoleDef,
  type HeirRoleId, type ChildEducationPath, type ChildCareer, type ParentingStyle,
} from '../../game/Dynasty'
import {
  FRIEND_TYPES, FRIEND_SEND_MONEY_COST, friendName, friendTypeDef, sendMoneyToFriend as previewSendMoney,
  friendshipIncomeMult, friendshipCostMult, friendshipPrestigeMult, friendshipStressDaily, friendshipReputationMonthly,
  type FriendState, type FriendshipsState,
} from '../../game/Friendships'

type K = keyof Translations

/** Paket görseli varsa yuvarlak portre / ikon, yoksa (ya da yüklenemezse) önceki emoji. */
function portraitIco(group: string, id: string, fb: string, size = 48): string {
  return hasArt(group, id) ? artImg({ group, id, kind: 'portrait', size, round: true, fallback: fb }) : fb
}
function iconIco(group: string, id: string, fb: string, size = 40): string {
  return hasArt(group, id) ? artImg({ group, id, kind: 'icon', size, fallback: fb }) : fb
}
/** Konut/araç kapak şeridi (yalnız boyalı A kapaklar var; yoksa boş → satır emojisiyle kalır). */
function coverStrip(group: string, id: string): string | undefined {
  return hasArt(group, id) ? artCover({ group, id, cls: 'life-row__cover' }) : undefined
}
const t = (k: K): string => i18n.t(k)

const TRAIT_EMOJI: Record<string, string> = { merchant: '💰', diplomat: '🤝', innovator: '💡', risk_taker: '🎲' }
const TRAIT_KEY: Record<string, K> = {
  merchant: 'ref_life_trait_merchant', diplomat: 'ref_life_trait_diplomat',
  innovator: 'ref_life_trait_innovator', risk_taker: 'ref_life_trait_risk_taker',
}
function traitLabel(id: string): string {
  const key = TRAIT_KEY[id]
  return key ? `${TRAIT_EMOJI[id]} ${t(key)}` : id
}

/** How many "not yet affordable" rows a catalog shows before the "show more" fold. */
const SHORT_VISIBLE = 3

type RowState = 'owned' | 'can' | 'short' | 'locked'
const RANK: Record<RowState, number> = { owned: 0, can: 1, short: 2, locked: 3 }

interface RowOpts {
  key: string
  ico: string
  /** Satır üstü kapak şeridi (artCover HTML'i). */
  cover?: string
  name: string
  tags?: string
  effect: string
  details?: string
  state: RowState
  cost?: number
  action?: string
  why?: string
  meter?: string
  confirmHtml?: string
  /** Satırın altında ek blok (ör. çocuk kriz müdahalesi). */
  extra?: string
  /** Eyleme dönüşebilir kap (dikkat şeridi): `data-att` türü, `data-att-sub` alt kimlik. */
  att?: string
  attSub?: string
}

/** Erişilebilirlik ölçeri: bakiye / maliyet. */
function meterHtml(have: number, cost: number): string {
  if (cost <= 0 || have >= cost) return ''
  const pct = Math.max(2, Math.min(99, Math.round((have / cost) * 100)))
  return `<div class="life-afford" aria-hidden="true"><i style="width:${pct}%"></i></div>`
}

function btn(action: string, label: string, opts: { disabled?: boolean; kind?: string } = {}): string {
  return `<button type="button" class="ref-world-btn life-btn ${opts.kind ?? ''}" ${opts.disabled ? 'disabled' : `data-action="${action}"`}>${label}</button>`
}

/**
 * YAŞAM sayfası — 3 alt sekme: Aile & Hanedan · Ev & Mülk · Yaşam Tarzı.
 * Her sekme: özet kartı (şu an ne kazanıyorsun + sıradaki adım) → öncelik sıralı,
 * kompakt, açılır satırlar. Ağır kararlar (evlilik, alım/satım, hobi değişimi)
 * satır içi önizleme + onay ile yapılır; hiçbir değer sabit yazılmaz, hepsi motordan okunur.
 */
export class RefLifePage implements RefPage {
  readonly el: HTMLElement
  get title() { return i18n.t('ref_life_title') }
  readonly titleDeco = '👨‍👩‍👧'

  private state?: GameState
  private tabs: RefSubTabs
  private lastSig: Record<string, string> = { family: '', property: '', lifestyle: '' }
  private expanded = new Set<string>()
  private moreOpen = new Set<string>()
  private confirming: string | null = null
  /** Çift dokunma koruması: aynı eylem kısa sürede ikinci kez işlenmez. */
  private lastAct = { key: '', at: 0 }
  /** Parmak ekrandayken yeniden çizme (dokunuşu yutmasın); bırakınca bekleyen tazeleme yapılır. */
  private pointerHeld = false
  private pendingRefresh = false

  constructor(state?: GameState) {
    this.state = state
    this.el = document.createElement('div')
    this.el.className = 'ref-page ref-life-page'

    if (!state) this.el.appendChild(demoBanner(i18n.t('ref_life_demo_panel')))

    this.tabs = new RefSubTabs([
      { id: 'family',    label: i18n.t('ref_life_tab_family'),    icon: '👨‍👩‍👧' },
      { id: 'property',  label: i18n.t('ref_life_tab_property'),  icon: '🏠' },
      { id: 'lifestyle', label: i18n.t('ref_life_tab_lifestyle'), icon: '✨' },
    ])
    this.el.appendChild(this.tabs.tabsEl)
    for (const id of ['family', 'property', 'lifestyle']) this.el.appendChild(this.tabs.section(id))

    this.rebuild('family'); this.rebuild('property'); this.rebuild('lifestyle')
    this.el.addEventListener('click', (e) => this.handleClick(e))
    this.el.addEventListener('keydown', (e) => {
      const ke = e as KeyboardEvent
      const tgt = ke.target as HTMLElement
      if ((ke.key === 'Enter' || ke.key === ' ') && tgt.getAttribute('role') === 'button' && tgt.dataset.action) {
        ke.preventDefault(); tgt.click()
      }
    })
    const down = (): void => { this.pointerHeld = true }
    const up = (): void => {
      this.pointerHeld = false
      if (this.pendingRefresh && this.state) {
        this.pendingRefresh = false
        window.setTimeout(() => { if (!this.pointerHeld && this.state) this.refresh(this.state) }, 60)
      }
    }
    this.el.addEventListener('pointerdown', down, true)
    this.el.addEventListener('pointerup', up, true)
    this.el.addEventListener('pointercancel', up, true)
  }

  /* ── İmzalar (yalnız görünür değişimde yeniden çiz) ───────────────── */

  /** Her satırın "alınabilir mi" bayrağı: para eşik geçince imza değişir (gün beklemeden tazelenir). */
  private affordBits(tab: string, s: GameState): string {
    const costs: number[] = []
    if (tab === 'family') {
      for (const o of spouseOptionsForPlayer(s.playerGender, s.dynasty.exSpouseIds)) costs.push(o.cost)
      costs.push(s.spouseGiftCost(), VISIT_SIBLING_COST, FRIEND_SEND_MONEY_COST)
    } else if (tab === 'property') {
      for (const r of RESIDENCES) costs.push(r.buyCost)
      for (const v of VEHICLES) costs.push(v.buyCost)
      for (const r of HOME_ROOMS) costs.push(r.cost)
    } else {
      for (const w of WELLBEING_ACTIVITIES) costs.push(s.wellbeingStatus(w.id).cost)
      for (const d of TRAVEL_DESTINATIONS) { costs.push(d.cost); costs.push(d.unlockAt) }
      for (const p of PETS) costs.push(p.buyCost)
      for (const h of HOBBIES) costs.push(h.monthlyCost)
    }
    return costs.map(c => (s.money >= c ? '1' : '0')).join('')
  }

  private sig(tab: string, s: GameState): string {
    const day = gameDay(s.gameTimeMs)
    const ls = s.lifestyle
    const money = Math.round(Math.log10(Math.max(1, s.money)) * 10)
    const aff = this.affordBits(tab, s) + (tab === 'lifestyle' ? `|${TRAVEL_DESTINATIONS.map(d => (s.totalEarned >= d.unlockAt ? 1 : 0)).join('')}` : '')
    const ui = `${this.confirming ?? ''}|${[...this.expanded].join(',')}|${[...this.moreOpen].join(',')}`
    const stress = Math.round(ls.stress)
    if (tab === 'family') {
      const d = s.dynasty
      const fr = (s.friendships?.friends ?? []).map(f => `${f.typeId}:${Math.round(f.relationship)}:${f.lastInteractDay}:${f.lastTimeDay ?? '-'}`).join(',')
      const crises = (s.childCrises ?? []).map(c => `${c.childId}${c.type}${s.childCrisisInfo(c.childId).affordable ? 1 : 0}`).join(',')
      return [
        d.generation, d.spouseId ?? '-', Math.round(d.spouseSatisfaction ?? 70),
        d.children.map(c => `${c.id}:${Math.round(c.educationXp)}:${c.career ?? '-'}:${Math.round(c.happiness ?? 0)}:${c.parentingStyle ?? '-'}:${c.educationPath ?? '-'}:${c.heirRole ?? '-'}:${c.lastTimeDay ?? '-'}`).join(','),
        (d.legacyItems ?? []).join(','), d.activeHeirId ?? '-', s.insurance.dynasty ? 1 : 0, Math.floor(s.money * 0.15 / 1000),
        crises, fr, this.nextFriendUnlock(s),
        (s.siblings ?? []).map(x => `${x.id}:${x.isAlive}:${x.relationshipScore}`).join('|'),
        day, money, aff, ui,
      ].join('§')
    }
    if (tab === 'property') {
      const res = ls.ownedResidences.map(r => `${r.id}:${r.isRenting ? 1 : 0}`).join(',')
      const veh = ls.ownedVehicles.map(v => `${v.id}:${v.isRenting ? 1 : 0}`).join(',')
      return `${res}|${veh}|${ls.residence}|${ls.vehicle}|${(ls.homeRooms ?? []).join(',')}|${day}|${money}|${aff}|${ui}`
    }
    const pets = (ls.ownedPets ?? []).map(p => `${p.id}:${p.adoptedDay}`).join(',')
    const wb = WELLBEING_ACTIVITIES.map(w => { const st = s.wellbeingStatus(w.id); return `${st.reason ?? '-'}${st.daysLeft}` }).join(',')
    return `${s.travel.lastDestinationId ?? '-'}|${s.travel.travelBonusUntilDay}|${s.travel.totalTrips}|${s.hobby.hobbyId ?? '-'}|${s.hobby.monthsActive}|${pets}|${ls.therapyActiveUntilDay}|${ls.vacationActiveUntilDay}|${stress}|${wb}|${day}|${money}|${aff}|${ui}`
  }

  /** Kabuk `ref-nav` + sub ile çağırır: alt sekmeyi aç, en üste kaydır; bilinmeyen id yok sayılır. */
  openSub(sub: string): void {
    if (sub !== 'family' && sub !== 'property' && sub !== 'lifestyle') return
    this.tabs.setActive(sub)
    const body = document.querySelector('.ref-body')
    if (body) body.scrollTop = 0
  }

  refresh(state: GameState): void {
    this.state = state
    if (this.pointerHeld) { this.pendingRefresh = true; return }
    for (const tab of ['family', 'property', 'lifestyle']) {
      const sig = this.sig(tab, state)
      if (sig !== this.lastSig[tab]) { this.lastSig[tab] = sig; this.rebuild(tab) }
    }
  }

  private rebuild(tab: string): void {
    if (tab === 'family') this.buildFamily()
    else if (tab === 'property') this.buildProperty()
    else this.buildLifestyle()
    if (this.state) this.lastSig[tab] = this.sig(tab, this.state)
  }

  /* ── Ortak yardımcılar ───────────────────────────────────────────── */

  /** "₺X daha lazım · ≈ N gün" — motorun günlük gelirinden dürüst ETA. */
  private missingText(s: GameState, cost: number, have = s.money): string {
    const missing = Math.max(0, cost - have)
    if (missing <= 0) return ''
    const inc = dailyNetIncomeOf(s)
    const eta = inc > 0
      ? fmt('ref_life_eta_days_fmt', { days: String(Math.max(1, Math.ceil(missing / inc))), inc: fmtMoney(inc) })
      : t('ref_life_eta_no_income')
    return `${fmt('ref_life_need_money_fmt', { amount: fmtMoney(missing) })} · ${eta}`
  }

  private lockedText(s: GameState, unlockAt: number): string {
    const left = Math.max(0, unlockAt - s.totalEarned)
    const inc = dailyNetIncomeOf(s)
    const eta = inc > 0
      ? fmt('ref_life_eta_days_fmt', { days: String(Math.max(1, Math.ceil(left / inc))), inc: fmtMoney(inc) })
      : t('ref_life_eta_no_income')
    return `${fmt('ref_life_need_earned_fmt', { amount: fmtMoney(unlockAt), left: fmtMoney(left) })} · ${eta}`
  }

  /** V4 LS-06: stres rahatlaması gerçekte min(mevcut stres, etki) kadar düşer; önizleme/tost bunu gösterir. */
  private reliefNow(s: GameState, full: number): number {
    return Math.round(Math.max(0, Math.min(s.lifestyle.stress, full)))
  }

  private etaOrNow(s: GameState, cost: number): string {
    return s.money >= cost ? t('ref_life_can_afford_now') : this.missingText(s, cost)
  }

  private chips(items: Array<[string, string, string]>): string {
    return `<div class="life-chips">${items.map(([ico, val, lab]) => `
      <div class="life-chip"><span class="life-chip__ico">${ico}</span><span class="life-chip__val">${val}</span><span class="life-chip__lab">${lab}</span></div>`).join('')}</div>`
  }

  private nextStep(text: string, nav?: { tab: string; label: string }): string {
    return `<div class="life-next"><div class="life-next__txt"><b>${t('ref_life_next_step_label')}</b> ${text}</div>${nav ? `<button type="button" class="ref-world-btn life-btn ghost" data-action="nav:${nav.tab}">${nav.label}</button>` : ''}</div>`
  }

  private sec(title: string, count: string, inner: string): string {
    return `<div class="ref-sec-title"><span>${title}</span><span class="ref-sec-action">${count}</span></div>${inner}`
  }

  private row(o: RowOpts): string {
    const open = this.expanded.has(o.key)
    const hasDetails = !!o.details
    const main = `
      <div class="life-row__main ${hasDetails ? 'tap' : ''}" ${hasDetails ? `role="button" tabindex="0" aria-expanded="${open}" data-action="toggle:${o.key}"` : ''}>
        <div class="life-row__name">${o.name}${o.tags ? ` ${o.tags}` : ''}${hasDetails ? `<span class="life-row__chev" aria-hidden="true">${open ? '▴' : '▾'}</span>` : ''}</div>
        <div class="life-row__effect">${o.effect}</div>
      </div>`
    const attAttrs = `${o.att ? ` data-att="${o.att}"` : ''}${o.attSub ? ` data-att-sub="${escapeHtml(o.attSub)}"` : ''}`
    return `
      <div class="life-row ${o.state}${o.cover ? ' has-cover' : ''}${o.ico.startsWith('<img') ? ' has-art' : ''}" data-key="${o.key}"${attAttrs}>
        ${o.cover ?? ''}
        <span class="life-row__ico">${o.ico}</span>
        ${main}
        <div class="life-row__act">${o.action ?? ''}</div>
        ${o.why ? `<div class="life-row__why">${o.why}</div>` : ''}
        ${o.meter ?? ''}
        ${o.extra ?? ''}
        ${open && o.details ? `<div class="life-row__details">${o.details}</div>` : ''}
        ${o.confirmHtml ?? ''}
      </div>`
  }

  /** Öncelik sıralı liste: sahip → alınabilir (ucuzdan) → biriktirilecekler (ilk 3, kalanı katlı). */
  private list(key: string, rows: Array<{ o: RowOpts }>): string {
    const sorted = [...rows].sort((a, b) =>
      RANK[a.o.state] - RANK[b.o.state] || (a.o.cost ?? 0) - (b.o.cost ?? 0))
    const open = this.moreOpen.has(key)
    let shortSeen = 0
    let hidden = 0
    const out: string[] = []
    for (const r of sorted) {
      const isShort = RANK[r.o.state] >= 2
      if (isShort) {
        shortSeen++
        if (!open && shortSeen > SHORT_VISIBLE) { hidden++; continue }
      }
      out.push(this.row(r.o))
    }
    if (hidden > 0) {
      out.push(`<button type="button" class="life-more" data-action="more:${key}">${fmt('ref_life_show_more_fmt', { count: String(hidden) })} ▾</button>`)
    } else if (open && shortSeen > SHORT_VISIBLE) {
      out.push(`<button type="button" class="life-more" data-action="more:${key}">${t('ref_life_show_less')} ▴</button>`)
    }
    return `<div class="life-list">${out.join('')}</div>`
  }

  private confirmBlock(key: string, previewHtml: string, label: string): string {
    if (this.confirming !== key) return ''
    return `<div class="life-confirm" role="group">
      <div class="life-confirm__txt">${previewHtml}</div>
      <div class="life-confirm__btns">
        ${btn(`do:${key}`, label, { kind: '' })}
        ${btn('cancel', t('ref_life_cancel'), { kind: 'ghost' })}
      </div></div>`
  }

  /** Bu rahatlama etkisi hâlâ sürüyor mu? → kalan gün (motorun wellbeingStatus'u). */
  private wellbeingDaysLeft(s: GameState, id: WellbeingActivityId): number {
    return s.wellbeingStatus(id).daysLeft
  }

  /** Dinlenme/terapi penceresi sürerken günlük stres düşüşü — motorun dailyStressDelta'sından türetilir. */
  private restReliefPerDay(s: GameState, kind: 'therapy' | 'rest'): number {
    const ls = s.lifestyle
    const day = gameDay(s.gameTimeMs)
    const off = { ...ls, therapyActiveUntilDay: 0, vacationActiveUntilDay: 0 }
    const on = kind === 'therapy' ? { ...off, therapyActiveUntilDay: day + 5 } : { ...off, vacationActiveUntilDay: day + 5 }
    return Math.round((dailyStressDelta(off, 0, 0, day) - dailyStressDelta(on, 0, 0, day)) * 10) / 10
  }

  private reliefPerDay(s: GameState): number {
    const ls = s.lifestyle
    const base = -dailyStressDelta(ls, 0, 0, gameDay(s.gameTimeMs))
    return Math.max(0, Math.round((base + homeRoomDailyStressReduction(ls)) * 10) / 10)
  }

  /** Konutun gerçek günlük stres etkisi — motorun dailyStressDelta'sından türetilir. */
  private residenceRelief(s: GameState, id: ResidenceId): number {
    const ls = s.lifestyle
    const day = gameDay(s.gameTimeMs)
    const diff = dailyStressDelta({ ...ls, residence: 'kira' }, 0, 0, day) - dailyStressDelta({ ...ls, residence: id }, 0, 0, day)
    return Math.round(diff * 10) / 10
  }

  /** Aktif konut/araç değişiminin etkisi — önce/sonra motor fonksiyonlarından türetilir. */
  private switchPreview(s: GameState, kind: 'res' | 'veh', id: string): string {
    const ls = s.lifestyle
    const day = gameDay(s.gameTimeMs)
    const after = kind === 'res' ? { ...ls, residence: id as ResidenceId } : { ...ls, vehicle: id as VehicleId }
    const sg = (n: number): string => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(Math.round(n * 10) / 10)}`
    const sm = (n: number): string => (n === 0 ? '±₺0' : `${n > 0 ? '+' : '−'}${fmtMoney(Math.abs(n))}`)
    const rep = lifestyleReputationBonus(after) - lifestyleReputationBonus(ls)
    const cost = lifestyleMonthlyExpense(after) - lifestyleMonthlyExpense(ls)
    if (kind === 'res') {
      const relief = dailyStressDelta(ls, 0, 0, day) - dailyStressDelta(after, 0, 0, day)
      return fmt('ref_life_switch_preview_fmt', { rep: sg(rep), stress: `${sg(relief)} ${t('ref_life_stress_per_day_unit')}`, cost: `${sm(cost)}${t('ref_life_monthly_unit')}` })
    }
    return fmt('ref_life_switch_preview_veh_fmt', {
      rep: sg(rep), mult: `×${lifestyleVehicleIncomeMult(ls)} → ×${lifestyleVehicleIncomeMult(after)}`, cost: `${sm(cost)}${t('ref_life_monthly_unit')}`,
    })
  }

  private giftButton(s: GameState, sat: number): string {
    const cost = s.spouseGiftCost()
    const label = `🎁 ${t('ref_life_gift_button')} · ${fmtMoney(cost)}`
    return sat >= 100 || s.money < cost ? btn('', label, { disabled: true }) : btn('ask:gift', label)
  }

  /** Hediyenin gerçek etkisi: sayılar motorun spouseGiftEffect()'inden. */
  private giftEffectText(s: GameState): string {
    const e = s.spouseGiftEffect()
    return fmt('ref_life_gift_effect_fmt', { sat: String(Math.round(e.satisfaction)), stress: String(Math.round(e.stressRelief)) })
  }

  private giftWhy(s: GameState, sat: number): string {
    const cost = s.spouseGiftCost()
    const why = sat >= 100 ? t('ref_life_gift_maxed') : s.money < cost ? this.missingText(s, cost) : this.giftEffectText(s)
    return `<div class="life-row__why">${why}</div>`
  }

  private perStress(cost: number, relief: number): string {
    return relief > 0 ? fmt('ref_life_per_stress_fmt', { cost: fmtMoney(Math.round(cost / relief)) }) : ''
  }

  /* ── Aksiyonlar ──────────────────────────────────────────────────── */

  private handleClick(e: Event): void {
    const btnEl = (e.target as HTMLElement).closest<HTMLElement>('[data-action]')
    if (!btnEl || !this.state) return
    const action = btnEl.dataset.action ?? ''
    const sep = action.indexOf(':')
    const kind = sep === -1 ? action : action.slice(0, sep)
    const id = sep === -1 ? '' : action.slice(sep + 1)
    const s = this.state
    const tab = btnEl.closest<HTMLElement>('.ref-subtab-content')?.dataset.tab ?? 'family'

    // — salt arayüz durumu —
    switch (kind) {
      case 'nav':
        btnEl.dispatchEvent(new CustomEvent('ref-nav', { bubbles: true, detail: { tab: id } }))
        return
      case 'decide':
        // Bekleyen aile kararı (evlilik krizi, yaş dönümü, yıllık özet): karar köprüsü modalı yeniden açar.
        btnEl.dispatchEvent(new CustomEvent('ref-decide', { bubbles: true, detail: { kind: id } }))
        return
      case 'toggle':
        if (this.expanded.has(id)) this.expanded.delete(id); else this.expanded.add(id)
        this.rebuild(tab); return
      case 'more':
        if (this.moreOpen.has(id)) this.moreOpen.delete(id); else this.moreOpen.add(id)
        this.rebuild(tab); return
      case 'ask':
        this.confirming = this.confirming === id ? null : id
        this.rebuild(tab); return
      case 'cancel':
        this.confirming = null
        this.rebuild(tab); return
    }

    // Çift dokunma: aynı eylem 600 ms içinde ikinci kez işlenmez (satır yeniden çizilip aynı düğme gelse bile).
    // V4 LS-07: koruma düğmenin ETİKETİNE de bakar; "Seç" → "Kaldır" gibi karşıt bir ikinci dokunuş yutulmaz.
    const nowMs = Date.now()
    const guardKey = `${action}|${(btnEl.textContent ?? '').trim()}`
    if (this.lastAct.key === guardKey && nowMs - this.lastAct.at < 600) return
    this.lastAct = { key: guardKey, at: nowMs }

    // — "do:<verb>:<id>" onaylı eylem veya doğrudan eylem —
    let verb = kind
    let arg = id
    if (kind === 'do') {
      const i2 = id.indexOf(':')
      verb = i2 === -1 ? id : id.slice(0, i2); arg = i2 === -1 ? '' : id.slice(i2 + 1)
    }

    let ok = false
    let failMsg = `💸 ${t('ref_life_toast_action_failed')}`
    let okMsg = `✓ ${t('ref_life_toast_done')}`
    switch (verb) {
      case 'buy_res': {
        const def = RESIDENCES.find(r => r.id === arg)
        ok = s.buyResidence(arg as ResidenceId)
        if (def) okMsg = fmt('ref_life_toast_bought_fmt', { what: `🏠 ${residenceName(def)}`, cost: fmtMoney(def.buyCost) })
        break
      }
      case 'sell_res': {
        const gain = residenceSellValue(arg as ResidenceId)
        const def = RESIDENCES.find(r => r.id === arg)
        ok = s.sellResidence(arg as ResidenceId)
        if (def) okMsg = fmt('ref_life_toast_sold_fmt', { what: `🏠 ${residenceName(def)}`, amount: fmtMoney(gain) })
        break
      }
      case 'use_res': {
        const def = RESIDENCES.find(r => r.id === arg)
        ok = s.setActiveResidence(arg as ResidenceId)
        if (def) okMsg = fmt('ref_life_toast_moved_fmt', { what: `🏠 ${residenceName(def)}` })
        break
      }
      case 'use_veh': {
        const def = VEHICLES.find(v => v.id === arg)
        ok = s.setActiveVehicle(arg as VehicleId)
        if (def) okMsg = fmt('ref_life_toast_moved_fmt', { what: `🚗 ${vehicleName(def)}` })
        break
      }
      case 'gift': {
        const cost = s.spouseGiftCost()
        const before = s.dynasty.spouseSatisfaction ?? 70
        ok = s.giveSpouseGift()
        okMsg = fmt('ref_life_toast_gift_fmt', { cost: fmtMoney(cost), from: String(Math.round(before)), to: String(Math.round(s.dynasty.spouseSatisfaction ?? 70)) })
        break
      }
      case 'rent_res': {
        const entry = s.lifestyle.ownedResidences.find(r => r.id === arg)
        const was = !!entry?.isRenting
        ok = s.setRentResidence(arg as ResidenceId, !was)
        okMsg = was ? `🔑 ${t('ref_life_toast_rental_off')}` : `🔑 ${t('ref_life_toast_rental_on')} · +${fmtMoney(defaultRentalIncome(arg as ResidenceId))}${t('ref_life_monthly_unit')}`
        break
      }
      case 'buy_veh': {
        const def = VEHICLES.find(v => v.id === arg)
        ok = s.buyVehicle(arg as VehicleId)
        if (def) okMsg = fmt('ref_life_toast_bought_fmt', { what: `🚗 ${vehicleName(def)}`, cost: fmtMoney(def.buyCost) })
        break
      }
      case 'sell_veh': {
        const gain = vehicleSellValue(arg as VehicleId)
        const def = VEHICLES.find(v => v.id === arg)
        ok = s.sellVehicle(arg as VehicleId)
        if (def) okMsg = fmt('ref_life_toast_sold_fmt', { what: `🚗 ${vehicleName(def)}`, amount: fmtMoney(gain) })
        break
      }
      case 'rent_veh': {
        const entry = s.lifestyle.ownedVehicles.find(v => v.id === arg)
        const was = !!entry?.isRenting
        ok = s.setRentVehicle(arg as VehicleId, !was)
        okMsg = was ? `🔑 ${t('ref_life_toast_rental_off')}` : `🔑 ${t('ref_life_toast_rental_on')} · +${fmtMoney(defaultVehicleRentalIncome(arg as VehicleId))}${t('ref_life_monthly_unit')}`
        break
      }
      case 'buy_room': {
        const def = HOME_ROOMS.find(r => r.id === arg)
        ok = s.buyHomeRoom(arg as HomeRoomId)
        if (def) okMsg = fmt('ref_life_toast_bought_fmt', { what: `🛋️ ${homeRoomName(def)}`, cost: fmtMoney(def.cost) })
        break
      }
      case 'buy_pet': {
        const def = PETS.find(p => p.id === arg)
        ok = s.buyPet(arg as PetId)
        if (def) okMsg = fmt('ref_life_toast_bought_fmt', { what: `🐾 ${petName(def)}`, cost: fmtMoney(def.buyCost) })
        break
      }
      case 'travel': {
        const def = TRAVEL_DESTINATIONS.find(d => d.id === arg)
        const relief = this.reliefNow(s, def?.stressReduction ?? 0)
        ok = s.goTravel(arg as TravelDestinationId)
        if (def) okMsg = `✈️ ${travelName(def)} · −${fmtMoney(def.cost)} · ${fmt('ref_life_relief_now_fmt', { n: String(relief) })}`
        break
      }
      case 'hobby': { s.setHobby(arg as HobbyId); ok = true; okMsg = `🎯 ${t('ref_life_toast_hobby_selected')}`; break }
      case 'wellbeing': {
        const def = WELLBEING_ACTIVITIES.find(w => w.id === arg)
        const wst = s.wellbeingStatus(arg as WellbeingActivityId)
        const cost = wst.cost
        const relief = this.reliefNow(s, def?.stressReduction ?? 0)
        if (wst.reason === 'active') { failMsg = fmt('ref_life_ls_already_active', { days: String(wst.daysLeft) }); break }
        if (wst.reason === 'no_stress') { failMsg = t('ref_life_stress_already_low'); break }
        ok = s.buyWellbeing(arg as WellbeingActivityId)
        if (def) okMsg = `🧘 ${wellbeingName(def)} · −${fmtMoney(cost)} · ${fmt('ref_life_relief_now_fmt', { n: String(relief) })}`
        break
      }
      case 'visit_sibling': {
        ok = s.visitSiblingById(arg)
        okMsg = `💕 ${t('ref_life_toast_visit_done')} · −${fmtMoney(VISIT_SIBLING_COST)}`
        break
      }
      case 'marry': {
        const opt = spouseOptionsForPlayer(s.playerGender, s.dynasty.exSpouseIds).find(o => o.id === arg)
        ok = s.marrySpouse(arg)
        if (opt) okMsg = fmt('ref_life_toast_married_fmt', { name: opt.name, cost: fmtMoney(opt.cost) })
        break
      }
      case 'legacy': {
        const on = (s.dynasty.legacyItems ?? []).includes(arg as DynastyLegacyItemId)
        s.toggleDynastyLegacyItem(arg as DynastyLegacyItemId)
        ok = true
        okMsg = on ? t('ref_life_toast_legacy_off') : t('ref_life_toast_legacy_on')
        break
      }
      case 'child_time': {
        const child = s.dynasty.children.find(c => c.id === arg)
        const st = s.childTimeStatus(arg)
        if (!st.canSpend) { ok = false; failMsg = t(st.reason === 'max_happy' ? 'ref_life_kid_time_full' : 'ref_life_kid_time_fail'); break }
        ok = s.spendTimeWithChild(arg)
        if (!ok) failMsg = t('ref_life_kid_time_fail')
        okMsg = fmt('ref_life_toast_child_time_fmt', { name: child?.name ?? '' })
        break
      }
      case 'kid': {
        const [cid, group, opt] = arg.split('|')
        const child = s.dynasty.children.find(c => c.id === cid)
        if (!child || !group || !opt) return
        let what = ''
        if (group === 'style') {
          if (child.parentingStyle === opt) { this.rebuild(tab); return }
          s.setChildParentingStyle(cid!, opt as ParentingStyle); what = t(opt === 'free' ? 'ref_life_kid_style_free' : 'ref_life_kid_style_strict')
        } else if (group === 'path') {
          if (child.educationPath === opt) { this.rebuild(tab); return }
          s.setChildEducationPath(cid!, opt as ChildEducationPath)
          const pd = CHILD_EDUCATION_PATHS.find(x => x.id === opt); what = pd ? eduPathName(pd) : opt
        } else if (group === 'career') {
          if (child.career === opt) { this.rebuild(tab); return }
          s.setChildCareer(cid!, opt as ChildCareer)
          const cd = CHILD_CAREERS.find(x => x.id === opt); what = cd ? childCareerName(cd) : opt
        } else if (group === 'role') {
          if (child.heirRole === opt) { this.rebuild(tab); return }
          s.setHeirRole(cid!, opt as HeirRoleId)
          const rd = heirRoleDef(opt as HeirRoleId); what = rd ? heirRoleName(rd) : opt
        } else return
        ok = true
        okMsg = fmt('ref_life_kid_set_toast_fmt', { name: child.name, what })
        break
      }
      case 'kidcrisis': {
        const info = s.childCrisisInfo(arg)
        const child = s.dynasty.children.find(c => c.id === arg)
        ok = s.resolveChildCrisis(arg)
        okMsg = fmt('ref_life_kid_crisis_done_fmt', { name: child?.name ?? '', cost: fmtMoney(info.resolveCost) })
        if (!ok) failMsg = info.active ? this.missingText(s, info.resolveCost) : t('ref_life_toast_action_failed')
        break
      }
      case 'friend_time': {
        const f = s.friendships.friends.find(x => x.typeId === arg)
        if (!f || !s.canSpendTimeWithFriend(f.typeId)) { ok = false; failMsg = t('ref_life_fr_time_done'); break }
        const from = Math.round(f.relationship)
        s.spendTimeWithFriend(f.typeId)
        ok = true
        okMsg = fmt('ref_life_fr_toast_time_fmt', { name: f.name, from: String(from), to: String(Math.round(f.relationship)) })
        break
      }
      case 'friend_money': {
        const f = s.friendships.friends.find(x => x.typeId === arg)
        if (!f) return
        const from = Math.round(f.relationship)
        ok = s.sendMoneyToFriend(f.typeId)
        okMsg = fmt('ref_life_fr_toast_money_fmt', { name: f.name, cost: fmtMoney(FRIEND_SEND_MONEY_COST), from: String(from), to: String(Math.round(f.relationship)) })
        break
      }
      default: return
    }
    this.confirming = null
    refToast(ok ? okMsg : failMsg, ok ? 'ok' : 'err')
    this.refresh(s)
    // refresh yalnızca imza değiştiyse çizer; arayüz durumu (onay) kapandığı için imza zaten değişir.
    this.rebuild(tab)
  }

  /* ── 👨‍👩‍👧 HANEDAN ────────────────────────────────────────────────── */

  private buildFamily(): void {
    const wrap = this.tabs.section('family')
    const s = this.state
    if (!s) {
      wrap.innerHTML = ''
      wrap.appendChild(demoBanner(i18n.t('ref_life_demo_dynasty')))
      return
    }
    const d = s.dynasty
    const married = !!d.spouseId
    const candidates = spouseOptionsForPlayer(s.playerGender, s.dynasty.exSpouseIds)
    const cheapest = [...candidates].sort((a, b) => a.cost - b.cost)[0]
    const selected = new Set(d.legacyItems ?? [])
    // dynastyKids(): yöneten mirasçı kendi çocuğu sayılmaz (tek kaynak; motorun MAX_CHILDREN denetimiyle aynı liste).
    const kids = s.dynastyKids()
    const famStars = Math.min(5, 1 + d.generation + (married ? 1 : 0) + Math.min(2, kids.length))
    const members = 1 + (married ? 1 : 0) + kids.length
    const sat = Math.round(d.spouseSatisfaction ?? 70)

    // sıradaki en faydalı adım
    let next: string
    let nextNav: { tab: string; label: string } | undefined
    if (!married && cheapest) {
      next = fmt('ref_life_next_marry_fmt', { name: cheapest.name, cost: fmtMoney(cheapest.cost), eta: this.etaOrNow(s, cheapest.cost) })
      if (s.money < cheapest.cost && dailyNetIncomeOf(s) <= 0) nextNav = { tab: 'career', label: t('ref_life_go_earn') }
    } else if (married && kids.length < MAX_CHILDREN) {
      next = t('ref_life_next_child')
    } else if (selected.size === 0) {
      next = t('ref_life_next_legacy')
    } else {
      next = t('ref_life_next_all_set')
    }


    let html = `
      <div class="life-sum">
        <div class="life-sum__head">
          <img src="${ua(REF_ASSETS_V2_GENERIC.family.crest)}" alt="" class="ref-dynasty-crest">
          <div class="ref-dynasty-info">
            <div class="ref-dynasty-name">${fmt('ref_life_dynasty_name_fmt', { name: escapeHtml(s.playerName || t('ref_life_dynasty_default_name')) })}</div>
            <div class="ref-dynasty-sub">${members === 1
              ? fmt('ref_life_dynasty_generation_one_fmt', { gen: String(d.generation) })
              : fmt('ref_life_dynasty_generation_fmt', { gen: String(d.generation), members: String(members) })}</div>
            <div class="ref-dynasty-stars">${starsHtml(famStars)}</div>
          </div>
          <div class="ref-dynasty-score">
            <div class="ref-dynasty-score__n">${s.insurance.dynasty ? 'A+' : '—'}</div>
            <div class="ref-dynasty-score__l">${s.insurance.dynasty ? t('ref_life_insured') : t('ref_life_uninsured')}</div>
          </div>
        </div>
        ${this.chips([
          ['💍', married ? escapeHtml(d.spouseName ?? '') : t('ref_life_single_status'), married ? `${t('ref_life_satisfaction_label')} ${sat}%` : t('ref_life_marriage_title')],
          ['👶', `${kids.length}/${MAX_CHILDREN}`, t('ref_life_children_section_title')],
          ['📜', `${selected.size}/${DYNASTY_LEGACY_ITEMS.length}`, t('ref_life_legacy_preparation_title')],
        ])}
        ${this.nextStep(next, nextNav)}
      </div>`

    // Bekleyen aile kararları (V4 WAVE2): sayfadan doğrudan açılır; dikkat şeridi bu kapları kaydırır.
    html += this.pendingDecisionsHtml(s)

    // Evlilik / eş
    let deferredMarriage = ''
    if (!married) {
      const rows = candidates.map(opt => {
        const can = s.money >= opt.cost
        const key = `marry:${opt.id}`
        const preview = fmt('ref_life_marry_preview_fmt', {
          cost: fmtMoney(opt.cost), after: fmtMoney(s.money - opt.cost), bonus: spouseBonusLabel(opt),
        })
        return {
          o: {
            key: `m_${opt.id}`, ico: portraitIco('es-adaylari', opt.id, opt.emoji), name: opt.name, tags: `<span class="life-tag">${traitLabel(opt.trait)}</span>`,
            effect: `🎁 ${spouseBonusLabel(opt)}`,
            state: can ? 'can' : 'short', cost: opt.cost,
            action: can ? btn(`ask:${key}`, `${t('ref_life_marry_button')} · ${fmtMoney(opt.cost)}`) : btn('', `🔒 ${fmtMoney(opt.cost)}`, { disabled: true }),
            why: can ? undefined : this.missingText(s, opt.cost),
            meter: can ? undefined : meterHtml(s.money, opt.cost),
            confirmHtml: this.confirmBlock(key, preview, `${t('ref_life_confirm')} · ${fmtMoney(opt.cost)}`),
          } as RowOpts,
        }
      })
      const marriageHtml = this.sec(t('ref_life_marriage_title'), fmt('ref_life_count_pieces_fmt', { count: String(rows.length) }),
        `<div class="life-hint">${t('ref_life_marriage_why')}</div>${this.list('marry', rows)}`)
      // Hiçbir aday alınamıyorsa evlilik listesini en alta indir: yapılabilir şeyler önce gelsin.
      if (candidates.some(o => s.money >= o.cost)) html += marriageHtml
      else deferredMarriage = marriageHtml
    } else {
      const opt = candidates.concat().find(o => o.id === d.spouseId)
      const satClass = sat >= 70 ? 'high' : sat >= 40 ? 'medium' : 'low'
      html += this.sec(t('ref_life_spouse_tag'), `${sat}%`, `
        <div class="life-list"><div class="life-row owned${hasArt('es-adaylari', d.spouseId ?? '') ? ' has-art' : ''}">
          <span class="life-row__ico">${portraitIco('es-adaylari', d.spouseId ?? '', opt?.emoji ?? '💑')}</span>
          <div class="life-row__main">
            <div class="life-row__name">${escapeHtml(d.spouseName ?? '')} ${d.spouseTrait ? `<span class="life-tag">${traitLabel(d.spouseTrait)}</span>` : ''}</div>
            <div class="life-row__effect">${opt ? `🎁 ${spouseBonusLabel(opt)}` : ''}</div>
            <div class="life-row__effect">${fmt('ref_life_spouse_mult_fmt', { mult: `×${spouseSatisfactionMult(d)}` })}</div>
          </div>
          <div class="life-row__act">${this.giftButton(s, sat)}</div>
          <div class="life-row__why life-row__why--plain">
            <div class="ref-perf-track sm"><div class="ref-perf-fill ${satClass}" style="width:${sat}%"></div></div>
          </div>
          ${this.giftWhy(s, sat)}
          ${this.confirmBlock('gift', `${fmtMoney(s.spouseGiftCost())} → ${fmtMoney(s.money - s.spouseGiftCost())} · ${this.giftEffectText(s)}`, `${t('ref_life_confirm')} · −${fmtMoney(s.spouseGiftCost())}`)}
        </div></div>`)
    }

    // Çocuklar
    html += this.childrenHtml(s, married)

    // Miras
    {
      const rows = DYNASTY_LEGACY_ITEMS.map(l => {
        const on = selected.has(l.id)
        return this.row({
          key: `l_${l.id}`, ico: iconIco('hanedan-mirasi', l.id, l.emoji), name: legacyItemLabel(l),
          tags: on ? `<span class="life-tag on">✓ ${t('ref_life_active_short')}</span>` : '',
          effect: legacyItemBonusLabel(l),
          state: on ? 'owned' : 'can', cost: 0,
          action: `<button type="button" class="ref-world-btn life-btn ${on ? 'ghost' : ''}" data-action="legacy:${l.id}" aria-pressed="${on}">${on ? t('ref_life_legacy_turn_off') : t('ref_life_legacy_turn_on')}</button>`,
        })
      }).join('')
      // Varis ölüm anında seçilir (motorda "atanmış varis" yok): çocuk varsa "yok" denmez, yöneten kendi mirasçıysa onu varis diye yazmayız.
      const heirLine = kids.length > 0 ? t('ref_life_heir_choose_at_death') : t('ref_life_heir_none')
      html += this.sec(t('ref_life_legacy_preparation_title'), fmt('ref_life_legacy_selected_fmt', { sel: String(selected.size), total: String(DYNASTY_LEGACY_ITEMS.length) }),
        `<div class="life-hint">${t('ref_life_legacy_hint_ipo')} ${heirLine}</div><div class="life-list">${rows}</div>`)
    }

    // Kardeşler
    html += this.siblingsHtml(s)
    html += this.friendsHtml(s)
    html += deferredMarriage
    wrap.innerHTML = html
  }

  /** Bekleyen aile kararları kartları: evlilik krizi, yaş dönümü, yıllık özet (motorun pendingDecisions'ı). */
  private pendingDecisionsHtml(s: GameState): string {
    const cards: Array<{ kind: 'marriage_crisis' | 'age_milestone' | 'annual_summary'; ico: string; sub: string }> = []
    const seen = new Set<string>()
    for (const d of s.pendingDecisions) {
      if (d.type === 'marriage_crisis') {
        if (!s.dynasty.spouseId || d.spouseId !== s.dynasty.spouseId || seen.has('marriage_crisis')) continue
        seen.add('marriage_crisis')
        cards.push({ kind: 'marriage_crisis', ico: '💔', sub: s.dynasty.spouseName ?? '' })
      } else if (d.type === 'age_milestone' && !seen.has('age_milestone')) {
        seen.add('age_milestone')
        cards.push({ kind: 'age_milestone', ico: '🎂', sub: `${d.age} ${t('ref_age_suffix')}` })
      } else if (d.type === 'annual_summary' && !seen.has('annual_summary')) {
        seen.add('annual_summary')
        cards.push({ kind: 'annual_summary', ico: '📅', sub: String(d.year) })
      }
    }
    if (cards.length === 0) return ''
    return `<div class="life-list life-pending">${cards.map((c) => `
      <div class="life-row can" data-att="${c.kind}">
        <span class="life-row__ico">${c.ico}</span>
        <div class="life-row__main">
          <div class="life-row__name">${t(`v4_att_${c.kind}` as K)}</div>
          <div class="life-row__effect">${escapeHtml(c.sub)}</div>
        </div>
        <div class="life-row__act">${btn(`decide:${c.kind}`, t('ref_life_decide_btn'))}</div>
      </div>`).join('')}</div>`
  }

  /* ── Çocuk & varis hazırlığı ─────────────────────────────────────── */

  private pct(v: number): string { return String(Math.round(v * 100)) }

  /** Rolün OYUNDA gerçekten işleyen etkileri (motor alanlarından; uygulanmayanlar yazılmaz). */
  private roleParts(role: HeirRoleDef | null, skipPassive = false): string[] {
    if (!role) return []
    const out: string[] = []
    if (role.passiveBonus && !skipPassive) out.push(fmt('ref_life_kid_eff_passive_fmt', { pct: this.pct(role.passiveBonus) }))
    if (role.researchBonus) out.push(fmt('ref_life_kid_eff_research_fmt', { pct: this.pct(role.researchBonus) }))
    if (role.reputationBonus) out.push(fmt('ref_life_kid_eff_rep_fmt', { pct: this.pct(role.reputationBonus) }))
    if (role.raidPenaltyReduction) out.push(fmt('ref_life_kid_eff_raid_fmt', { pct: this.pct(role.raidPenaltyReduction) }))
    if (role.illegalBonus) out.push(fmt('ref_life_kid_eff_illegal_fmt', { pct: this.pct(role.illegalBonus) }))
    if (role.heatBonus) out.push(fmt('ref_life_kid_eff_heat_fmt', { n: String(role.heatBonus) }))
    return out
  }

  private effOrNone(parts: string[]): string {
    return parts.length ? parts.join(' · ') : t('ref_life_kid_eff_none')
  }

  /** Bu çocuk bugün devralsaydı: eğitim çarpanı + rol/kariyer pasif bonusu (motor fonksiyonlarıyla). */
  private childSuccessEffects(s: GameState, c: ChildRecord): string {
    const clone: DynastyState = { ...s.dynasty, spouseId: null, dynastyBonusId: c.id }
    const edu = Math.round((spouseProducerBonus(clone, '__none__', false) - 1) * 100)
    const passive = heirCareerPassiveBonus(clone)
    const parts: string[] = []
    if (edu > 0) parts.push(fmt('ref_life_kid_eff_edu_fmt', { pct: String(edu) }))
    if (passive > 0) parts.push(fmt('ref_life_kid_eff_passive_fmt', { pct: this.pct(passive) }))
    parts.push(...this.roleParts(heirRoleDef(c.heirRole), true))
    // Nesil bonusu (her devirde tüm gelire eklenir): şimdiki nesilden bir sonrakine fark.
    const gen = s.dynasty.generation
    const genGain = Math.round((dynastyGenerationBonus(gen + 1) - dynastyGenerationBonus(gen)) * 100)
    if (genGain > 0) parts.push(fmt('ref_life_kid_eff_gen_fmt', { gen: String(gen + 1), pct: String(genGain) }))
    return this.effOrNone(parts)
  }

  private optBtn(action: string, selected: boolean, ico: string, name: string, eff: string): string {
    return `<button type="button" class="life-opt ${selected ? 'sel' : ''}" data-action="${action}" aria-pressed="${selected}">
      <span class="life-opt__ico" aria-hidden="true">${ico}</span>
      <span class="life-opt__txt"><b>${name}</b><small>${eff}</small></span>${selected ? '<span class="life-opt__tick" aria-hidden="true">✓</span>' : ''}</button>`
  }

  private kidGroup(c: ChildRecord, group: string, label: string, current: string | null, note: string, opts: string): string {
    const key = `cg_${c.id}_${group}`
    const open = this.expanded.has(key)
    return `<div class="life-group">
      <button type="button" class="life-group__head" data-action="toggle:${key}" aria-expanded="${open}">
        <span>${label}: <b>${current ?? t('ref_life_kid_not_set')}</b></span><span aria-hidden="true">${open ? '▴' : '▾'}</span></button>
      ${open ? `<div class="life-group__body">${note ? `<div class="life-group__note">${note}</div>` : ''}${opts}</div>` : ''}</div>`
  }

  private kidDetails(s: GameState, c: ChildRecord): string {
    const aid = (g: string, o: string): string => `kid:${c.id}|${g}|${o}`
    const riskKey = ({ gambler: 'ref_life_kid_risk_gambler', illegal: 'ref_life_kid_risk_illegal', scandal: 'ref_life_kid_risk_scandal', low: 'ref_life_kid_risk_low' } as Record<string, K>)[c.riskProfile] ?? 'ref_life_kid_risk_low'
    const crisis = s.childCrisisInfo(c.id).active
    const isCandidate = s.successionCandidates().some(x => x.id === c.id)
    const inert = this.inertChildSettings()
    const lbl = (group: string, base: string): string => (inert.has(group) ? `${base} · ${t('ref_life_kid_eff_none')}` : base)
    const sty = (['strict', 'free'] as ParentingStyle[]).map(st =>
      this.optBtn(aid('style', st), c.parentingStyle === st, st === 'free' ? '🎈' : '📏', t(st === 'free' ? 'ref_life_kid_style_free' : 'ref_life_kid_style_strict'), t(st === 'free' ? 'ref_life_kid_style_free_desc' : 'ref_life_kid_style_strict_desc'))).join('')
    const paths = CHILD_EDUCATION_PATHS.map(pd => {
      const rd = heirRoleDef(pd.leadsToRole)
      return this.optBtn(aid('path', pd.id), c.educationPath === pd.id, iconIco('cocuk-egitimi', pd.id, pd.emoji, 32), eduPathName(pd), `${eduPathDesc(pd)} → ${rd ? heirRoleName(rd) : ''}`)
    }).join('')
    const careers = CHILD_CAREERS.map(cd => {
      const fx = CHILD_CAREER_EFFECTS[cd.id]
      const parts: string[] = []
      if (fx.passive > 0) parts.push(fmt('ref_life_kid_eff_passive_fmt', { pct: this.pct(fx.passive) }))
      if (fx.reputationGain > 0) parts.push(fmt('ref_life_kid_eff_rep_fmt', { pct: this.pct(fx.reputationGain) }))
      if (fx.research > 0) parts.push(fmt('ref_life_kid_eff_research_fmt', { pct: this.pct(fx.research) }))
      if (fx.footballIncome > 0) parts.push(fmt('ref_life_kid_eff_football_fmt', { pct: this.pct(fx.footballIncome) }))
      return this.optBtn(aid('career', cd.id), c.career === cd.id, iconIco('cocuk-kariyerleri', cd.id, cd.emoji, 32), childCareerName(cd), this.effOrNone(parts))
    }).join('')
    const roles = HEIR_ROLES.map(rd => this.optBtn(aid('role', rd.id), c.heirRole === rd.id, iconIco('varis-rolleri', rd.id, rd.emoji, 32), heirRoleName(rd), `${heirRoleDesc(rd)} · ${this.effOrNone(this.roleParts(rd))}`)).join('')
    const curPath = CHILD_EDUCATION_PATHS.find(x => x.id === c.educationPath)
    const curCareer = childCareerDef(c.career)
    const curRole = heirRoleDef(c.heirRole)
    const pathNote = curPath ? fmt('ref_life_kid_path_note_fmt', { role: heirRoleName(heirRoleDef(curPath.leadsToRole)!) }) : ''
    const hapNote = c.happiness !== undefined ? `😊 ${Math.round(c.happiness)}%` : ''
    return `<div class="life-kid">
      <div class="life-kid__line">${t(riskKey)}${crisis ? '' : ` · ${t('ref_life_kid_risk_note')}`} ${hapNote}</div>
      ${isCandidate ? `<div class="life-kid__line"><b>${fmt('ref_life_kid_if_chosen_fmt', { effects: this.childSuccessEffects(s, c) })}</b></div>` : ''}
      ${this.kidGroup(c, 'style', lbl('style', t('ref_life_kid_style_label')), c.parentingStyle ? t(c.parentingStyle === 'free' ? 'ref_life_kid_style_free' : 'ref_life_kid_style_strict') : null, '', sty)}
      ${this.kidGroup(c, 'path', lbl('path', t('ref_life_kid_path_label')), curPath ? eduPathName(curPath) : null, pathNote || t('ref_life_kid_path_note_fmt').replace('{role}', '…'), paths)}
      ${this.kidGroup(c, 'career', lbl('career', t('ref_life_kid_career_label')), curCareer ? childCareerName(curCareer) : null, t('ref_life_kid_career_note'), careers)}
      ${this.kidGroup(c, 'role', lbl('role', t('ref_life_kid_role_label')), curRole ? heirRoleName(curRole) : null, '', roles)}
    </div>`
  }

  /** Çocuk satırındaki kriz bloğu: neden + müdahale düğmesi (bedel motorun childCrisisInfo'sundan). */
  private crisisRowHtml(s: GameState, c: ChildRecord): string {
    const info = s.childCrisisInfo(c.id)
    if (!info.active || !info.type) return ''
    const label = `${t('ref_life_kid_crisis_resolve_btn')} · ${fmtMoney(info.resolveCost)}`
    const act = info.affordable ? btn(`kidcrisis:${c.id}`, label, { kind: 'warn' }) : btn('', `🔒 ${label}`, { disabled: true })
    return `<div class="life-kid__crisis life-kid__crisis--row">
      <div class="life-kid__line">${t(`ref_life_kid_crisis_${info.type}` as K)}</div>
      ${act}
      ${info.affordable ? '' : `<div class="life-row__why">${this.missingText(s, info.resolveCost)}</div>`}</div>`
  }

  /**
   * Etkisi olmayan çocuk ayar GRUPLARI: motorun INERT_CHILD_SETTINGS listesi. Bir grup yalnız TÜM seçenekleri etkisizse
   * "etkisi yok" diye etiketlenir (ebeveynlik: 'strict' etkisiz ama 'free' canlı → grup etiketlenmez).
   */
  private inertChildSettings(): Set<string> {
    const out = new Set<string>()
    const I = INERT_CHILD_SETTINGS
    if ((['strict', 'free'] as ParentingStyle[]).every(x => I.parentingStyle.includes(x))) out.add('style')
    if (CHILD_EDUCATION_PATHS.every(x => I.educationPaths.includes(x.id))) out.add('path')
    if (CHILD_CAREERS.every(x => I.careers.includes(x.id))) out.add('career')
    if (HEIR_ROLES.every(x => I.heirRoles.includes(x.id))) out.add('role')
    return out
  }

  private childrenHtml(s: GameState, married: boolean): string {
    const d = s.dynasty
    const crises = s.childCrises ?? []
    const kids = s.dynastyKids()
    const succ = kids.length > 0
      ? fmt('ref_life_kid_succ_with_fmt', { age: String(SUCCESSION_START_AGE) })
      : fmt('ref_life_kid_succ_none_fmt', { amount: fmtMoney(s.heirlessDeathPenalty()), note: t(s.insurance.dynasty ? 'ref_life_kid_succ_ins_on' : 'ref_life_kid_succ_ins_off') })
    // Devir önizlemesi: adaylar motorun successionCandidates()'ından; nesil bonusu devirden sonra tüm gelire eklenir.
    const cands = s.successionCandidates()
    const genNow = Math.round(dynastyGenerationBonus(d.generation) * 100)
    const genNext = Math.round(dynastyGenerationBonus(d.generation + 1) * 100)
    const genLine = cands.length > 0
      ? `<br>${fmt('ref_life_kid_succ_gen_fmt', { n: String(cands.length), gen: String(d.generation + 1), next: String(genNext), now: String(genNow) })}`
      : ''
    let inner = `<div class="life-note">${succ}${genLine}${kids.length > 0 ? `<br>${t('ref_life_kid_hint')}` : ''}</div>`
    if (kids.length > 0) {
      inner += `<div class="life-list">${kids.map((c: ChildRecord) => {
        const age = Math.floor(gameYearsElapsed(s.gameTimeMs, c.bornGameDay))
        const eduPct = Math.round((c.educationXp / CHILD_EDUCATION_MAX) * 100)
        const careerInfo = c.career ? childCareerDef(c.career) : null
        const role = careerInfo ? `${careerInfo.emoji} ${childCareerName(careerInfo)}` : (age >= 18 ? t('ref_life_career_pending') : t('ref_life_in_education'))
        const crisis = crises.find(x => x.childId === c.id)
        const ts = s.childTimeStatus(c.id)
        const can = ts.canSpend
        const tags = [
          crisis ? `<span class="life-tag warn">${t('ref_life_kid_crisis_tag')}</span>` : '',
        ].filter(Boolean).join(' ')
        return this.row({
          key: `c_${c.id}`, ico: age < 13 ? '👶' : '🧒',
          name: escapeHtml(c.name), tags,
          effect: `🎂 ${age} · ${traitLabel(c.trait)} · ${role}`,
          state: 'can',
          action: can ? btn(`child_time:${c.id}`, `❤️ ${t('ref_life_spend_time')}`) : btn('', `❤️ ${t('ref_life_spend_time')}`, { disabled: true }),
          why: !can ? t(ts.reason === 'done_today' ? 'ref_life_kid_time_done' : 'ref_life_kid_time_full') : undefined,
          extra: crisis ? this.crisisRowHtml(s, c) : undefined,
          att: crisis ? 'child_crisis' : undefined,
          attSub: crisis ? c.id : undefined,
          details: this.kidDetails(s, c) + `<div class="life-kid__line">${t('ref_life_kid_time_effect')}</div>`,
          meter: `<div class="life-bars">
            <span>🎓 ${t('ref_life_education_label')} ${eduPct}%</span>
            <div class="ref-perf-track sm"><div class="ref-perf-fill ${eduPct >= 70 ? 'high' : 'medium'}" style="width:${eduPct}%"></div></div>
            ${c.happiness !== undefined ? `<span>😊 ${Math.round(c.happiness)}%</span>` : ''}
          </div>`,
        })
      }).join('')}</div>`
    } else {
      inner += `<div class="life-empty"><span class="life-empty__ico">👶</span><div>
        <div class="life-empty__title">${t('ref_life_no_children_title')}</div>
        <div class="life-empty__desc">${married ? t('ref_life_children_arrive_info') : t('ref_life_no_children_single_info')}</div></div></div>`
    }
    return this.sec(t('ref_life_children_section_title'), fmt('ref_life_children_count_fmt', { count: `${kids.length}/${MAX_CHILDREN}` }), inner)
  }

  /* ── Arkadaşlar ──────────────────────────────────────────────────── */

  private nextFriendUnlock(s: GameState): string {
    const fs = s.friendships
    if (!fs) return ''
    const left = FRIEND_TYPES.filter(def => !fs.friends.some(f => f.typeId === def.id)).map(def => def.unlockAt)
    return left.length ? String(Math.min(...left)) : ''
  }

  /** Arkadaşın bonusu: motorun kendi fonksiyonları, ilişki 0..100 taranarak eşik bulunur (sayı sabitlenmez). */
  private friendPerk(f: FriendState): { text: string; at: number } {
    const mk = (r: number): FriendshipsState => ({ friends: [{ ...f, relationship: r }], lastFriendshipTickDay: 0 })
    const m2 = (n: number): string => String(Math.round(n * 100) / 100)
    for (let r = 0; r <= 100; r++) {
      const c = mk(r)
      const parts: string[] = []
      const inc = friendshipIncomeMult(c); if (inc !== 1) parts.push(fmt('ref_life_fr_eff_income_fmt', { m: m2(inc) }))
      const cost = friendshipCostMult(c); if (cost !== 1) parts.push(fmt('ref_life_fr_eff_cost_fmt', { m: m2(cost) }))
      const pre = friendshipPrestigeMult(c); if (pre !== 1) parts.push(fmt('ref_life_fr_eff_prestige_fmt', { m: m2(pre) }))
      const st = friendshipStressDaily(c); if (st !== 0) parts.push(fmt('ref_life_fr_eff_stress_fmt', { n: String(Math.abs(st)) }))
      const rep = friendshipReputationMonthly(c); if (rep > 0) parts.push(fmt('ref_life_fr_eff_rep_fmt', { n: String(rep) }))
      if (parts.length) return { text: parts.join(' · '), at: r }
    }
    return { text: t('ref_life_fr_eff_none'), at: 100 }
  }

  private friendsHtml(s: GameState): string {
    const fs = s.friendships
    if (!fs) return ''
    const day = gameDay(s.gameTimeMs)   // arkadaşa para gönderme önizlemesi için
    const nextAt = this.nextFriendUnlock(s)
    const rows = fs.friends.map(f => {
      const def = friendTypeDef(f.typeId)
      const rel = Math.round(f.relationship)
      const perk = this.friendPerk(f)
      const activeBonus = f.relationship >= perk.at
      const timeDone = !s.canSpendTimeWithFriend(f.typeId)
      const full = f.relationship >= 100
      const canMoney = s.money >= FRIEND_SEND_MONEY_COST && !full
      const timeBtn = !timeDone && !full ? btn(`friend_time:${f.typeId}`, t('ref_life_fr_time_btn')) : btn('', t('ref_life_fr_time_btn'), { disabled: true })
      const key = `friend_money:${f.typeId}`
      const moneyBtn = canMoney ? btn(`ask:${key}`, `${t('ref_life_fr_money_btn')} · ${fmtMoney(FRIEND_SEND_MONEY_COST)}`, { kind: 'ghost' }) : btn('', `${t('ref_life_fr_money_btn')} · ${fmtMoney(FRIEND_SEND_MONEY_COST)}`, { disabled: true })
      const clone: FriendshipsState = { friends: [{ ...f }], lastFriendshipTickDay: 0 }
      previewSendMoney(clone, f.typeId, day)
      const preview = fmt('ref_life_fr_money_preview_fmt', { cost: fmtMoney(FRIEND_SEND_MONEY_COST), after: fmtMoney(s.money - FRIEND_SEND_MONEY_COST), from: String(rel), to: String(Math.round(clone.friends[0]!.relationship)) })
      const whys = [
        full ? t('ref_life_fr_full') : timeDone ? t('ref_life_fr_time_done') : t('ref_life_fr_time_effect'),
        !full && s.money < FRIEND_SEND_MONEY_COST ? this.missingText(s, FRIEND_SEND_MONEY_COST) : '',
      ].filter(Boolean).join(' · ')
      return {
        o: {
          key: `f_${f.typeId}`, ico: hasArt('arkadaslar', friendKey(f.typeId, f.name)) ? portraitIco('arkadaslar', friendKey(f.typeId, f.name), def.emoji) : iconIco('arkadas-turleri', f.typeId, def.emoji), name: f.name,
          tags: `<span class="life-tag${activeBonus ? ' on' : ''}">${activeBonus ? `✓ ${t('ref_life_active_short')}` : friendName(def)}</span>`,
          effect: `🎁 ${perk.text} · ${fmt('ref_life_fr_perk_at_fmt', { at: String(perk.at) })}`,
          state: activeBonus ? 'owned' : 'can', cost: 0,
          action: `${timeBtn}${moneyBtn}`,
          why: whys,
          meter: `<div class="life-bars"><span>${t('ref_life_fr_rel_label')} ${rel}%</span><div class="ref-perf-track sm"><div class="ref-perf-fill ${rel >= perk.at ? 'high' : 'medium'}" style="width:${rel}%"></div></div></div>`,
          confirmHtml: this.confirmBlock(key, preview, `${t('ref_life_confirm')} · −${fmtMoney(FRIEND_SEND_MONEY_COST)}`),
        } as RowOpts,
      }
    })
    const inner = `<div class="life-hint">${t('ref_life_fr_hint')}</div>`
      + (rows.length ? this.list('friends', rows) : `<div class="life-note">${t('ref_life_fr_none')}</div>`)
      + (nextAt ? `<div class="life-hint">${fmt('ref_life_fr_next_fmt', { amount: fmtMoney(Number(nextAt)) })}</div>` : '')
    return this.sec(t('ref_life_fr_title'), String(fs.friends.length), inner)
  }

  private siblingsHtml(s: GameState): string {
    const siblings = (s.siblings ?? []) as Sibling[]
    if (siblings.length === 0) return ''
    const alive = siblings.filter(x => x.isAlive)
    const rows = siblings.map(sib => {
      const clone = { ...sib }; visitSibling(clone)
      const gain = clone.relationshipScore - sib.relationshipScore
      const can = s.money >= VISIT_SIBLING_COST
      const rel = sib.isAlive
        ? `<div class="ref-perf-track sm"><div class="ref-perf-fill ${sib.relationshipScore >= 70 ? 'high' : 'medium'}" style="width:${sib.relationshipScore}%"></div></div>`
        : ''
      return {
        o: {
          key: `s_${sib.id}`, ico: portraitIco('kardesler', siblingKey(sib.relation, sib.name), sib.relation === 'brother' ? '👦' : '👧'), name: sib.name,
          tags: sib.isAlive ? '' : `<span class="life-tag">${t('ref_life_deceased_label')}</span>`,
          effect: sib.isAlive
            ? `${sib.age} ${t('ref_age_suffix')} · ${t('ref_life_relationship_label')} ${sib.relationshipScore}% → ${Math.min(100, sib.relationshipScore + gain)}% · ${fmt('ref_life_sibling_legacy_fmt', { amount: fmtMoney(siblingInheritance(sib)) })}`
            : `${sib.age} ${t('ref_age_suffix')}`,
          state: sib.isAlive ? (can ? 'can' : 'short') : 'locked', cost: VISIT_SIBLING_COST,
          action: sib.isAlive
            ? (can ? btn(`visit_sibling:${sib.id}`, `${t('ref_life_visit_button_prefix')} · ${fmtMoney(VISIT_SIBLING_COST)}`) : btn('', `🔒 ${fmtMoney(VISIT_SIBLING_COST)}`, { disabled: true }))
            : '',
          why: sib.isAlive && !can ? this.missingText(s, VISIT_SIBLING_COST) : undefined,
          meter: rel,
        } as RowOpts,
      }
    })
    return this.sec(t('ref_life_siblings_title'), fmt('ref_life_active_count_fmt', { count: String(alive.length) }), this.list('sib', rows))
  }

  /* ── 🏠 EV & MÜLK ───────────────────────────────────────────────── */

  private buildProperty(): void {
    const wrap = this.tabs.section('property')
    const s = this.state
    if (!s) {
      wrap.innerHTML = ''
      wrap.appendChild(demoBanner(i18n.t('ref_life_demo_home')))
      return
    }
    const ls = s.lifestyle
    // Ayın sonunda gerçekten çekilecek TÜM kalemler: konut/araç/evcil hayvan × profil çarpanı + hobi ücreti.
    // Motor tek bir `monthlyBill()` sunuyorsa o kullanılır (tek kaynak); yoksa aynı toplam burada kurulur.
    const engineBill = (s as unknown as { monthlyBill?: () => { total?: number } }).monthlyBill
    const expense = Math.round(typeof engineBill === 'function'
      ? (engineBill.call(s).total ?? 0)
      : lifestyleMonthlyExpense(ls) * (s.profileExpenseMult ?? 1) + hobbyMonthlyCost(s.hobby))
    const rental = Math.round(lifestyleRentalIncome(ls))
    const homeDef = RESIDENCES.find(r => r.id === ls.residence)
    const vehDef = VEHICLES.find(v => v.id === ls.vehicle)
    const buyRes = RESIDENCES.filter(r => r.buyCost > 0)
    const buyVeh = VEHICLES.filter(v => v.buyCost > 0)

    // sıradaki adım
    let next: string
    let nextNav: { tab: string; label: string } | undefined
    const noIncome = dailyNetIncomeOf(s) <= 0
    if (ls.residence === 'kira' && buyRes[0]) {
      const r = buyRes[0]
      // LS-24: süre (ETA) bu kartta değil; aşağıdaki satırda tek kez gösterilir.
      next = fmt('ref_life_next_home_fmt', { rent: fmtMoney(homeDef?.monthlyRent ?? 0), name: residenceName(r), cost: fmtMoney(r.buyCost), eta: '' }).trim()
    } else if (ls.vehicle === 'yuruyus' && buyVeh[0]) {
      const v = buyVeh[0]
      next = fmt('ref_life_next_vehicle_fmt', { name: vehicleName(v), cost: fmtMoney(v.buyCost), eta: '' }).trim()
    } else if (ls.ownedResidences.some(r => r.id !== ls.residence && !r.isRenting) || ls.ownedVehicles.some(v => v.id !== ls.vehicle && !v.isRenting)) {
      next = t('ref_life_next_rent_out')
    } else {
      next = t('ref_life_next_property_ok')
    }
    if (noIncome && s.money < (buyRes[0]?.buyCost ?? 0)) nextNav = { tab: 'career', label: t('ref_life_go_earn') }

    let html = `
      <div class="life-sum">
        ${this.chips([
          ['💳', fmtMoney(expense), `${t('ref_life_expense')} ${t('ref_life_monthly_unit')}`],
          ['🔑', rental > 0 ? fmtMoney(rental) : '—', `${t('ref_life_rental_income_label')} ${t('ref_life_monthly_unit')}`],
          ['⭐', `+${lifestyleReputationBonus(ls)}`, t('ref_life_rep_bonus')],
        ])}
        <div class="life-sum__line">🏠 ${homeDef ? residenceName(homeDef) : ''} · ${vehDef ? `${vehDef.emoji} ${vehicleName(vehDef)}` : ''}</div>
        ${expense > 0 ? `<div class="life-sum__line">💳 ${fmt('ref_life_ls_bill_next_fmt', { days: String(30 - (gameDay(s.gameTimeMs) % 30)), amount: fmtMoney(expense) })}</div>` : ''}
        ${expense > 0 && s.money < expense ? `<div class="life-sum__line life-sum__line--warn">⚠ ${t('ref_life_ls_bill_short')}</div>` : ''}
        ${this.nextStep(next, nextNav)}
      </div>`

    // Konutlar
    const resRows = buyRes.map(def => {
      const entries = ls.ownedResidences.filter(r => r.id === def.id)
      const count = entries.length
      const owned = count > 0
      const isHome = ls.residence === def.id
      const renting = entries.some(r => r.isRenting)
      const rentInc = defaultRentalIncome(def.id)
      const sell = residenceSellValue(def.id)
      const canBuy = s.money >= def.buyCost
      const sellable = isHome ? count - 1 : count
      const living = ls.residence === 'kira'
      const reliefDay = this.residenceRelief(s, def.id)
      const benefits = `😊 +${def.happinessBonus} · ⭐ +${def.reputationBonus}${reliefDay > 0 ? ` · 😌 −${reliefDay} ${t('ref_life_stress_per_day_unit')}` : ''}`
      const sellKey = `sell_res:${def.id}`
      const buyKey = `buy_res:${def.id}`
      const useKey = `use_res:${def.id}`
      const sellPreview = fmt('ref_life_sell_preview_fmt', { amount: fmtMoney(sell), cost: fmtMoney(def.buyCost), loss: fmtMoney(def.buyCost - sell), after: fmtMoney(s.money + sell) })
      const buyPreview = living
        ? fmt('ref_life_buy_home_preview_fmt', { cost: fmtMoney(def.buyCost), after: fmtMoney(s.money - def.buyCost), rent: fmtMoney(homeDef?.monthlyRent ?? 0), rep: String(def.reputationBonus), stress: `${reliefDay > 0 ? '−' : ''}${reliefDay} ${t('ref_life_stress_per_day_unit')}` })
        : fmt('ref_life_buy_spare_preview_fmt', { cost: fmtMoney(def.buyCost), after: fmtMoney(s.money - def.buyCost), rent: fmtMoney(rentInc), sell: fmtMoney(sell) })
      let action = ''
      let why: string | undefined
      let effect: string
      if (owned) {
        effect = `${benefits}${isHome ? '' : ` · 🔑 +${fmtMoney(rentInc)}${t('ref_life_monthly_unit')}`}`
        const useBtn = isHome ? '' : btn(`ask:${useKey}`, `🏠 ${t('ref_life_move_in')}`)
        const rentBtn = isHome && !renting
          ? btn('', t('ref_life_set_rental'), { disabled: true })
          : btn(`rent_res:${def.id}`, renting ? `🔑 ${t('ref_life_renting_state')}` : `${t('ref_life_set_rental')} · +${fmtMoney(rentInc)}`, { kind: renting ? 'warn' : '' })
        const sellBtn = sellable > 0
          ? btn(`ask:${sellKey}`, `${t('ref_life_sell_action')} · +${fmtMoney(sell)}`, { kind: 'danger' })
          : btn('', t('ref_life_sell_action'), { disabled: true, kind: 'danger' })
        action = `${useBtn}${rentBtn}${sellBtn}`
        if (isHome && sellable <= 0) why = t('ref_life_cant_rent_home')
      } else {
        effect = living
          ? `${benefits}${homeDef && homeDef.monthlyRent > 0 ? ` · ${fmt('ref_life_stops_rent_fmt', { rent: fmtMoney(homeDef.monthlyRent) })}` : ''}`
          : `${benefits} · 🔑 +${fmtMoney(rentInc)}${t('ref_life_monthly_unit')}`
        action = canBuy ? btn(`ask:${buyKey}`, `${t('ref_life_buy_button_prefix')} · ${fmtMoney(def.buyCost)}`) : btn('', `🔒 ${fmtMoney(def.buyCost)}`, { disabled: true })
        why = canBuy ? undefined : this.missingText(s, def.buyCost)
      }
      return {
        o: {
          key: `r_${def.id}`, ico: def.emoji, cover: coverStrip('konut', def.id), name: residenceName(def),
          tags: owned ? `<span class="life-tag on">${isHome ? `🏠 ${t('ref_life_living_here')}` : `✓ ${t('ref_life_owned_badge')}`}${count > 1 ? ` ×${count}` : ''}</span>` : '',
          effect, details: `${residenceDesc(def)}<br>${benefits}<br>${t('ref_life_resale_note')} ${fmtMoney(sell)}`,
          state: owned ? 'owned' : canBuy ? 'can' : 'short', cost: def.buyCost,
          action, why, meter: owned || canBuy ? undefined : meterHtml(s.money, def.buyCost),
          confirmHtml: this.confirmBlock(sellKey, sellPreview, `${t('ref_life_confirm')} · +${fmtMoney(sell)}`)
            + this.confirmBlock(buyKey, buyPreview, `${t('ref_life_confirm')} · −${fmtMoney(def.buyCost)}`)
            + this.confirmBlock(useKey, this.switchPreview(s, 'res', def.id), t('ref_life_confirm')),
        } as RowOpts,
      }
    })
    html += this.sec(t('ref_life_residences_title'), fmt('ref_life_owned_count_fmt', { count: String(ls.ownedResidences.length) }), this.list('res', resRows))

    // Ev odaları
    const roomRows = HOME_ROOMS.map(room => {
      const owned = hasHomeRoom(ls, room.id)
      const can = s.money >= room.cost
      return {
        o: {
          key: `room_${room.id}`, ico: iconIco('ev-odalari', room.id, room.emoji), name: homeRoomName(room),
          tags: owned ? `<span class="life-tag on">✓ ${t('ref_life_owned_badge')}</span>` : '',
          effect: homeRoomBonus(room), state: owned ? 'owned' : can ? 'can' : 'short', cost: room.cost,
          action: owned ? '' : can ? btn(`ask:buy_room:${room.id}`, `${t('ref_life_buy_button_prefix')} · ${fmtMoney(room.cost)}`) : btn('', `🔒 ${fmtMoney(room.cost)}`, { disabled: true }),
          why: owned || can ? undefined : this.missingText(s, room.cost),
          meter: owned || can ? undefined : meterHtml(s.money, room.cost),
          confirmHtml: this.confirmBlock(`buy_room:${room.id}`, `${fmtMoney(room.cost)} → ${fmtMoney(s.money - room.cost)} · ${homeRoomBonus(room)}`, `${t('ref_life_confirm')} · −${fmtMoney(room.cost)}`),
        } as RowOpts,
      }
    })
    html += this.sec(t('ref_life_rooms_title'), `${(ls.homeRooms ?? []).length}/${HOME_ROOMS.length}`, this.list('rooms', roomRows))

    // Araçlar
    const vehRows = buyVeh.map(def => {
      const entries = ls.ownedVehicles.filter(v => v.id === def.id)
      const count = entries.length
      const owned = count > 0
      const isCur = ls.vehicle === def.id
      const renting = entries.some(v => v.isRenting)
      const rentInc = defaultVehicleRentalIncome(def.id)
      const sell = vehicleSellValue(def.id)
      const canBuy = s.money >= def.buyCost
      const sellable = isCur ? count - 1 : count
      const walking = ls.vehicle === 'yuruyus'
      const stats = `⭐ +${def.reputationBonus} · ${t('ref_life_income_multiplier_label')} ×${def.incomeMult} · ${t('ref_life_maintenance_label')} ${fmtMoney(def.monthlyUpkeep)}${t('ref_life_monthly_unit')}`
      const sellKey = `sell_veh:${def.id}`
      const buyKey = `buy_veh:${def.id}`
      const useKey = `use_veh:${def.id}`
      const sellPreview = fmt('ref_life_sell_preview_fmt', { amount: fmtMoney(sell), cost: fmtMoney(def.buyCost), loss: fmtMoney(def.buyCost - sell), after: fmtMoney(s.money + sell) })
      const buyPreview = walking
        ? fmt('ref_life_buy_veh_preview_fmt', { cost: fmtMoney(def.buyCost), after: fmtMoney(s.money - def.buyCost), rep: String(def.reputationBonus), mult: `×${def.incomeMult}`, upkeep: fmtMoney(def.monthlyUpkeep) })
        : fmt('ref_life_buy_spare_preview_fmt', { cost: fmtMoney(def.buyCost), after: fmtMoney(s.money - def.buyCost), rent: fmtMoney(rentInc), sell: fmtMoney(sell) })
      let action = ''
      let why: string | undefined
      let effect: string
      if (owned) {
        effect = `${stats}${isCur ? '' : ` · 🔑 +${fmtMoney(rentInc)}${t('ref_life_monthly_unit')}`}`
        const useBtn = isCur ? '' : btn(`ask:${useKey}`, `🚗 ${t('ref_life_use_this')}`)
        const rentBtn = isCur && !renting
          ? btn('', t('ref_life_set_rental'), { disabled: true })
          : btn(`rent_veh:${def.id}`, renting ? `🔑 ${t('ref_life_renting_state')}` : `${t('ref_life_set_rental')} · +${fmtMoney(rentInc)}`, { kind: renting ? 'warn' : '' })
        const sellBtn = sellable > 0
          ? btn(`ask:${sellKey}`, `${t('ref_life_sell_action')} · +${fmtMoney(sell)}`, { kind: 'danger' })
          : btn('', t('ref_life_sell_action'), { disabled: true, kind: 'danger' })
        action = `${useBtn}${rentBtn}${sellBtn}`
        if (isCur && sellable <= 0) why = t('ref_life_cant_rent_vehicle')
      } else {
        effect = stats
        action = canBuy ? btn(`ask:${buyKey}`, `${t('ref_life_buy_button_prefix')} · ${fmtMoney(def.buyCost)}`) : btn('', `🔒 ${fmtMoney(def.buyCost)}`, { disabled: true })
        why = canBuy ? undefined : this.missingText(s, def.buyCost)
      }
      return {
        o: {
          key: `v_${def.id}`, ico: def.emoji, cover: coverStrip('arac', def.id), name: vehicleName(def),
          tags: owned ? `<span class="life-tag on">${isCur ? `🚗 ${t('ref_life_in_use')}` : `✓ ${t('ref_life_owned_badge')}`}${count > 1 ? ` ×${count}` : ''}</span>` : '',
          effect, details: `${vehicleDesc(def)}<br>${stats}<br>${t('ref_life_resale_note')} ${fmtMoney(sell)}`,
          state: owned ? 'owned' : canBuy ? 'can' : 'short', cost: def.buyCost,
          action, why, meter: owned || canBuy ? undefined : meterHtml(s.money, def.buyCost),
          confirmHtml: this.confirmBlock(sellKey, sellPreview, `${t('ref_life_confirm')} · +${fmtMoney(sell)}`)
            + this.confirmBlock(buyKey, buyPreview, `${t('ref_life_confirm')} · −${fmtMoney(def.buyCost)}`)
            + this.confirmBlock(useKey, this.switchPreview(s, 'veh', def.id), t('ref_life_confirm')),
        } as RowOpts,
      }
    })
    html += this.sec(t('ref_life_vehicles_title'), fmt('ref_life_owned_count_fmt', { count: String(ls.ownedVehicles.length) }), this.list('veh', vehRows))
    wrap.innerHTML = html
  }

  /* ── ✨ YAŞAM TARZI ──────────────────────────────────────────────── */

  private buildLifestyle(): void {
    const wrap = this.tabs.section('lifestyle')
    const s = this.state
    if (!s) {
      wrap.innerHTML = ''
      wrap.appendChild(demoBanner(i18n.t('ref_life_demo_travel')))
      return
    }
    const ls = s.lifestyle
    const day = gameDay(s.gameTimeMs)
    const stress = Math.round(ls.stress)
    const relief = this.reliefPerDay(s)
    const penalty = stressIncomePenalty(ls.stress, ls.burnoutDays)
    const activeHobby = s.hobby.hobbyId ? HOBBIES.find(h => h.id === s.hobby.hobbyId) : null
    const cheapestRelief = [...WELLBEING_ACTIVITIES].sort((a, b) => s.wellbeingStatus(a.id).cost - s.wellbeingStatus(b.id).cost)[0]!
    const cheapestCost = s.wellbeingStatus(cheapestRelief.id).cost
    const cheapestAny = Math.min(cheapestCost, ...PETS.map(p => p.buyCost))
    const travelActive = s.travel.travelBonusUntilDay > day ? TRAVEL_DESTINATIONS.find(d => d.id === s.travel.lastDestinationId) : undefined

    let next: string
    let nextNav: { tab: string; label: string } | undefined
    if (s.money < cheapestAny) {
      next = fmt('ref_life_next_early_fmt', { cost: fmtMoney(cheapestAny), eta: this.missingText(s, cheapestAny) })
      nextNav = { tab: dailyNetIncomeOf(s) > 0 ? 'firms' : 'career', label: t('ref_life_go_earn') }
    } else if (stress >= 40 && penalty < 1) {
      // en ucuz bütçeye uygun rahatlama
      const best = [...WELLBEING_ACTIVITIES].filter(w => s.wellbeingStatus(w.id).canBuy).sort((a, b) => s.wellbeingStatus(a.id).cost / a.stressReduction - s.wellbeingStatus(b.id).cost / b.stressReduction)[0]
      next = best
        ? fmt('ref_life_next_stress_fmt', { stress: String(stress), mult: `×${penalty}`, name: wellbeingName(best), cost: fmtMoney(s.wellbeingStatus(best.id).cost), n: String(this.reliefNow(s, best.stressReduction)) })
        : fmt('ref_life_next_early_fmt', { cost: fmtMoney(cheapestCost), eta: this.missingText(s, cheapestCost) })
    } else if (!activeHobby) {
      next = t('ref_life_next_hobby')
    } else {
      const nextTrip = TRAVEL_DESTINATIONS.find(d => s.totalEarned < d.unlockAt || s.money < d.cost)
      next = nextTrip ? fmt('ref_life_next_trip_fmt', { name: travelName(nextTrip), cost: fmtMoney(nextTrip.cost) }) : t('ref_life_next_all_ok')
    }

    let html = `
      <div class="life-sum">
        ${this.chips([
          ['😰', `${stress}%`, t(stressLabelKey(stress))],
          ['🧘', relief > 0 ? `−${relief}` : '0', t('ref_life_stress_per_day_unit')],
          ['💼', `×${penalty}`, t('ref_life_income_by_stress')],
        ])}
        ${travelActive ? `<div class="life-sum__line">✨ <b>${travelName(travelActive)}</b> — ${travelBonus(travelActive)} (${fmt('ref_life_days_remaining', { days: String(s.travel.travelBonusUntilDay - day) })})</div>` : ''}
        ${this.wellbeingDaysLeft(s, 'terapi') > 0 ? `<div class="life-sum__line">🛋️ ${fmt('ref_life_ls_effect_active_fmt', { what: wellbeingName(WELLBEING_ACTIVITIES.find(w => w.id === 'terapi')!), n: String(this.restReliefPerDay(s, 'therapy')), days: String(this.wellbeingDaysLeft(s, 'terapi')) })}</div>` : ''}
        ${this.wellbeingDaysLeft(s, 'meditasyon') > 0 ? `<div class="life-sum__line">🌴 ${fmt('ref_life_ls_effect_active_fmt', { what: t('ref_life_ls_rest_word'), n: String(this.restReliefPerDay(s, 'rest')), days: String(this.wellbeingDaysLeft(s, 'meditasyon')) })}</div>` : ''}
        ${activeHobby ? `<div class="life-sum__line">${activeHobby.emoji} ${hobbyName(activeHobby)} — ${s.hobby.bonusActive ? hobbyBonus(activeHobby) : fmt('ref_life_hobby_ramp_fmt', { m: String(Math.min(3, s.hobby.monthsActive)) })}</div>` : ''}
        ${this.nextStep(next, nextNav)}
      </div>`

    // Rahatlama & sağlık
    const wbRows = WELLBEING_ACTIVITIES.map(w => {
      const wst = s.wellbeingStatus(w.id)
      const wCost = wst.cost
      const left = wst.daysLeft
      const active = wst.reason === 'active'
      // Dinlenme etkileri tek zamanlayıcıyı paylaşır (terapi hariç): sürüyorsa BU kartın etkisi olduğu bilinmeden ✓ konmaz.
      const ownFlag = (wst as { ownActive?: boolean }).ownActive
      const own = active && (w.id === 'terapi' || ownFlag === true)
      const shared = active && !own
      const can = wst.canBuy
      const relief = this.reliefNow(s, w.stressReduction)
      const effectParts = [
        relief > 0 ? `😌 ${fmt('ref_life_relief_now_fmt', { n: String(relief) })}` : '',
        w.durationDays ? `🌴 ${fmt('ref_life_ls_vac_effect_fmt', { days: String(w.durationDays), n: String(this.restReliefPerDay(s, w.id === 'terapi' ? 'therapy' : 'rest')) })}` : '',
        this.perStress(wCost, relief),
      ].filter(Boolean)
      let why: string | undefined
      if (shared) why = fmt('hp_life_rest_shared_fmt', { days: String(left) })
      else if (active) why = fmt('ref_life_ls_already_active', { days: String(left) })
      else if (wst.reason === 'no_stress') why = t('ref_life_stress_already_low')
      else if (wst.reason === 'cost') why = this.missingText(s, wCost)
      return {
        o: {
          key: `w_${w.id}`, ico: iconIco('saglik-aktiviteleri', w.id, w.emoji), name: wellbeingName(w),
          tags: own ? `<span class="life-tag on">${fmt('ref_life_days_remaining', { days: String(left) })}</span>` : '',
          effect: effectParts.join(' · '),
          details: `${w.incomePenaltyDays > 0 ? '' : wellbeingDesc(w)}${stress < 10 ? `${w.incomePenaltyDays > 0 ? '' : '<br>'}${t('ref_life_stress_already_low')}` : ''}` || undefined,
          state: own ? 'owned' : can ? 'can' : 'short', cost: wCost,
          action: can ? btn(`wellbeing:${w.id}`, fmtMoney(wCost)) : btn('', `${own ? '✓' : shared ? '⏳' : wst.reason === 'no_stress' ? '😌' : '🔒'} ${fmtMoney(wCost)}`, { disabled: true }),
          why,
          meter: can || active || wst.reason === 'no_stress' ? undefined : meterHtml(s.money, wCost),
        } as RowOpts,
      }
    })
    html += this.sec(t('ref_life_wellbeing_health_title'), fmt('ref_life_count_pieces_fmt', { count: String(wbRows.length) }), this.list('wb', wbRows))

    // Seyahat
    const trRows = TRAVEL_DESTINATIONS.map(dest => {
      const unlocked = s.totalEarned >= dest.unlockAt
      const can = unlocked && s.money >= dest.cost
      const isActive = travelActive?.id === dest.id
      const relief = this.reliefNow(s, dest.stressReduction)
      const effectParts = [
        `😌 ${fmt('ref_life_relief_now_fmt', { n: String(relief) })}`,
        dest.incomePenaltyDays > 0 ? `🌴 ${fmt('ref_life_ls_vac_effect_fmt', { days: String(dest.incomePenaltyDays), n: String(this.restReliefPerDay(s, 'rest')) })}` : '',
        this.perStress(dest.cost, relief),
        `🎁 ${travelBonus(dest)}`,
      ].filter(Boolean)
      let why: string | undefined
      if (!unlocked) why = `${this.lockedText(s, dest.unlockAt)}`
      else if (!can) why = this.missingText(s, dest.cost)
      const key = `travel:${dest.id}`
      const warns: string[] = []
      const swap = s.travelReplacesActiveBonus(dest.id)
      if (swap.replaces) warns.push(fmt('ref_life_ls_travel_replace_fmt', { name: travelActive ? travelName(travelActive) : String(swap.type ?? ''), days: String(swap.daysLeft) }))
      const preview = `${fmtMoney(dest.cost)} → ${fmtMoney(s.money - dest.cost)} · ${effectParts.join(' · ')}${warns.length ? `<br><b>⚠ ${warns.join(' ')}</b>` : ''}`
      return {
        o: {
          key: `t_${dest.id}`, ico: dest.emoji, name: travelName(dest),
          tags: isActive ? `<span class="life-tag on">${fmt('ref_life_days_remaining', { days: String(s.travel.travelBonusUntilDay - day) })}</span>` : '',
          effect: effectParts.join(' · '), details: travelDesc(dest),
          state: !unlocked ? 'locked' : can ? 'can' : 'short', cost: dest.cost,
          action: can ? btn(`ask:${key}`, `${t('ref_life_go_button')} · ${fmtMoney(dest.cost)}`) : btn('', `🔒 ${fmtMoney(dest.cost)}`, { disabled: true }),
          why, meter: can ? undefined : meterHtml(unlocked ? s.money : s.totalEarned, unlocked ? dest.cost : dest.unlockAt),
          confirmHtml: this.confirmBlock(key, preview, `${t('ref_life_confirm')} · −${fmtMoney(dest.cost)}`),
        } as RowOpts,
      }
    })
    html += this.sec(t('ref_life_travel_section_title'), fmt('ref_life_trips_count_fmt', { count: String(s.travel.totalTrips) }), this.list('travel', trRows))

    // Hobi
    const hobbyRows = HOBBIES.map(h => {
      const active = s.hobby.hobbyId === h.id
      const key = `hobby:${h.id}`
      const needsConfirm = !!s.hobby.hobbyId && !active
      return {
        o: {
          key: `h_${h.id}`, ico: iconIco('hobi', h.id, h.emoji), name: hobbyName(h),
          tags: active ? `<span class="life-tag on">✓ ${t('ref_life_active_short')}</span>` : '',
          effect: `🎁 ${hobbyBonus(h)} · ${fmtMoney(h.monthlyCost)}${t('ref_life_monthly_unit')}`,
          details: `${hobbyDesc(h)}<br>${t('ref_life_hobby_ramp_note')}`,
          state: active ? 'owned' : 'can', cost: active ? 0 : h.monthlyCost,
          action: active ? '' : btn(needsConfirm ? `ask:${key}` : key, t('ref_life_select_button')),
          confirmHtml: needsConfirm ? this.confirmBlock(key, fmt('ref_life_hobby_switch_fmt', { name: hobbyName(h), cost: fmtMoney(h.monthlyCost) }), t('ref_life_confirm')) : '',
        } as RowOpts,
      }
    })
    html += this.sec(t('ref_life_hobby_label'), activeHobby ? hobbyName(activeHobby) : t('ref_life_hobby_not_selected'), this.list('hobby', hobbyRows))

    // Evcil hayvanlar
    const ownedPets = ls.ownedPets ?? []
    const petOwnedRows = ownedPets.map((pet, i) => {
      const petDef = PETS.find(p => p.id === pet.id)
      const elapsed = day - pet.adoptedDay
      const lifePct = Math.max(0, Math.min(100, Math.round((1 - elapsed / pet.lifespanDays) * 100)))
      return {
        o: {
          key: `po_${i}`, ico: iconIco('evcil-hayvan', pet.id, petDef?.emoji ?? '🐾'), name: pet.name, tags: `<span class="life-tag on">✓ ${t('ref_life_owned_badge')}</span>`,
          effect: `${petDef ? petName(petDef) : ''} · 😌 −${petDef?.dailyStressReduction ?? 0} ${t('ref_life_stress_per_day_unit')}`,
          state: 'owned', cost: 0,
          meter: `<div class="ref-perf-track sm"><div class="ref-perf-fill ${lifePct > 50 ? 'high' : lifePct > 25 ? 'medium' : 'low'}" style="width:${lifePct}%"></div></div>`,
        } as RowOpts,
      }
    })
    const petCatalog = PETS.map(p => {
      const can = s.money >= p.buyCost
      return {
        o: {
          key: `p_${p.id}`, ico: iconIco('evcil-hayvan', p.id, p.emoji), name: petName(p),
          effect: `😌 −${p.dailyStressReduction} ${t('ref_life_stress_per_day_unit')} · ${t('ref_life_maintenance_label')} ${fmtMoney(p.monthlyUpkeep)}${t('ref_life_monthly_unit')}`,
          details: petDesc(p),
          state: can ? 'can' : 'short', cost: p.buyCost,
          action: can ? btn(`ask:buy_pet:${p.id}`, `${t('ref_life_buy_button_prefix')} · ${fmtMoney(p.buyCost)}`) : btn('', `🔒 ${fmtMoney(p.buyCost)}`, { disabled: true }),
          why: can ? undefined : this.missingText(s, p.buyCost),
          meter: can ? undefined : meterHtml(s.money, p.buyCost),
          confirmHtml: this.confirmBlock(`buy_pet:${p.id}`, `${fmtMoney(p.buyCost)} → ${fmtMoney(s.money - p.buyCost)} · 😌 −${p.dailyStressReduction} ${t('ref_life_stress_per_day_unit')} · ${t('ref_life_maintenance_label')} ${fmtMoney(p.monthlyUpkeep)}${t('ref_life_monthly_unit')}`, `${t('ref_life_confirm')} · −${fmtMoney(p.buyCost)}`),
        } as RowOpts,
      }
    })
    html += this.sec(t('ref_life_adopt_section_title'), fmt('ref_life_owned_count_fmt', { count: String(ownedPets.length) }), this.list('pets', [...petOwnedRows, ...petCatalog]))
    wrap.innerHTML = html
  }
}
