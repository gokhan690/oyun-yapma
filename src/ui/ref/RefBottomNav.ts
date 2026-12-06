import { i18n } from '../../i18n'
import type { GameState } from '../../game/GameState'
import { PRODUCERS, isProducerUnlocked } from '../../game/Economy'
import { BINDABLE_CAREER_ACTION_IDS } from '../../game/Career'
import { EXPANSION_CITIES, canUnlockCity } from '../../game/ExpansionMap'
import { DEPARTMENTS, DEPARTMENT_MAX_LEVEL } from '../../game/EmpireDepartments'
import { FIRM_MAX_LEVEL } from '../../game/FirmLevels'

export type RefNavTab = 'home' | 'career' | 'market' | 'firms' | 'empire' | 'life'

interface TabDef {
  id: RefNavTab
  icon: string
  key: 'ref_nav_home' | 'ref_nav_career' | 'ref_nav_firms' | 'ref_nav_market' | 'ref_nav_empire' | 'ref_nav_life'
}

const TABS: TabDef[] = [
  { id: 'home',   icon: '🏠', key: 'ref_nav_home'   },
  { id: 'career', icon: '💼', key: 'ref_nav_career'  },
  { id: 'firms',  icon: '🏢', key: 'ref_nav_firms'   },
  { id: 'market', icon: '📊', key: 'ref_nav_market'  },
  { id: 'empire', icon: '👑', key: 'ref_nav_empire'  },
  { id: 'life',   icon: '👨‍👩‍👧', key: 'ref_nav_life' },
]

export const REF_NAV_TABS: readonly RefNavTab[] = TABS.map((t) => t.id)

/** Firmalar rozeti için en uzun kabul edilen geri dönüş süresi (oyun günü; 1 gün = 12 sn). */
export const FIRMS_BADGE_MAX_PAYBACK_DAYS = 30
/** ...ve günlük gelire en az bu oranda katkı yapmalı (orta oyunda ucuz bir birim "yapılacak iş" sayılmaz). */
export const FIRMS_BADGE_MIN_INCOME_GAIN = 0.02

export function isRefNavTab(v: unknown): v is RefNavTab {
  return typeof v === 'string' && (REF_NAV_TABS as readonly string[]).includes(v)
}

/**
 * Sekme rozetleri: "burada yapılacak bir şey var" sinyali. Tamamen state'ten hesaplanır
 * (kalıcı alan yok) → koşul kalkınca rozet kendiliğinden söner.
 *  - career: iş seçilmemiş VEYA bugün kullanılmamış günlük aksiyon var
 *  - firms : satın alma açık VE alınabilir bir alım/geliştirme geri dönüşü ≤ 30 gün VE günlük geliri ≥ %2 artırıyor
 *  - empire: bekleyen rakip olayı/teklifi VEYA alınabilir departman/şehir (harcama ≤ ~30 günlük gelir)
 */
export function computeNavBadges(s: GameState): Partial<Record<RefNavTab, boolean>> {
  const out: Partial<Record<RefNavTab, boolean>> = {}

  // Kariyer
  const c = s.career
  if (c.jobId == null && !c.isEntrepreneur) {
    out.career = true
  } else if (c.jobId != null) {
    out.career = BINDABLE_CAREER_ACTION_IDS.some((id) => !c.actionsUsedToday.includes(id))
  }

  // Firmalar: "alınabilir" yetmez; geri dönüşü makul (≤ FIRMS_BADGE_MAX_PAYBACK_DAYS gün) bir hamle olmalı.
  if (s.firmsPurchaseUnlocked()) {
    let any = false
    const perDay = Math.max(1, s.incomePerDay())
    const worthIt = (gain: number, cost: number): boolean =>
      gain > 0 && cost / gain <= FIRMS_BADGE_MAX_PAYBACK_DAYS && gain / perDay >= FIRMS_BADGE_MIN_INCOME_GAIN
    for (const def of PRODUCERS) {
      if (def.illegal) continue
      const owned = s.producers[def.id] ?? 0
      if (owned > 0 && s.producerLevel(def.id) < FIRM_MAX_LEVEL) {
        const cost = s.firmLevelUpCostFor(def)
        if (s.money >= cost) {
          const lv = s.firmLevelUpStatus(def)
          const gain = lv.nextIncome - lv.currentIncome
          if (worthIt(gain, cost)) { any = true; break }
        }
      }
      if (isProducerUnlocked(def, s.totalEarned, s.forcedUnlocks, s.ipoCount)) {
        const cost = s.producerCostFor(def, owned, 1)
        if (s.money >= cost) {
          const gain = s.producerIncomeBuyDelta(def, 1)
          if (worthIt(gain, cost)) { any = true; break }
        }
      }
    }
    out.firms = any
  }

  // İmparatorluk
  // Rakip olayı her zaman aksiyon ister; departman/şehir için "makul harcama" (≤ ~30 günlük gelir) şartı.
  const empireCap = Math.max(50_000, s.incomePerDay() * 30)
  let empire = (s.activeRivalEvents?.length ?? 0) > 0 || !!s.pendingRivalOffer
  if (!empire) {
    empire = DEPARTMENTS.some((d) => {
      const lvl = s.departments[d.id] ?? 0
      if (lvl >= DEPARTMENT_MAX_LEVEL) return false
      const cost = s.departmentUpgradeCostFor(d.id)
      return s.money >= cost && cost <= empireCap
    })
  }
  if (!empire) {
    empire = EXPANSION_CITIES.some((city) => city.unlockCost <= empireCap && canUnlockCity(city.id, s.cities, s.money, s.reputation, s.ipoCount).ok)
  }
  out.empire = empire

  return out
}

export class RefBottomNav {
  readonly el: HTMLElement
  private btns = new Map<RefNavTab, HTMLButtonElement>()
  private onTabChange?: (tab: RefNavTab) => void

  constructor(active: RefNavTab = 'firms') {
    this.el = document.createElement('nav')
    this.el.className = 'ref-bottom-nav'

    for (const tab of TABS) {
      const btn = document.createElement('button')
      btn.className = 'ref-nav-btn' + (tab.id === active ? ' active' : '')
      btn.dataset.tab = tab.id
      btn.innerHTML = `
        <span class="ref-nav-btn__ico">${tab.icon}<span class="ref-nav-btn__badge" hidden></span></span>
        <span class="ref-nav-btn__lbl">${i18n.t(tab.key)}</span>
      `
      btn.addEventListener('click', () => {
        this.setActive(tab.id)
        this.onTabChange?.(tab.id)
      })
      this.btns.set(tab.id, btn)
      this.el.appendChild(btn)
    }
  }

  /** `null` → hiçbir sekme seçili değil (Profil/Başarımlar/Bildirimler/Ayarlar açıkken Ana Sayfa yanlışlıkla seçili görünmesin). */
  setActive(tab: RefNavTab | null): void {
    this.btns.forEach((btn, id) => {
      btn.classList.toggle('active', id === tab)
      if (id === tab) btn.setAttribute('aria-current', 'page')
      else btn.removeAttribute('aria-current')
    })
  }

  /** Sekme üstündeki "yapılacak iş var" noktasını aç/kapat (aynı değerde DOM'a dokunmaz). */
  setBadges(badges: Partial<Record<RefNavTab, boolean>>): void {
    this.btns.forEach((btn, id) => {
      const on = !!badges[id]
      const dot = btn.querySelector<HTMLElement>('.ref-nav-btn__badge')
      if (!dot || dot.hidden === !on) return
      dot.hidden = !on
      btn.classList.toggle('has-badge', on)
    })
  }

  onChange(cb: (tab: RefNavTab) => void): void {
    this.onTabChange = cb
  }
}
