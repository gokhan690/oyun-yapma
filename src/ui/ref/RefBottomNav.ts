import { i18n, fmt } from '../../i18n'
import type { AttCountClass } from './refAttention'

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

export function isRefNavTab(v: unknown): v is RefNavTab {
  return typeof v === 'string' && (REF_NAV_TABS as readonly string[]).includes(v)
}

/** Rozet metni: 1–9 olduğu gibi, 10 ve üstü "9+". */
export function navBadgeText(n: number): string {
  return n > 9 ? '9+' : String(n)
}

/** Nav tek sekmenin rozet verisi: toplam (sayılan öğeler) ve rengi belirleyen en yüksek sınıf. */
export interface NavTabCount {
  total: number
  cls: AttCountClass | null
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

  /**
   * Sekme rozetleri: sayılan öğe sayısı (1–9, sonra "9+"). Renk: DECIDE varsa kırmızı; yoksa CLAIM/MILESTONE altın;
   * yalnız TODAY varsa nötr. Sayı 0 ise rozet gizlenir. Yeni görünen rozet bir kez 300 ms büyür (v4-badge-in).
   * Erişilebilir ad: "Kariyer: 4 yapılacak".
   */
  setCounts(counts: Partial<Record<RefNavTab, NavTabCount>>): void {
    this.btns.forEach((btn, id) => {
      const badge = btn.querySelector<HTMLElement>('.ref-nav-btn__badge')
      if (!badge) return
      const c = counts[id]
      const label = i18n.t(TABS.find((t) => t.id === id)!.key)
      if (!c || c.total <= 0 || !c.cls) {
        if (!badge.hidden) { badge.hidden = true; badge.textContent = '' }
        btn.removeAttribute('aria-label')
        return
      }
      const wasHidden = badge.hidden
      badge.hidden = false
      badge.className = `ref-nav-btn__badge is-${c.cls}`
      badge.textContent = navBadgeText(c.total)
      btn.setAttribute('aria-label', fmt('v4_att_nav_aria', { tab: label, n: c.total }))
      if (wasHidden) {
        badge.classList.add('v4-badge-in')
        badge.addEventListener('animationend', () => badge.classList.remove('v4-badge-in'), { once: true })
      }
    })
  }

  onChange(cb: (tab: RefNavTab) => void): void {
    this.onTabChange = cb
  }
}
