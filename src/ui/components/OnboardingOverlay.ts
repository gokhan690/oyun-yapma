import { i18n, fmt, LANG_META, type LangCode } from '../../i18n'
import { COUNTRIES, countryDisplayName, countryCityDisplayName, type CountryId } from '../../game/Countries'
import {
  JOB_DEFS, EDUCATION_DEFS, LIFESTYLE_DEFS,
  profileJobLabel,
  educationLabel, educationDesc,
  lifestyleLabel, lifestyleDesc,
  computeStartingMoney, STARTING_MONEY_RANGE,
  type JobId, type EducationLevel, type LifestyleType, type CharacterProfile,
} from '../../game/CharacterProfile'
import {
  CHARACTER_BACKGROUNDS, careerBgName, careerBgDesc, backgroundDef, careerJobDef, careerJobName,
  type CharacterBackgroundId, type CareerJobId,
} from '../../game/Career'
import { applyProfileToState } from '../../game/CharacterProfile'
import { applyCountry } from '../../game/Countries'
import type { GameState } from '../../game/GameState'
import { escapeHtml } from '../ref/refShared'
import { DIFFICULTY_OPTIONS, difficultyName, difficultyDesc } from '../../game/CharacterCreation'
import { REPUTATION_START } from '../../game/Reputation'
import { artImg, artCover, hasArt, countryCityKey } from '../ref/refArt'

/**
 * Baslangic meslegi -> gercek kariyer isi (SHELL-05). Kariyer sekmesi `career.jobId` okur; onboarding'de
 * secilen meslek artik gercekten oyuncunun isi olur. Yalniz sartsiz "baslangic isleri" kullanilir;
 * motor (applyProfileToState) isi zaten atadiysa bu esleme devreye girmez.
 */
const ONBOARDING_JOB_TO_CAREER: Record<JobId, CareerJobId> = {
  calisan: 'kurye', akademisyen: 'kurye', sporcu: 'kurye',
  serbest: 'garson', sanatci: 'garson',
  girisimci: 'satis_temsilcisi',
}

/** Onboarding sonucunu state'e uygulayan TEK nokta (main.ts de, kartlardaki vaatler de bunu esas alir). */
export function applyOnboardingToState(state: GameState, country: CountryId, profile: CharacterProfile): void {
  state.country = country
  applyCountry(country)
  state.setCharacterProfile(profile)
  applyProfileToState(profile, state)
  if (state.career.jobId == null && !state.career.isEntrepreneur) {
    state.setCareerJob(ONBOARDING_JOB_TO_CAREER[profile.jobId] ?? 'kurye')
  }
  // Başlangıç işi kurulumda seçildi: ilk günün planı iş seçilmeden önce üretilmişti ve "İş seç" görevi hazır sayılıyordu.
  // Planı gerçek duruma göre yeniden üret (iş var → "meslek eylemi" görevi), böylece yapılmamış bir iş için ₺100 çıkmaz.
  state.dailyPlan = null
  state.ensureDailyPlan()
}

/**
 * Kartlardaki vaatlerin TEK kaynağı: motorun kendi `applyProfileToState` fonksiyonunu düz bir yer tutucu nesne
 * üzerinde çalıştırıp uygulanacak sayıları okur (GameState kurulmaz: yapıcısı genel bir sağlayıcıyı değiştirir).
 * Motor bu fonksiyona yeni bir alan/etki eklerse chip otomatik doğru olur; fonksiyon beklenmedik bir alana
 * dokunup hata verirse null döner ve ilgili chip GÖSTERİLMEZ (yanlış vaat yok).
 */
interface ProfileEffects { research: number; expenseMult: number; money: number }
const effectsCache = new Map<string, ProfileEffects | null>()
function engineProfileEffects(p: CharacterProfile): ProfileEffects | null {
  const key = [p.jobId, p.educationLevel, p.lifestyleType, p.backgroundId, p.difficulty].join('|')
  if (effectsCache.has(key)) return effectsCache.get(key)!
  let out: ProfileEffects | null = null
  try {
    const fake = {
      career: { stress: 0, backgroundId: null }, health: { health: 0 }, lifestyle: { stress: 0 },
      money: 0, totalEarned: 0, reputation: 0, profileResearchBonus: 0, profileExpenseMult: 1,
    } as Record<string, unknown>
    applyProfileToState(p, fake as unknown as GameState)
    const r = Number(fake.profileResearchBonus)
    const e = Number(fake.profileExpenseMult)
    if (Number.isFinite(r) && Number.isFinite(e)) out = { research: r, expenseMult: e, money: Number(fake.money) }
  } catch { out = null }
  effectsCache.set(key, out)
  return out
}

const DRAFT_KEY = 'baron_onb_draft'
const CLICK_GUARD_MS = 350

/**
 * First-run setup: 8-step flow with back navigation and progress.
 * Lang(1)→Country(2)→NameGender(3)→Background(4)→Education(5)→Job(6)→Lifestyle(7)→Difficulty(8,Başla)
 */
export class OnboardingOverlay {
  private root: HTMLElement | null = null
  private applying = false
  private selectedLang: LangCode
  private selectedCountry: CountryId = 'tr'
  private selectedName = 'Baron'
  private selectedGender: 'male' | 'female' = 'male'
  private selectedBackground: CharacterBackgroundId = 'sifirdan_gelen'
  private selectedDifficulty: 'easy' | 'normal' | 'hard' = 'normal'
  private selectedJob: JobId = 'calisan'
  private selectedEducation: EducationLevel = 'lise'
  private selectedLifestyle: LifestyleType = 'orta'
  private summaryHost?: HTMLElement
  private nameTouched = false
  private currentStep = 1
  private resumeStep = 1
  private renderedAt = 0
  private readonly onComplete: (country: CountryId, profile: CharacterProfile) => void

  constructor(onComplete: (country: CountryId, profile: CharacterProfile) => void) {
    this.onComplete = onComplete
    this.selectedLang = i18n.getLang()
    this.restoreDraft()
  }

  /** Sayfa yenilenirse secimler kaybolmasin (SHELL-15d). */
  private saveDraft(): void {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({
        c: this.selectedCountry, n: this.selectedName, nt: this.nameTouched, g: this.selectedGender,
        b: this.selectedBackground, d: this.selectedDifficulty, j: this.selectedJob,
        e: this.selectedEducation, l: this.selectedLifestyle, s: this.currentStep,
      }))
    } catch { /* gizli mod */ }
  }
  private restoreDraft(): void {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null')
      if (!d || typeof d !== 'object') return
      if (COUNTRIES.some((c) => c.id === d.c)) this.selectedCountry = d.c
      if (typeof d.n === 'string') this.selectedName = d.n.slice(0, 20) || 'Baron'
      this.nameTouched = !!d.nt
      if (d.g === 'male' || d.g === 'female') this.selectedGender = d.g
      if (CHARACTER_BACKGROUNDS.some((b) => b.id === d.b)) this.selectedBackground = d.b
      if (d.d === 'easy' || d.d === 'normal' || d.d === 'hard') this.selectedDifficulty = d.d
      if (d.j in JOB_DEFS) this.selectedJob = d.j
      if (d.e in EDUCATION_DEFS) this.selectedEducation = d.e
      if (d.l in LIFESTYLE_DEFS) this.selectedLifestyle = d.l
      if (Number.isInteger(d.s) && d.s >= 1 && d.s <= 8) this.resumeStep = d.s
    } catch { /* bozuk taslak yok sayilir */ }
  }

  /** Ekran cizildikten kisa sure sonra gelen tiklamayi yut: cift dokunus bir sonraki adimi atlamasin (SHELL-15a). */
  private guarded(fn: () => void): () => void {
    return () => { if (performance.now() - this.renderedAt < CLICK_GUARD_MS) return; fn() }
  }

  show(): void {
    this.root = document.createElement('div')
    this.root.className = 'onboarding-overlay'
    document.body.appendChild(this.root)
    // Yenileme ortasında kalan kurulum: seçimler VE adım geri gelir (eskiden 1. adımdan başlıyordu).
    const resume: Record<number, () => void> = {
      2: () => this.renderCountryStep(), 3: () => this.renderNameGenderStep(), 4: () => this.renderBackgroundStep(),
      5: () => this.renderEducationStep(), 6: () => this.renderJobStep(), 7: () => this.renderLifestyleStep(),
      8: () => this.renderDifficultyStep(),
    }
    ;(resume[this.resumeStep] ?? (() => this.renderLangStep()))()
  }

  private clear(): void {
    this.renderedAt = performance.now()
    this.saveDraft()
    if (this.root) this.root.replaceChildren()
  }

  private mkProgress(step: number): HTMLElement {
    const el = document.createElement('span')
    el.className = 'ob-progress'
    el.textContent = `${step} / 8`
    return el
  }

  private mkBack(onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'onboarding-back-btn'
    btn.textContent = i18n.t('ref_back')
    btn.addEventListener('click', onClick)
    return btn
  }

  private mkTopRow(step: number, onBack?: () => void): HTMLElement {
    this.currentStep = step
    this.saveDraft()
    const row = document.createElement('div')
    row.className = 'ob-top-row'
    if (onBack) {
      row.appendChild(this.mkBack(onBack))
    } else {
      const spacer = document.createElement('span')
      spacer.className = 'ob-top-spacer'
      row.appendChild(spacer)
    }
    row.appendChild(this.mkProgress(step))
    const wrap = document.createElement('div')
    wrap.className = 'ob-top-wrap'
    const bar = document.createElement('div')
    bar.className = 'ob-progress-bar'
    bar.setAttribute('role', 'progressbar')
    bar.setAttribute('aria-valuemin', '1')
    bar.setAttribute('aria-valuemax', '8')
    bar.setAttribute('aria-valuenow', String(step))
    const fill = document.createElement('span')
    fill.className = 'ob-progress-fill'
    fill.style.width = `${(step / 8) * 100}%`
    bar.appendChild(fill)
    wrap.append(row, bar)
    return wrap
  }

  private renderLangStep(): void {
    if (!this.root) return
    this.clear()
    const card = document.createElement('div')
    card.className = 'onboarding-card'

    card.appendChild(this.mkTopRow(1))

    const h = document.createElement('h1')
    h.className = 'onboarding-title'
    h.textContent = '🌐 Language · Dil'
    const sub = document.createElement('p')
    sub.className = 'onboarding-sub'
    sub.textContent = 'Choose your language / Dilini seç'

    const grid = document.createElement('div')
    grid.className = 'onboarding-lang-grid'
    for (const code of Object.keys(LANG_META) as LangCode[]) {
      const meta = LANG_META[code]
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `onboarding-lang-btn${this.selectedLang === code ? ' active' : ''}`
      btn.innerHTML = `<span class="ob-lang-native">${meta.nativeLabel}</span><span class="ob-lang-label">${meta.label}</span>`
      btn.addEventListener('click', () => {
        this.selectedLang = code
        void Promise.resolve(i18n.setLang(code)).then(() => this.renderLangStep())
      })
      grid.appendChild(btn)
    }

    const next = document.createElement('button')
    next.type = 'button'
    next.className = 'onboarding-next-btn'
    next.textContent = `${i18n.t('ob_next')} →`
    next.setAttribute('aria-label', i18n.t('ob_next'))
    next.addEventListener('click', this.guarded(() => this.renderCountryStep()))

    card.append(h, sub, grid, next)
    this.root.appendChild(card)
  }

  private renderCountryStep(): void {
    if (!this.root) return
    this.clear()
    const card = document.createElement('div')
    card.className = 'onboarding-card'

    card.appendChild(this.mkTopRow(2, () => this.renderLangStep()))

    const h = document.createElement('h1')
    h.className = 'onboarding-title'
    h.textContent = '🌍 ' + this.countryHeading()
    const sub = document.createElement('p')
    sub.className = 'onboarding-sub'
    sub.textContent = this.countrySub()

    const grid = document.createElement('div')
    grid.className = 'onboarding-country-grid'
    COUNTRIES.forEach((c, i) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      // Başkentin boyalı şehir kapağı (paket V3); resim yoksa/yüklenemezse eski bayrak+emoji kartı.
      const cover = hasArt('ulke-sehirleri', countryCityKey(c.id, 0))
      btn.className = `onboarding-country-btn${cover ? ' ob-has-cover' : ''}${this.selectedCountry === c.id ? ' active' : ''}`
      const flag = `<span class="ob-flag${cover ? ' ob-flag--chip' : ''}">${c.flag}</span>`
      const body =
        `<span class="ob-country-name">${countryDisplayName(c.id)}</span>` +
        `<span class="ob-country-capital">${c.cities[0].emoji} ${countryCityDisplayName(c.id, 0)}</span>`
      btn.innerHTML = cover
        ? `<span class="ob-cover-wrap">${artCover({ group: 'ulke-sehirleri', id: countryCityKey(c.id, 0), cls: 'ob-city-cover', fallback: c.cities[0].emoji, eager: i < 4 })}${flag}</span><span class="ob-card-body">${body}</span>`
        : flag + body
      btn.addEventListener('click', () => {
        this.selectedCountry = c.id
        this.saveDraft()
        grid.querySelectorAll('.onboarding-country-btn').forEach((b) => b.classList.remove('active'))
        btn.classList.add('active')
      })
      grid.appendChild(btn)
    })

    const next = document.createElement('button')
    next.type = 'button'
    next.className = 'onboarding-next-btn'
    next.textContent = `${i18n.t('ob_next')} →`
    next.setAttribute('aria-label', i18n.t('ob_next'))
    next.addEventListener('click', this.guarded(() => this.renderNameGenderStep()))

    card.append(h, sub, grid, next)
    this.root.appendChild(card)
  }

  private renderNameGenderStep(): void {
    if (!this.root) return
    this.clear()
    const card = document.createElement('div')
    card.className = 'onboarding-card'

    card.appendChild(this.mkTopRow(3, () => this.renderCountryStep()))

    const h = document.createElement('h1')
    h.className = 'onboarding-title'
    h.textContent = i18n.t('ob_intro_heading')
    const sub = document.createElement('p')
    sub.className = 'onboarding-sub'
    sub.textContent = i18n.t('ob_intro_sub')

    const nameSection = document.createElement('div')
    nameSection.className = 'ob-section'
    const nameLabel = document.createElement('label')
    nameLabel.className = 'ob-label'
    nameLabel.textContent = i18n.t('ob_name_label')
    const nameInput = document.createElement('input')
    nameInput.type = 'text'
    nameInput.className = 'ob-name-input'
    nameInput.value = this.nameTouched && this.selectedName !== 'Baron' ? this.selectedName : ''
    nameInput.placeholder = 'Baron'
    nameInput.maxLength = 20
    nameInput.addEventListener('input', () => {
      // Kontrol karakterleri ve < > kaldirilir (SHELL-16); bos kalirsa varsayilan "Baron".
      const clean = nameInput.value.replace(/[\u0000-\u001f<>]/g, '').trim()
      this.nameTouched = true
      this.selectedName = clean || 'Baron'
      this.saveDraft()
    })
    nameSection.append(nameLabel, nameInput)

    const genderSection = document.createElement('div')
    genderSection.className = 'ob-section'
    const genderLabel = document.createElement('label')
    genderLabel.className = 'ob-label'
    genderLabel.textContent = i18n.t('ob_gender_label')
    const genderRow = document.createElement('div')
    genderRow.className = 'ob-gender-row'
    const genders: { id: 'male' | 'female'; emoji: string; labelKey: 'ob_gender_male' | 'ob_gender_female' }[] = [
      { id: 'male', emoji: '👨', labelKey: 'ob_gender_male' },
      { id: 'female', emoji: '👩', labelKey: 'ob_gender_female' },
    ]
    for (const g of genders) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `ob-gender-btn${this.selectedGender === g.id ? ' active' : ''}`
      btn.innerHTML = `<span class="ob-gender-emoji">${artImg({ group: 'oyuncu-portreleri', id: g.id, kind: 'portrait', size: 56, round: true, eager: true, fallback: g.emoji, cls: 'ob-gender-portrait' })}</span>${i18n.t(g.labelKey)}`
      btn.addEventListener('click', () => {
        this.selectedGender = g.id
        this.saveDraft()
        genderRow.querySelectorAll('.ob-gender-btn').forEach((b) => b.classList.remove('active'))
        btn.classList.add('active')
      })
      genderRow.appendChild(btn)
    }
    genderSection.append(genderLabel, genderRow)

    const next = document.createElement('button')
    next.type = 'button'
    next.className = 'onboarding-next-btn'
    next.textContent = `${i18n.t('ob_next')} →`
    next.setAttribute('aria-label', i18n.t('ob_next'))
    next.addEventListener('click', this.guarded(() => this.renderBackgroundStep()))

    const quick = document.createElement('button')
    quick.type = 'button'
    quick.className = 'onboarding-quick-btn'
    quick.textContent = i18n.t('ob_quick_start')
    quick.addEventListener('click', this.guarded(() => this.renderDifficultyStep()))
    card.append(h, sub, nameSection, genderSection, next, quick)
    this.root.appendChild(card)
  }

  private renderBackgroundStep(): void {
    this.renderChoiceStep({
      step: 4,
      title: i18n.t('ob_background_heading'),
      sub: i18n.t('ob_background_sub'),
      entries: CHARACTER_BACKGROUNDS.map((b) => [
        b.id,
        { label: careerBgName(b), emoji: b.emoji, desc: careerBgDesc(b), chips: this.backgroundChips(b) },
      ]),
      artGroup: 'karakter-gecmisi',
      selected: this.selectedBackground,
      onSelect: (id) => { this.selectedBackground = id },
      onBack: () => this.renderNameGenderStep(),
      onNext: () => this.renderEducationStep(),
    })
  }

  private renderEducationStep(): void {
    this.renderChoiceStep({
      step: 5,
      title: i18n.t('ob_edu_heading'),
      sub: i18n.t('ob_edu_sub'),
      entries: (Object.entries(EDUCATION_DEFS) as [EducationLevel, typeof EDUCATION_DEFS[EducationLevel]][]).map(
        ([id, def]) => [id, { label: educationLabel(id), emoji: def.emoji, desc: educationDesc(id), chips: this.eduChips(id) }],
      ),
      artGroup: 'baslangic-egitimi',
      selected: this.selectedEducation,
      onSelect: (id) => { this.selectedEducation = id },
      onBack: () => this.renderBackgroundStep(),
      onNext: () => this.renderJobStep(),
      centerLast: true,
    })
  }

  private renderJobStep(): void {
    this.renderChoiceStep({
      step: 6,
      title: i18n.t('ob_job_heading'),
      sub: i18n.t('ob_job_sub'),
      entries: (Object.entries(JOB_DEFS) as [JobId, typeof JOB_DEFS[JobId]][]).map(([id, def]) => [
        id,
        {
          label: profileJobLabel(id),
          emoji: def.emoji,
          desc: i18n.t(`ob_job_desc_${id}` as never),
          chips: this.jobChips(id),
        },
      ]),
      artGroup: 'baslangic-isi',
      selected: this.selectedJob,
      onSelect: (id) => { this.selectedJob = id },
      onBack: () => this.renderEducationStep(),
      onNext: () => this.renderLifestyleStep(),
    })
  }

  private renderLifestyleStep(): void {
    this.renderChoiceStep({
      step: 7,
      title: i18n.t('ob_lifestyle_heading'),
      sub: i18n.t('ob_lifestyle_sub'),
      entries: (Object.entries(LIFESTYLE_DEFS) as [LifestyleType, typeof LIFESTYLE_DEFS[LifestyleType]][]).map(
        ([id, def]) => [id, { label: lifestyleLabel(id), emoji: def.emoji, desc: lifestyleDesc(id), chips: this.lifestyleChips(id) }],
      ),
      artGroup: 'baslangic-yasam',
      selected: this.selectedLifestyle,
      onSelect: (id) => { this.selectedLifestyle = id },
      onBack: () => this.renderJobStep(),
      onNext: () => this.renderDifficultyStep(),
      centerLast: true,
    })
  }

  private renderDifficultyStep(): void {
    this.renderChoiceStep({
      step: 8,
      title: i18n.t('ob_difficulty_heading'),
      sub: i18n.t('ob_difficulty_sub'),
      entries: DIFFICULTY_OPTIONS.map((d) => [d.id, { label: difficultyName(d.id), emoji: d.emoji, desc: difficultyDesc(d.id), chips: this.difficultyChips(d.id) }]),
      selected: this.selectedDifficulty,
      onSelect: (id) => { this.selectedDifficulty = id },
      onBack: () => this.renderLifestyleStep(),
      onNext: () => this.finish(),
      isLast: true,
      centerLast: true,
      footer: () => this.buildStartingSummary(),
    })
  }

  // ── TUR13: gerçek (rakamsal) etki çipleri — yalnız var olan etkiler gösterilir ──
  private pct(v: number): string { return String(Math.round(v * 100)) }

  private backgroundChips(b: typeof CHARACTER_BACKGROUNDS[number]): string[] {
    const c: string[] = []
    if (b.startingReputationBonus) c.push(fmt('ob_chip_rep_fmt', { n: String(b.startingReputationBonus) }))
    if (b.costDiscount) c.push(fmt('ob_chip_cost_fmt', { n: this.pct(b.costDiscount) }))
    if (b.researchBonus) c.push(fmt('ob_chip_research_pct_fmt', { n: this.pct(b.researchBonus) }))
    if (b.unlockFinanceEarly) c.push(i18n.t('ob_chip_finance_early'))
    // Motorun gerçekten uyguladığı kariyer geliri / yasa dışı gelir / heat (Satışçı, Karanlık Çevre).
    if (b.activeIncomeBonus) c.push(fmt('ob_chip_career_income_fmt', { n: this.pct(b.activeIncomeBonus) }))
    if (b.illegalBonus) c.push(fmt('ob_chip_illegal_fmt', { n: this.pct(b.illegalBonus) }))
    if (b.heatBonus) c.push(fmt('ob_chip_heat_pts_fmt', { n: String(b.heatBonus) }))
    return c
  }

  /** Baslangic parasi cipi: yalniz zorluk araligi (clamp) bu secimi gercekten degistiriyorsa gosterilir. */
  private moneyChipsFor(axis: 'job' | 'edu', id: JobId | EducationLevel): string[] {
    const cur = this.currentProfile()
    const withOpt: CharacterProfile = axis === 'job' ? { ...cur, jobId: id as JobId } : { ...cur, educationLevel: id as EducationLevel }
    const neutral: CharacterProfile = axis === 'job' ? { ...cur, jobId: 'calisan' } : { ...cur, educationLevel: 'lise' }
    const a = computeStartingMoney(withOpt)
    const b = computeStartingMoney(neutral)
    if (a === b || b <= 0) return []
    const pct = Math.round((a / b - 1) * 100)
    if (pct > 0) return [fmt('ob_chip_money_up_fmt', { n: String(pct) })]
    if (pct < 0) return [fmt('ob_chip_money_down_fmt', { n: String(-pct) })]
    return []
  }

  private jobChips(id: JobId): string[] {
    const def = JOB_DEFS[id]
    const c = [...this.moneyChipsFor('job', id), ...this.researchChipsFor('job', id)]
    if (def.incomeDailyBonus > 0) c.push(fmt('ob_chip_daily_fmt', { n: String(def.incomeDailyBonus) }))
    const cj = careerJobDef(ONBOARDING_JOB_TO_CAREER[id])
    if (cj) c.push(fmt('ob_chip_job_fmt', { job: careerJobName(cj) }))
    return c
  }

  /** Araştırma etkisi: seçenek ile nötr seçenek arasındaki fark, motorun uyguladığı sayıdan (ör. %3). */
  private researchChipsFor(axis: 'job' | 'edu', id: JobId | EducationLevel): string[] {
    const cur = this.currentProfile()
    const withOpt: CharacterProfile = axis === 'job' ? { ...cur, jobId: id as JobId } : { ...cur, educationLevel: id as EducationLevel }
    const neutral: CharacterProfile = axis === 'job' ? { ...cur, jobId: 'calisan' } : { ...cur, educationLevel: 'lise' }
    const a = engineProfileEffects(withOpt)
    const b = engineProfileEffects(neutral)
    if (!a || !b) return []
    const pct = Math.round((a.research - b.research) * 100)
    return pct > 0 ? [fmt('ob_chip_research_pct_fmt', { n: String(pct) })] : []
  }

  // Yalniz motorun gercekten uyguladigi etkiler listelenir: egitim baslangic parasi + arastirma,
  // yasam tarzi saglik/stres + aylik yasam gideri, is baslangic parasi + gunluk gelir (+ akademisyende arastirma).
  // Hala uygulanmayanlar (sanatci Fame, sporcu sponsor, aktif/illegal gelir, heat) GOSTERILMEZ.
  private eduChips(id: EducationLevel): string[] {
    return [...this.moneyChipsFor('edu', id), ...this.researchChipsFor('edu', id)]
  }

  private lifestyleChips(id: LifestyleType): string[] {
    const def = LIFESTYLE_DEFS[id]
    const c: string[] = []
    c.push(fmt('ob_chip_health_fmt', { n: String(def.startHealth) }))
    c.push(fmt('ob_chip_stress_fmt', { n: String(def.startStress) }))
    const e = engineProfileEffects({ ...this.currentProfile(), lifestyleType: id })
    if (e) {
      const pct = Math.round((e.expenseMult - 1) * 100)
      if (pct < 0) c.push(fmt('ob_chip_expense_down_fmt', { n: String(-pct) }))
      else if (pct > 0) c.push(fmt('ob_chip_expense_up_fmt', { n: String(pct) }))
      else c.push(i18n.t('ob_chip_expense_std'))
    }
    return c
  }

  private difficultyChips(id: 'easy' | 'normal' | 'hard'): string[] {
    const r = STARTING_MONEY_RANGE[id]
    return [fmt('ob_chip_range_fmt', { min: String(r.min), max: String(r.max) })]
  }

  private currentProfile(): CharacterProfile {
    return {
      jobId: this.selectedJob,
      educationLevel: this.selectedEducation,
      lifestyleType: this.selectedLifestyle,
      name: this.selectedName,
      gender: this.selectedGender,
      backgroundId: this.selectedBackground,
      difficulty: this.selectedDifficulty,
    }
  }

  /** Son adımda canlı başlangıç özeti — applyProfileToState ile AYNI kaynaktan. */
  private buildStartingSummary(): HTMLElement {
    const p = this.currentProfile()
    const money = computeStartingMoney(p)
    const job = JOB_DEFS[p.jobId]
    const life = LIFESTYLE_DEFS[p.lifestyleType]
    const bg = backgroundDef(p.backgroundId)
    const rep = Math.min(100, REPUTATION_START + (bg?.startingReputationBonus ?? 0))
    const firmDiscount = Math.round((bg?.costDiscount ?? 0) * 100)
    const rows = [
      fmt('ob_summary_money_fmt', { n: String(money) }),
      fmt('ob_summary_profile_fmt', { n: String(job.incomeDailyBonus) }),
      // Başlangıç işi (kariyer) seçilen mesleğin adından farklıysa, hangi seçimden geldiğini yazar (HC-05).
      fmt('ob_summary_job_from_fmt', {
        job: careerJobName(careerJobDef(ONBOARDING_JOB_TO_CAREER[p.jobId])!),
        from: profileJobLabel(p.jobId),
      }),
      fmt('ob_summary_health_fmt', { n: String(life.startHealth) }),
      fmt('ob_summary_stress_fmt', { n: String(life.startStress) }),
      fmt('ob_summary_rep_fmt', { n: String(rep) }),
    ]
    if (bg?.activeIncomeBonus) rows.push(fmt('ob_chip_career_income_fmt', { n: this.pct(bg.activeIncomeBonus) }))
    if (bg?.heatBonus) rows.push(fmt('ob_chip_heat_pts_fmt', { n: String(bg.heatBonus) }))
    const fx = engineProfileEffects(p)
    const research = (bg?.researchBonus ?? 0) + (fx?.research ?? 0)
    if (research > 0) rows.push(fmt('ob_summary_research_fmt', { n: `%${this.pct(research)}` }))
    if (fx && fx.expenseMult !== 1) {
      const ep = Math.round((fx.expenseMult - 1) * 100)
      rows.push(ep < 0 ? fmt('ob_chip_expense_down_fmt', { n: String(-ep) }) : fmt('ob_chip_expense_up_fmt', { n: String(ep) }))
    }
    if (firmDiscount > 0) rows.push(fmt('ob_summary_cost_fmt', { n: String(firmDiscount) }))
    const wrap = document.createElement('div')
    wrap.className = 'ob-summary'
    wrap.innerHTML = `<div class="ob-summary__title">${i18n.t('ob_summary_title')}</div>` +
      rows.map(r => `<div class="ob-summary__row">${escapeHtml(r).replace(/([+−-])(₺)/g, '$1\u2060$2')}</div>`).join('') +
      `<div class="ob-summary__hint">${escapeHtml(i18n.t('ob_summary_hint'))}</div>`
    return wrap
  }

  private renderChoiceStep<T extends string>(opts: {
    step: number
    title: string
    sub: string
    entries: [T, { label: string; emoji: string; desc: string; chips?: string[] }][]
    /** Paket grubu: yalnız adımdaki TÜM seçeneklerin görseli varsa madalyon kullanılır (karışık satır yok); yoksa emoji. */
    artGroup?: string
    selected: T
    onSelect: (id: T) => void
    onBack?: () => void
    onNext: () => void
    isLast?: boolean
    centerLast?: boolean
    footer?: () => HTMLElement
  }): void {
    if (!this.root) return
    this.clear()
    const card = document.createElement('div')
    card.className = 'onboarding-card'

    card.appendChild(this.mkTopRow(opts.step, opts.onBack))

    const h = document.createElement('h1')
    h.className = 'onboarding-title'
    h.textContent = opts.title
    const sub = document.createElement('p')
    sub.className = 'onboarding-sub'
    sub.textContent = opts.sub

    const gridClass = ['onboarding-country-grid', 'onboarding-character-grid']
    if (opts.centerLast) gridClass.push('ob-grid--center-last')
    const grid = document.createElement('div')
    grid.className = gridClass.join(' ')

    const useArt = !!opts.artGroup && opts.entries.every(([id]) => hasArt(opts.artGroup!, id))
    for (const [id, def] of opts.entries) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `onboarding-country-btn${opts.selected === id ? ' active' : ''}`
      const chipsHtml = (def.chips && def.chips.length)
        ? `<span class="ob-chips">${def.chips.map(ch => `<span class="ob-chip">${ch}</span>`).join('')}</span>`
        : ''
      btn.innerHTML =
        `<span class="ob-flag">${useArt ? artImg({ group: opts.artGroup!, id, kind: 'icon', size: 40, eager: true, fallback: def.emoji }) : def.emoji}</span>` +
        `<span class="ob-country-name">${escapeHtml(def.label)}</span>` +
        `<span class="ob-country-capital">${escapeHtml(def.desc)}</span>` +
        chipsHtml
      btn.addEventListener('click', () => {
        opts.onSelect(id)
        this.saveDraft()
        grid.querySelectorAll('.onboarding-country-btn').forEach((b) => b.classList.remove('active'))
        btn.classList.add('active')
        if (this.summaryHost) { this.summaryHost.replaceChildren(this.buildStartingSummary()) }
      })
      grid.appendChild(btn)
    }

    // Canlı başlangıç özeti (yalnız son adım — footer sağlanırsa)
    this.summaryHost = undefined
    let footerEl: HTMLElement | undefined
    if (opts.footer) {
      this.summaryHost = document.createElement('div')
      this.summaryHost.className = 'ob-summary-host'
      this.summaryHost.appendChild(opts.footer())
      footerEl = this.summaryHost
    }

    const next = document.createElement('button')
    next.type = 'button'
    if (opts.isLast) {
      next.className = 'onboarding-start-btn'
      next.textContent = this.startLabel()
      next.addEventListener('click', this.guarded(() => {
        if (this.applying) return
        this.applying = true
        next.disabled = true
        opts.onNext()
      }))
    } else {
      next.className = 'onboarding-next-btn'
      next.textContent = `${i18n.t('ob_next')} →`
      next.setAttribute('aria-label', i18n.t('ob_next'))
      next.addEventListener('click', this.guarded(opts.onNext))
    }

    if (footerEl) card.append(h, sub, grid, footerEl, next)
    else card.append(h, sub, grid, next)
    this.root.appendChild(card)
  }

  private finish(): void {
    this.root?.remove()
    this.root = null
    try { localStorage.removeItem(DRAFT_KEY) } catch { /* noop */ }
    this.onComplete(this.selectedCountry, {
      jobId: this.selectedJob,
      educationLevel: this.selectedEducation,
      lifestyleType: this.selectedLifestyle,
      name: this.selectedName,
      gender: this.selectedGender,
      backgroundId: this.selectedBackground,
      difficulty: this.selectedDifficulty,
    })
  }

  private countryHeading(): string {
    const map: Partial<Record<LangCode, string>> = {
      tr: 'Ülkeni seç', en: 'Choose your country', de: 'Wähle dein Land',
      fr: 'Choisis ton pays', es: 'Elige tu país', pt: 'Escolha seu país',
      ru: 'Выберите страну', ja: '国を選択', zh: '选择你的国家', ar: 'اختر بلدك',
    }
    return map[this.selectedLang] ?? map.en!
  }

  private countrySub(): string {
    const map: Partial<Record<LangCode, string>> = {
      tr: 'Başkentinde başlarsın; franchise için 2 büyük şehrin daha açılır.',
      en: 'You start in its capital; 2 more major cities unlock for franchises.',
      de: 'Du startest in der Hauptstadt; 2 weitere Großstädte für Franchises.',
      fr: 'Tu démarres dans la capitale ; 2 grandes villes en plus pour les franchises.',
      es: 'Empiezas en su capital; se desbloquean 2 grandes ciudades para franquicias.',
      pt: 'Você começa na capital; mais 2 grandes cidades para franquias.',
      ru: 'Старт в столице; ещё 2 крупных города для франшиз.',
      ja: '首都からスタート。フランチャイズ用に2都市が解放されます。',
      zh: '从首都开始；解锁另外2座大城市用于加盟。',
      ar: 'تبدأ في العاصمة؛ تُفتح مدينتان كبيرتان للامتياز.',
    }
    return map[this.selectedLang] ?? map.en!
  }

  private startLabel(): string {
    const map: Partial<Record<LangCode, string>> = {
      tr: '🚀 Başla', en: '🚀 Start', de: '🚀 Start', fr: '🚀 Commencer',
      es: '🚀 Empezar', pt: '🚀 Começar', ru: '🚀 Начать', ja: '🚀 開始', zh: '🚀 开始', ar: '🚀 ابدأ',
    }
    return map[this.selectedLang] ?? map.en!
  }
}
