import { artImg } from './refArt'
import { i18n, fmt } from '../../i18n'
import { fmtMoney, formatSignedMoneyPerDay, escapeHtml } from './refShared'

export interface HeaderData {
  name: string
  title: string
  age: number
  city: string
  avatarEmoji: string
  /** Oyuncu portresi (paket görseli, cinsiyete göre); yoksa/yüklenmezse emoji. */
  avatarGender?: 'male' | 'female'
  notifCount?: number
  /** Test/overlay modunda header'a kapat (✕) butonu ekler. */
  onClose?: () => void
  /** Avatar/isim alanına tıklayınca profil sayfasını aç. */
  onProfile?: () => void
  /** 🏆 Başarımlar hızlı erişim. */
  onAchievements?: () => void
  /** 🔔 Bildirimler hızlı erişim. */
  onNotifs?: () => void
}

export class RefHeader {
  readonly el: HTMLElement

  private avatarGender: 'male' | 'female'
  private readonly avatarEmoji: string

  private avatarHtml(gender: 'male' | 'female', emoji: string): string {
    return artImg({
      group: 'oyuncu-portreleri', id: gender, kind: 'portrait', size: 40, round: true, eager: true, cls: 'ref-avatar__img',
      fallbackHtml: `<span style="font-size:28px">${escapeHtml(emoji)}</span>`,
    })
  }

  constructor(data: HeaderData) {
    this.avatarGender = data.avatarGender ?? 'male'
    this.avatarEmoji = data.avatarEmoji
    const avatarInner = this.avatarHtml(this.avatarGender, data.avatarEmoji)

    this.el = document.createElement('div')
    this.el.className = 'ref-header'
    this.el.innerHTML = `
      <div class="ref-header__row">
        <div class="ref-header__left${data.onProfile ? ' ref-header__left--clickable' : ''}">
          <div class="ref-avatar">
            ${avatarInner}
          </div>
          <div class="ref-header__info">
            <div class="ref-header__name">${escapeHtml(data.name)}</div>
            <div class="ref-header__title" title="${escapeHtml(data.title)}">${escapeHtml(data.title)}</div>
            <div class="ref-header__meta" hidden>
              <span class="ref-header__meta-item">👤 ${escapeHtml(data.age)}</span>
              <span class="ref-header__meta-item">📍 ${escapeHtml(data.city)}</span>
            </div>
          </div>
          ${data.onProfile ? '<span class="ref-header__profile-chevron">›</span>' : ''}
        </div>
        <div class="ref-hdr-cash" role="status" aria-label="${i18n.t('ref_dash_cash_label')}" title="${i18n.t('ref_hdr_income_day')}">
          <span class="ref-hdr-cash__val">${fmtMoney(0)}</span>
          <span class="ref-hdr-cash__inc"></span>
        </div>
        <div class="ref-header__actions">
          <button class="ref-hdr-btn" data-hdr="ach" type="button" title="${i18n.t('ref_achievements_title')}" aria-label="${i18n.t('ref_achievements_title')}">🏆<span class="ref-hdr-btn__count" hidden></span></button>
          <button class="ref-hdr-btn" data-hdr="notifs" type="button" title="${i18n.t('ref_header_notifs')}" aria-label="${i18n.t('ref_header_notifs')}">
            🔔<span class="ref-hdr-btn__news" hidden></span>
          </button>
          ${data.onClose ? `<button class="ref-hdr-close" title="${i18n.t('ref_reward_close')}" aria-label="${i18n.t('ref_reward_close')}">✕</button>` : ''}
        </div>
      </div>
    `

    if (data.onClose) {
      this.el.querySelector('.ref-hdr-close')!.addEventListener('click', () => data.onClose!())
    }
    if (data.onProfile) {
      const left = this.el.querySelector<HTMLElement>('.ref-header__left')!
      left.addEventListener('click', () => data.onProfile!())
    }
    if (data.onAchievements) {
      this.el.querySelector('[data-hdr="ach"]')!.addEventListener('click', () => data.onAchievements!())
    }
    if (data.onNotifs) {
      this.el.querySelector('[data-hdr="notifs"]')!.addEventListener('click', () => data.onNotifs!())
    }
  }

  /** Header player bilgisini (isim, unvan, yaş, şehir) canlı günceller. */
  updatePlayer(name: string, title: string, age: number, city: string, avatarGender?: 'male' | 'female'): void {
    // Devirde yönetici değişir (cinsiyet de): portre baştaki değerde kalmasın.
    if (avatarGender && avatarGender !== this.avatarGender) {
      this.avatarGender = avatarGender
      const av = this.el.querySelector<HTMLElement>('.ref-avatar')
      if (av) av.innerHTML = this.avatarHtml(avatarGender, this.avatarEmoji)
    }
    const nameEl = this.el.querySelector<HTMLElement>('.ref-header__name')
    const titleEl = this.el.querySelector<HTMLElement>('.ref-header__title')
    const metaItems = this.el.querySelectorAll<HTMLElement>('.ref-header__meta-item')
    if (nameEl) nameEl.textContent = name
    if (titleEl) { titleEl.textContent = title; titleEl.title = title }
    if (metaItems[0]) metaItems[0].textContent = `👤 ${age}`
    if (metaItems[1]) metaItems[1].textContent = `📍 ${city}`
  }

  /**
   * 🔔 üstündeki okunmamış HABER sayısı (oyuncunun kendi eylemleri hariç; bkz. RefApp). 0'da gizli.
   * Erişilebilir ad: "Bildirimler, okunmamış 3".
   */
  setNewsCount(n: number): void {
    const btn = this.el.querySelector<HTMLElement>('[data-hdr="notifs"]')
    const badge = btn?.querySelector<HTMLElement>('.ref-hdr-btn__news')
    if (!btn || !badge) return
    const count = Math.max(0, Math.floor(Number(n) || 0))
    badge.hidden = count <= 0
    badge.textContent = count > 9 ? '9+' : String(count)
    const base = i18n.t('ref_header_notifs')
    btn.setAttribute('aria-label', count > 0 ? fmt('v4_att_news_aria', { n: count }) : base)
  }

  /** Kutlanmayı bekleyen ödül sayısı: 🏆 üstünde sayı rozeti (0'da gizli). */
  setClaimables(count: number): void {
    const el = this.el.querySelector<HTMLElement>('.ref-hdr-btn__count')
    if (!el) return
    const n = Math.max(0, Math.floor(Number(count) || 0))
    el.hidden = n <= 0
    el.textContent = n > 99 ? '99+' : String(n)
    const btn = el.parentElement
    if (btn) {
      const base = i18n.t('ref_achievements_title')
      btn.setAttribute('aria-label', n > 0 ? `${base} (${n})` : base)
    }
  }

  /**
   * Kalıcı nakit göstergesi. `money` ve `perDay` gerçek state değerleridir;
   * kısa bir sayaç animasyonu (artışta yeşil, azalışta kırmızı parlama) uygular,
   * reduced-motion'da anında yazar. Sabit genişlik + tabular rakam: yerleşim oynamaz.
   */
  setCash(money: number, perDay: number): void {
    const valEl = this.cashValEl ?? (this.cashValEl = this.el.querySelector<HTMLElement>('.ref-hdr-cash__val')!)
    const incEl = this.cashIncEl ?? (this.cashIncEl = this.el.querySelector<HTMLElement>('.ref-hdr-cash__inc')!)
    const cashEl = valEl.parentElement!
    const target = Number.isFinite(money) ? money : 0
    cashEl.dataset.value = String(target)

    const inc = Math.round(perDay)
    if (inc !== this.lastInc) {
      this.lastInc = inc
      incEl.innerHTML = formatSignedMoneyPerDay(inc)
      incEl.classList.toggle('is-neg', inc < 0)
    }

    if (this.cashTarget === target) return
    const prev = this.cashShown
    this.cashTarget = target
    // COMFORT-10: hem işletim sistemi hem oyun içi "Azaltılmış Hareket" sayacı atlar.
    const reduce = document.documentElement.classList.contains('reduced-motion')
      || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    const delta = target - prev
    const significant = Math.abs(delta) >= Math.max(1, Math.abs(prev) * 0.02)
    if (this.cashRaf) { cancelAnimationFrame(this.cashRaf); this.cashRaf = 0 }
    if (this.cashFlashTimer) { window.clearTimeout(this.cashFlashTimer); this.cashFlashTimer = 0 }
    if (!this.cashInit || reduce || !significant) {
      this.cashInit = true
      this.cashShown = target
      valEl.textContent = fmtMoney(target)
      return
    }
    valEl.classList.remove('is-up', 'is-down')
    void valEl.offsetWidth
    valEl.classList.add(delta > 0 ? 'is-up' : 'is-down')
    const from = prev
    const t0 = performance.now()
    const dur = 380
    const step = (now: number): void => {
      const k = Math.min(1, (now - t0) / dur)
      const eased = 1 - Math.pow(1 - k, 3)
      this.cashShown = k >= 1 ? target : from + (target - from) * eased
      valEl.textContent = fmtMoney(this.cashShown)
      this.cashRaf = k < 1 ? requestAnimationFrame(step) : 0
    }
    this.cashRaf = requestAnimationFrame(step)
    this.cashFlashTimer = window.setTimeout(() => {
      valEl.classList.remove('is-up', 'is-down')
      this.cashFlashTimer = 0
    }, 700)
  }

  /**
   * Günlük yerleşim sessiz geri bildirimi (eski "+₺X günlük gelir" toast'ının yerine):
   * gelir satırı kısa süre vurgulanır, hiçbir şeyi örtmez. Hareket yok, yalnız renk geçişi.
   */
  pulseIncome(): void {
    const incEl = this.cashIncEl ?? (this.cashIncEl = this.el.querySelector<HTMLElement>('.ref-hdr-cash__inc')!)
    incEl.classList.remove('is-day')
    void incEl.offsetWidth
    incEl.classList.add('is-day')
    if (this.incPulseTimer) window.clearTimeout(this.incPulseTimer)
    this.incPulseTimer = window.setTimeout(() => { incEl.classList.remove('is-day'); this.incPulseTimer = 0 }, 900)
  }

  /**
   * Sayfa başlığı: ana sekmelerde gizli (alt nav'daki aktif sekme nerede olunduğunu söyler);
   * Profil/Başarımlar/Bildirimler/Ayarlar gibi yardımcı ekranlarda ince başlık satırı olarak görünür.
   */
  setTitle(title: string, deco = '⭐'): void {
    const existing = this.el.querySelector('.ref-page-title')
    if (existing) existing.remove()
    const row = document.createElement('div')
    row.className = 'ref-page-title'
    const decoEl = document.createElement('span')
    decoEl.className = 'ref-page-title__deco'
    decoEl.textContent = deco
    const textEl = document.createElement('span')
    textEl.className = 'ref-page-title__text'
    textEl.textContent = title
    row.append(decoEl, textEl)
    this.el.appendChild(row)
  }

  /** Header yok edilirken sayaç animasyonunu durdur. */
  destroy(): void {
    if (this.cashRaf) cancelAnimationFrame(this.cashRaf)
    if (this.cashFlashTimer) window.clearTimeout(this.cashFlashTimer)
    if (this.incPulseTimer) window.clearTimeout(this.incPulseTimer)
    this.cashRaf = 0
    this.cashFlashTimer = 0
  }

  private cashValEl?: HTMLElement
  private cashIncEl?: HTMLElement
  private cashShown = 0
  private cashTarget = Number.NaN
  private cashInit = false
  private cashRaf = 0
  private cashFlashTimer = 0
  private incPulseTimer = 0
  private lastInc = Number.NaN
}
