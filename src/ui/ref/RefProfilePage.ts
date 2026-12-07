import { fmtMoney, backRow } from './refShared'
import type { RefPage } from './RefApp'
import type { RefViewModel } from './refAppDataAdapter'
import { playerVMFromState } from './refAppDataAdapter'
import type { GameState } from '../../game/GameState'
import { artImg, artCover, hasArt, countryCityKey } from './refArt'
import { countryDisplayName } from '../../game/Countries'
import { RefKpiStrip, type KpiItem } from './RefKpiStrip'
import { CAREER_JOBS, careerJobName } from '../../game/Career'
import { netWorthOf, dailyNetIncomeOf, reachableAchievements, reachableDoneCount, incomeName } from './extras/opportunities'
import { reputationLabel } from '../../game/Reputation'
import { i18n, fmt } from '../../i18n'
import { MENTORS, ENEMIES, mentorName, mentorTitle, enemyName, enemyTitle } from '../../game/MentorEnemy'

function esc(v: string): string {
  return v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

/** Başarım ilerleme yüzdesi (0-100) — yalnız ulaşılabilir başarılar sayılır. */
function achPct(done: number): number {
  const total = reachableAchievements().length
  return total > 0 ? Math.round((done / total) * 100) : 0
}

/** İtibar halkası yüzdesi (0-100). */
function ringPct(rep: number): number {
  return Math.max(0, Math.min(100, Math.round(rep)))
}

export class RefProfilePage implements RefPage {
  readonly el: HTMLElement
  get title() { return i18n.t('ref_profile_title') }
  readonly titleDeco = '👤'

  onOpenAchievements?: () => void
  onBack?: () => void
  onSettings?: () => void

  private kpiStrip: RefKpiStrip
  private nameEl!: HTMLElement
  private titleEl!: HTMLElement
  private ageEl!: HTMLElement
  private cityEl!: HTMLElement
  private healthTextEl!: HTMLElement
  private healthBarEl!: HTMLElement
  private stressTextEl!: HTMLElement
  private stressBarEl!: HTMLElement
  private karmaEmojiEl!: HTMLElement
  private karmaTextEl!: HTMLElement
  private vm?: RefViewModel
  private careerSectionEl?: HTMLElement
  private achHintEl?: HTMLElement
  private achBarEl?: HTMLElement
  private ringEl!: HTMLElement
  private lastCareerSig = ''
  private mentorSectionEl?: HTMLElement
  private lastMentorSig = ''
  private cityBandKey = ''
  private cityBandEl: HTMLElement | null = null

  /** Aktif şehrin boyalı kapağı: ülkenin 3 yerel şehri `ulke-sehirleri`, açılan dünya şehirleri `sehirler`. */
  private cityArt(state: GameState): { group: string; id: string } {
    const slot = ['istanbul', 'ankara', 'izmir'].indexOf(state.cities.activeCity)
    return slot >= 0
      ? { group: 'ulke-sehirleri', id: countryCityKey(state.country, slot) }
      : { group: 'sehirler', id: state.cities.activeCity }
  }

  private mountCityBand(state: GameState): string {
    const a = this.cityArt(state)
    const key = `${a.group}/${a.id}`
    if (!hasArt(a.group, a.id)) { this.cityBandEl?.remove(); this.cityBandEl = null; return key }
    const html = artCover({
      group: a.group, id: a.id, cls: 'ref-profile-cityband', eager: true,
      scrim: `<span class="ref-profile-cityband__txt">📍 ${esc(playerVMFromState(state).city)} · ${esc(countryDisplayName(state.country))}</span>`,
    })
    const tpl = document.createElement('template')
    tpl.innerHTML = html.trim()
    const band = tpl.content.firstElementChild as HTMLElement
    if (this.cityBandEl) this.cityBandEl.replaceWith(band)
    else this.el.insertBefore(band, this.el.children[1] ?? null)
    this.cityBandEl = band
    return key
  }

  constructor(vm?: RefViewModel, state?: GameState) {
    this.vm = vm

    this.el = document.createElement('div')
    this.el.className = 'ref-page ref-profile-page'

    // ── Geri ──
    this.el.appendChild(backRow(() => this.onBack?.()))

    // ── Şehir kapağı (ince şerit; resim yoksa hiç çizilmez) ──
    if (state) this.cityBandKey = this.mountCityBand(state)

    // ── Hero card ──
    this.el.appendChild(this.buildHero(vm))

    // ── KPI strip ──
    this.kpiStrip = new RefKpiStrip(this.buildKpis(vm, state))
    this.el.appendChild(this.kpiStrip.el)

    // ── Kişisel bilgiler ──
    this.el.appendChild(this.buildPersonalInfo(state))

    // ── Kariyer bölümü ──
    if (state) {
      const careerSection = document.createElement('div')
      careerSection.className = 'ref-profile-info-section ref-profile-career-section'
      careerSection.innerHTML = this.careerInfoHtml(state)
      this.careerSectionEl = careerSection
      this.lastCareerSig = this.careerSig(state)
      this.el.appendChild(careerSection)

      // ── Akıl hocası / düşman (motorda aktifse oyuncunun başka yerde göremediği bilgi) ──
      const mentorSection = document.createElement('div')
      mentorSection.className = 'ref-profile-info-section ref-profile-mentor-section'
      mentorSection.addEventListener('click', (e) => {
        if (!(e.target as HTMLElement).closest('[data-go-rivals]')) return
        mentorSection.dispatchEvent(new CustomEvent('ref-nav', { bubbles: true, detail: { tab: 'empire', sub: 'rivals' } }))
      })
      this.mentorSectionEl = mentorSection
      this.lastMentorSig = this.mentorSig(state)
      mentorSection.innerHTML = this.mentorHtml(state)
      mentorSection.hidden = mentorSection.innerHTML.trim() === ''
      this.el.appendChild(mentorSection)
    }

    // ── Achievements button ──
    const achBtn = document.createElement('button')
    achBtn.className = 'ref-profile-ach-btn'
    achBtn.type = 'button'
    const doneInit = state ? reachableDoneCount(state) : 0
    achBtn.innerHTML = `<span class="ref-profile-ach-btn__body"><span class="ref-profile-ach-btn__txt">${i18n.t('ref_profile_achievements')}</span><span class="ref-profile-ach-bar"><span class="ref-profile-ach-bar__fill" data-ref="achbar" style="width:${achPct(doneInit)}%"></span></span></span><span class="ref-profile-ach-badge" data-ref="achcount">${doneInit}/${reachableAchievements().length}</span><span class="ref-profile-ach-btn__chev" aria-hidden="true">›</span>`
    achBtn.addEventListener('click', () => this.onOpenAchievements?.())
    this.el.appendChild(achBtn)
    if (state) {
      this.achHintEl = achBtn.querySelector('[data-ref="achcount"]') as HTMLElement
      this.achBarEl = achBtn.querySelector('[data-ref="achbar"]') as HTMLElement
    }

    // ── Settings button ──
    const settingsBtn = document.createElement('button')
    settingsBtn.className = 'ref-profile-settings-btn'
    settingsBtn.type = 'button'
    settingsBtn.textContent = i18n.t('ref_settings_btn')
    settingsBtn.addEventListener('click', () => this.onSettings?.())
    this.el.appendChild(settingsBtn)
  }

  private buildHero(vm?: RefViewModel): HTMLElement {
    const hero = document.createElement('div')
    hero.className = 'ref-profile-hero'

    hero.innerHTML = `
      <div class="ref-profile-avatar-wrap">
        <div class="ref-profile-avatar-ring" data-ref="ring" style="--ring-pct:${ringPct(vm?.dashboard.reputation ?? 0)}"></div>
        ${artImg({ group: 'oyuncu-portreleri', id: vm?.player.avatarGender ?? 'male', kind: 'portrait', size: 76, round: true, eager: true, cls: 'ref-profile-avatar', fallback: '👤' })}
      </div>
      <div class="ref-profile-hero-info">
        <div class="ref-profile-name" data-ref="name">${esc(vm?.player.name ?? 'Mert Karahan')}</div>
        <div class="ref-profile-hero-rank-label">${i18n.t('ref_profile_general_title_label')}</div>
        <div class="ref-profile-title" data-ref="title">${vm?.player.title ?? i18n.t('ref_profile_default_title')}</div>
        <div class="ref-profile-meta">
          <span class="ref-profile-meta-chip" data-ref="age">🎂 ${vm?.player.age ?? 34} ${i18n.t('ref_age_suffix')}</span>
          <span class="ref-profile-meta-chip" data-ref="city">📍 ${esc(vm?.player.city ?? 'İstanbul')}</span>
        </div>
      </div>
    `

    this.ringEl = hero.querySelector('[data-ref="ring"]')!
    this.nameEl = hero.querySelector('[data-ref="name"]')!
    this.titleEl = hero.querySelector('[data-ref="title"]')!
    this.ageEl = hero.querySelector('[data-ref="age"]')!
    this.cityEl = hero.querySelector('[data-ref="city"]')!
    return hero
  }

  private buildKpis(vm?: RefViewModel, state?: GameState): KpiItem[] {
    const cash      = state ? Math.round(state.money) : vm?.dashboard.cash ?? 0
    // Tek ad, tek değer: "Günlük net gelir" = motorun her gün yatırdığı tutar; "Net servet" = motorun net değeri.
    const income    = state ? dailyNetIncomeOf(state) : vm?.dashboard.dailyIncome ?? 0
    const netWorth  = state ? netWorthOf(state) : vm?.dashboard.netWorth ?? 0
    const rep       = state ? Math.round(state.reputation) : vm?.dashboard.reputation ?? 0
    const firmCount = state ? Object.values(state.producers).filter(c => c > 0).length : vm?.dashboard.firmCount ?? 0
    const units     = state ? Object.values(state.producers).reduce((a, n) => a + (n ?? 0), 0) : firmCount
    const cityCount = state ? state.cities.unlocked.length : vm?.dashboard.cityCount ?? 1
    const repLbl    = state ? reputationLabel(state.reputation) : (vm?.dashboard.reputationLabel ?? '')
    const incomeItem: KpiItem = income > 0
      ? { icon: '💰', label: i18n.t('ref_profile_cash'), value: fmtMoney(cash), sub: `${incomeName()}: ${fmtMoney(income)}`, subDir: 'up' }
      : income < 0
        ? { icon: '💰', label: i18n.t('ref_profile_cash'), value: fmtMoney(cash), sub: `${incomeName()}: ${fmtMoney(income)}`, subDir: 'down' }
        : { icon: '💰', label: i18n.t('ref_profile_cash'), value: fmtMoney(cash), sub: `${incomeName()}: ₺0`, subDir: 'muted' }
    return [
      incomeItem,
      { icon: '💎', label: i18n.t('ref_dash_wealth_lbl'), value: fmtMoney(netWorth), sub: i18n.t('ref_dash_net_worth_sub'), subDir: 'muted' },
      { icon: '⭐', label: i18n.t('ref_profile_reputation'), value: String(rep), sub: repLbl ? `${i18n.t('ref_profile_status')}: ${repLbl}` : '', subDir: 'muted' },
      // V4 LS-21: "birim" = işletme sayısı (firmalar sayfasıyla aynı); "tür" = farklı firma türü sayısı.
      { icon: '🏢', label: i18n.t('ref_profile_empire'), value: `${units} ${i18n.t('ref_profile_units')}`, sub: `${firmCount} ${i18n.t('ref_profile_types')} · ${cityCount} ${i18n.t('ref_profile_cities')}`, subDir: 'muted' },
    ]
  }

  private buildPersonalInfo(state?: GameState): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'ref-profile-info-section'

    const hp  = state ? Math.round(state.health.health) : 100
    const st  = state ? Math.round(state.lifestyle.stress) : 0
    const karma = state ? state.karma : 0

    wrap.innerHTML = `
      <div class="ref-profile-info-title">${i18n.t('ref_profile_status')}</div>
      <div class="ref-profile-stat-row">
        <span class="ref-profile-stat-lbl">${i18n.t('ref_profile_health')}</span>
        <span class="ref-profile-stat-val" data-ref="healthText">${hp}%</span>
      </div>
      <div class="ref-perf-track sm">
        <div class="ref-perf-fill ${hp >= 70 ? 'high' : hp >= 40 ? 'medium' : 'low'}" data-ref="healthBar" style="width:${hp}%"></div>
      </div>
      <div class="ref-profile-stat-row">
        <span class="ref-profile-stat-lbl">${i18n.t('ref_profile_stress')}</span>
        <span class="ref-profile-stat-val" data-ref="stressText">${st}%</span>
      </div>
      <div class="ref-perf-track sm">
        <div class="ref-perf-fill ${st >= 70 ? 'low' : st >= 45 ? 'medium' : 'high'}" data-ref="stressBar" style="width:${st}%"></div>
      </div>
      <div class="ref-profile-stat-row ref-profile-karma">
        <span class="ref-profile-stat-lbl" data-ref="karmaEmoji">${karma >= 0 ? '😇' : '😈'} ${i18n.t('ref_profile_karma')}</span>
        <span class="ref-profile-stat-val ref-karma-val" data-ref="karmaText">${karma >= 0 ? '+' : ''}${karma}</span>
      </div>
    `

    this.healthTextEl = wrap.querySelector('[data-ref="healthText"]')!
    this.healthBarEl  = wrap.querySelector('[data-ref="healthBar"]')!
    this.stressTextEl = wrap.querySelector('[data-ref="stressText"]')!
    this.stressBarEl  = wrap.querySelector('[data-ref="stressBar"]')!
    this.karmaEmojiEl = wrap.querySelector('[data-ref="karmaEmoji"]')!
    this.karmaTextEl  = wrap.querySelector('[data-ref="karmaText"]')!
    return wrap
  }

  private mentorSig(s: GameState): string {
    const m = s.mentorEnemy
    return [m.mentorId ?? '-', m.enemyId ?? '-', m.enemyResolved ? 1 : 0, m.completedQuests.length, Math.round(m.mentorIncomeBonusPct * 100)].join('|')
  }

  private mentorHtml(s: GameState): string {
    const m = s.mentorEnemy
    let html = ''
    if (m.mentorId) {
      const def = MENTORS.find((x) => x.id === m.mentorId)
      if (def) {
        html += `
        <div class="ref-profile-info-title">${i18n.t('ref_prof_mentor_title')}</div>
        <div class="ref-profile-stat-row">
          <span class="ref-profile-stat-lbl">${def.emoji} ${esc(mentorName(def))}</span>
          <span class="ref-profile-stat-val">${esc(mentorTitle(def))}</span>
        </div>
        <div class="ref-profile-career-hint">${fmt('ref_prof_mentor_quests_fmt', { done: String(m.completedQuests.length), total: String(def.quests.length), inc: String(Math.round(m.mentorIncomeBonusPct * 100)) })}</div>`
      }
    }
    if (m.enemyId) {
      const def = ENEMIES.find((x) => x.id === m.enemyId)
      if (def) {
        const pct = Math.round(s.enemyResolveOptions().incomePenaltyPct)   // motorun gerçek cezası
        html += `
        <div class="ref-profile-info-title">${i18n.t('ref_prof_enemy_title')}</div>
        <div class="ref-profile-stat-row">
          <span class="ref-profile-stat-lbl">${def.emoji} ${esc(enemyName(def))}</span>
          <span class="ref-profile-stat-val">${esc(enemyTitle(def))}</span>
        </div>
        <div class="ref-profile-career-hint">${m.enemyResolved ? i18n.t('ref_prof_enemy_resolved') : fmt('ref_prof_enemy_penalty_fmt', { pct: String(pct) })}</div>
        ${m.enemyResolved ? '' : `<button type="button" class="ref-profile-go-btn" data-go-rivals="1">${i18n.t('ref_prof_enemy_go')}</button>`}`
      }
    }
    return html
  }

  private careerSig(s: GameState): string {
    const firmCount = Object.values(s.producers).filter(c => c > 0).length
    return [
      s.career.jobId ?? 'none',
      s.career.isEntrepreneur ? 1 : 0,
      s.career.level,
      s.career.xp,
      s.career.xpToNext,
      firmCount,
    ].join('|')
  }

  private careerInfoHtml(state: GameState): string {
    const { jobId, isEntrepreneur, level, xp, xpToNext } = state.career
    const firmCount = Object.values(state.producers).filter(c => c > 0).length
    if (isEntrepreneur) {
      const hint = firmCount > 0
        ? i18n.t('ref_profile_entrepreneur_hint_has_firms')
        : i18n.t('ref_profile_entrepreneur_hint_no_firms')
      return `
        <div class="ref-profile-info-title">${i18n.t('ref_profile_career')}</div>
        <div class="ref-profile-stat-row">
          <span class="ref-profile-stat-lbl">${i18n.t('ref_profile_status')}</span>
          <span class="ref-profile-stat-val">${i18n.t('ref_profile_entrepreneur')}</span>
        </div>
        <div class="ref-profile-career-hint">${hint}</div>`
    }
    if (jobId) {
      const job = CAREER_JOBS.find(j => j.id === jobId)
      const name = job ? `${job.emoji} ${careerJobName(job)}` : jobId
      const rawPct = xpToNext > 0 ? Math.round((xp / xpToNext) * 100) : 0
      const pct = Math.max(0, Math.min(100, rawPct))
      return `
        <div class="ref-profile-info-title">${i18n.t('ref_profile_career')}</div>
        <div class="ref-profile-stat-row">
          <span class="ref-profile-stat-lbl">${i18n.t('ref_profile_status')}</span>
          <span class="ref-profile-stat-val">${name}</span>
        </div>
        <div class="ref-profile-stat-row">
          <span class="ref-profile-stat-lbl">${i18n.t('ref_profile_level_label')}</span>
          <span class="ref-profile-stat-val">Lv.${level}</span>
        </div>
        <div class="ref-perf-track sm">
          <div class="ref-perf-fill high" style="width:${pct}%"></div>
        </div>
        <div class="ref-profile-career-hint">XP: ${xp} / ${xpToNext}</div>`
    }
    return `
      <div class="ref-profile-info-title">${i18n.t('ref_profile_career')}</div>
      <div class="ref-profile-stat-row">
        <span class="ref-profile-stat-lbl">${i18n.t('ref_profile_status')}</span>
        <span class="ref-profile-stat-val">${i18n.t('ref_profile_jobless')}</span>
      </div>
      <div class="ref-profile-career-hint">${i18n.t('ref_career_no_job_selected')}</div>`
  }

  refresh(state: GameState): void {
    const vm = this.vm

    const a = this.cityArt(state)
    if (`${a.group}/${a.id}` !== this.cityBandKey) this.cityBandKey = this.mountCityBand(state)

    // KPI strip patch-only
    this.kpiStrip.update(this.buildKpis(vm, state))

    // Hero fields — always live from state
    const livePlayer = playerVMFromState(state)
    this.nameEl.textContent = livePlayer.name
    this.titleEl.textContent = livePlayer.title
    this.ageEl.textContent = `🎂 ${livePlayer.age} ${i18n.t('ref_age_suffix')}`
    this.cityEl.textContent = `📍 ${livePlayer.city}`

    // Status bars — patch in place
    const hp    = Math.round(state.health.health)
    const st    = Math.round(state.lifestyle.stress)
    const karma = state.karma

    this.healthTextEl.textContent = `${hp}%`
    this.healthBarEl.style.width  = `${hp}%`
    this.healthBarEl.className    = `ref-perf-fill ${hp >= 70 ? 'high' : hp >= 40 ? 'medium' : 'low'}`

    this.stressTextEl.textContent = `${st}%`
    this.stressBarEl.style.width  = `${st}%`
    this.stressBarEl.className    = `ref-perf-fill ${st >= 70 ? 'low' : st >= 45 ? 'medium' : 'high'}`

    this.karmaEmojiEl.textContent = `${karma >= 0 ? '😇' : '😈'} ${i18n.t('ref_profile_karma')}`
    this.karmaTextEl.textContent  = `${karma >= 0 ? '+' : ''}${karma}`

    // Kariyer bölümü
    if (this.careerSectionEl) {
      const sig = this.careerSig(state)
      if (sig !== this.lastCareerSig) {
        this.lastCareerSig = sig
        this.careerSectionEl.innerHTML = this.careerInfoHtml(state)
      }
    }

    if (this.mentorSectionEl) {
      const sig = this.mentorSig(state)
      if (sig !== this.lastMentorSig) {
        this.lastMentorSig = sig
        this.mentorSectionEl.innerHTML = this.mentorHtml(state)
        this.mentorSectionEl.hidden = this.mentorSectionEl.innerHTML.trim() === ''
      }
    }

    // Başarım sayacı badge
    if (this.achHintEl) {
      const done = reachableDoneCount(state)
      this.achHintEl.textContent = `${done}/${reachableAchievements().length}`
      if (this.achBarEl) this.achBarEl.style.width = `${achPct(done)}%`
    }
    this.ringEl.style.setProperty('--ring-pct', String(ringPct(state.reputation)))
  }
}
