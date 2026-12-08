/**
 * NextBestAction — "şimdi ne yapmalıyım?" önerileri.
 *
 * SAF ve ucuz: GameState'i yalnızca mevcut public alan/metotlarla OKUR, hiçbir şeyi
 * değiştirmez (ensureDailyPlan vb. çağırmaz). Ana panel her tazelemede çağırır.
 * Sonuç öncelik sırasına göre (küçük = önce) dizilir; UI ilkini büyük kart,
 * sonraki ikisini ince satır olarak gösterir.
 *
 * Metinler i18n anahtarı + parametre olarak döner; para değerleri `money` içinde ham
 * sayıdır (UI fmtMoney ile biçimler) — böylece modül UI katmanına bağlanmaz.
 *
 * TEK HESAP (pagesA): "en iyi alım/seviye hamlesi" `bestPurchaseMove()` ile BİR yerde hesaplanır;
 * koç kartı ve Firmalar sayfasındaki "en iyi hamle" kartı aynı fonksiyonu okur → aynı cevap.
 * Yönetici ekonomisi motorun `managerHireStatus` / `assignedManagerSummary` önizlemesinden gelir.
 * Dinlenme önerisi `wellbeingStatus` ile aktif/etkisiz/ücret durumunu motordan okur.
 */
import type { GameState } from './GameState'
import type { Translations } from '../i18n/keys'
import { formatMoney, PRODUCERS, UPGRADES, isProducerUnlocked, producerName, upgradeName, type ProducerDef } from './Economy'
import { BINDABLE_CAREER_ACTION_IDS, careerActionPreview, careerStressPenalty } from './Career'
import { gameDay, MS_PER_GAME_DAY } from './GameClock'
import { FIRM_MAX_LEVEL } from './FirmLevels'
import { cityLabel, type CityId } from './ExpansionMap'
import { DEPARTMENTS, DEPARTMENT_MAX_LEVEL, departmentName } from './EmpireDepartments'
import { WELLBEING_ACTIVITIES, wellbeingName, stressIncomePenalty, type WellbeingActivityId } from './Lifestyle'
import { currentTier } from './SeasonPass'
import { DISEASES, diseaseName } from './Diseases'
import { TASK_DEFS, TASK_SEQUENTIAL_DEPS, taskLabel, dailyCompletionBonusAmount, type DailyTaskId } from './DailyPlan'
import { NAMED_MANAGERS, managerDisplayName, type NamedManagerId } from './NamedManagers'
import { LONG_TERM_PAYBACK_DAYS } from './CompanyEconomy'

type TabId = 'home' | 'career' | 'firms' | 'market' | 'empire' | 'life'
type K = keyof Translations

/**
 * Önerinin götürdüğü yer / yerinde yapılan iş.
 * tab/open/openCity → başka sayfaya git; careerAll/claimAll/buy/level/rest → ana sayfada YERİNDE yapılır
 * (UI aynı motor çağrılarını kullanır; harcamalı olanlar kendi onay kuralını korur).
 */
export type NbaTarget =
  | { kind: 'tab'; tab: TabId; sub?: string }
  | { kind: 'open'; page: 'achievements' }
  | { kind: 'openCity' }
  | { kind: 'unlockCity'; cityId: CityId; quote: number }
  | { kind: 'careerAll' }
  | { kind: 'claimAll' }
  | { kind: 'buy'; producerId: string; count?: number }
  | { kind: 'branchBatch'; cityId: CityId; moves: { producerId: string; upgrade: boolean; quote: number }[] }
  | { kind: 'level'; producerId: string }
  | { kind: 'upgrade'; upgradeId: string }
  | { kind: 'branch'; producerId: string; cityId: string; quote: number; upgrade: boolean }
  | { kind: 'rest'; activityId: WellbeingActivityId }
  | { kind: 'treat'; diseaseId: string }

/** Hazır değilse eksik olan şey. */
export type NbaMissing =
  | { kind: 'money'; amount: number; etaDays: number | null }
  | { kind: 'progress'; cur: number; need: number }
  | { kind: 'wait'; seconds: number }

export interface NextAction {
  id: string
  /** Küçük = önce. */
  priority: number
  emoji: string
  titleKey: K
  descKey: K
  ctaKey: K
  /** Metin parametreleri (olduğu gibi basılır). */
  params: Record<string, string | number>
  /** Para parametreleri (UI fmtMoney ile biçimler). */
  money: Record<string, number>
  target: NbaTarget
  /** Şimdi yapılabilir mi? false ise `missing` neyin eksik olduğunu söyler. */
  ready: boolean
  missing?: NbaMissing
  /** true → hedef sayfaya gitmeden, ana sayfada tek dokunuşla yapılır. */
  inPlace?: boolean
}

const MAX_LIST = 6

/** Büyüme kartlarının ilk sırası: sonraki türler geri dönüş sırasına göre +1, +2… (ödül/kariyer kartları bunun arasında kalır). */
const GROWTH_PRIORITY_BASE = 50

const tab = (t: TabId, sub?: string): NbaTarget => (sub ? { kind: 'tab', tab: t, sub } : { kind: 'tab', tab: t })

/** Ödül merkezinde (Başarılar) alınabilir ödül sayısı — merkez ile aynı motor durumunu okur (salt-okunur). */
function claimableRewards(s: GameState): number {
  let n = 0
  for (const m of s.missions ?? []) if (!m.claimed && m.progress >= m.target) n++
  if (!s.dailyGoalClaimed && s.dailyGoalEarned >= s.dailyGoalTarget()) n++
  if (s.weekly && !s.weekly.claimed && s.weekly.progress >= s.weekly.target) n++
  if (s.hasClaimableCampaignReward?.()) n++
  if (s.season) {
    const top = currentTier(s.season.xp)
    for (let t = 1; t <= top; t++) {
      if (!s.season.claimedTiers.includes(t)) n++
      if (s.season.premiumUnlocked && !s.season.claimedPremiumTiers.includes(t)) n++
    }
  }
  return n
}

function etaDays(missing: number, perDay: number): number | null {
  if (!(perDay > 0) || !isFinite(perDay)) return null
  return Math.max(1, Math.ceil(missing / perDay))
}

function moneyMissing(need: number, have: number, perDay: number): NbaMissing {
  const amount = Math.max(0, Math.ceil(need - have))
  return { kind: 'money', amount, etaDays: etaDays(amount, perDay) }
}

function make(a: Omit<NextAction, 'params' | 'money'> & Partial<Pick<NextAction, 'params' | 'money'>>): NextAction {
  return { params: {}, money: {}, ...a }
}

// ── Kariyer: günlük hamleler ────────────────────────────────────────────────

/** Oyuncu daha önce çalıştı mı (iş bırakmış olabilir)? "İlk iş" metinleri yalnız hiç çalışmamış oyuncuya söylenir. */
export function hasWorkedBefore(s: GameState): boolean {
  return (s.career.totalWageEarned ?? 0) > 0 || (s.career.actionsTotal ?? 0) > 0
}

/** Bugün hâlâ yapılabilir bağlı kariyer aksiyonları (sıra: motorun BINDABLE listesi). */
export function remainingCareerActions(s: GameState): typeof BINDABLE_CAREER_ACTION_IDS {
  const c = s.career
  const today = gameDay(s.gameTimeMs)
  const used = c.lastActionDay === today ? c.actionsUsedToday : []
  return BINDABLE_CAREER_ACTION_IDS.filter((id) => !used.includes(id))
}

/** Kalan günlük hamlelerin toplu önizlemesi (motor önizlemesi + ardışık stres kelepçesi). Koç ve Kariyer sayfası AYNI hesabı okur. */
export function careerChorePreview(s: GameState): {
  free: number; pay: number; xp: number
  stressFrom: number; stressTo: number; penaltyFrom: number; penaltyTo: number
} {
  const career = s.career
  let stress = career.stress
  let pay = 0
  let xp = 0
  const ids = remainingCareerActions(s)
  for (const id of ids) {
    const p = careerActionPreview(career, id, s.incomePerDay())
    pay += p.pay
    xp += p.xp
    stress = Math.max(0, Math.min(100, stress + p.stress))
  }
  return {
    free: ids.length, pay, xp,
    stressFrom: career.stress, stressTo: stress,
    penaltyFrom: careerStressPenalty(career.stress), penaltyTo: careerStressPenalty(stress),
  }
}

// ── Günlük plan / ödüller ───────────────────────────────────────────────────

/** Şimdi alınabilir günlük görevler (sıralı bağımlılık dahil). Salt-okunur. */
export function readyDailyTaskIds(s: GameState): DailyTaskId[] {
  const plan = s.dailyPlan
  if (!plan) return []
  const out: DailyTaskId[] = []
  for (const id of plan.taskIds) {
    if (plan.claimed.includes(id)) continue
    const def = TASK_DEFS.find((d) => d.id === id)
    if (!def) continue
    const prereq = TASK_SEQUENTIAL_DEPS[id]
    if (prereq && plan.taskIds.includes(prereq)) {
      const pd = TASK_DEFS.find((d) => d.id === prereq)
      if (pd && !plan.claimed.includes(prereq) && (plan.progress[prereq] ?? 0) < pd.target) continue
    }
    if ((plan.progress[id] ?? 0) >= def.target) out.push(id)
  }
  return out
}

// ── Dinlenme / hastalık (acil ve rezerv) ────────────────────────────────────

/** Hastalık tedavisi önerisi (varsa). */
function diseaseAction(s: GameState, perDay: number): NextAction | null {
  const disease = (s.diseases ?? [])[0]
  if (!disease) return null
  const def = DISEASES.find((d) => d.id === disease.id)
  if (!def) return null
  const money = s.money
  const ok = money >= def.treatCost
  return make({
    id: 'treat_disease', priority: ok ? 30 : 82, emoji: def.emoji,
    titleKey: 'ref_dash_nba_treat_t', descKey: 'ref_dash_nba_treat_d', ctaKey: 'ref_dash_nba_cta_treat',
    params: { name: diseaseName(def) }, money: { cost: def.treatCost },
    target: ok ? { kind: 'treat', diseaseId: def.id } : tab('career', 'health'), ready: ok, inPlace: ok,
    missing: ok ? undefined : moneyMissing(def.treatCost, money, perDay),
  })
}

/**
 * Stres / sağlık — yalnız gelir cezası doğuran stres düzeyinde. Aktif/etkisiz/ücret durumu MOTORUN
 * `wellbeingStatus` önizlemesinden (Kariyer > Sağlık ile birebir aynı kural); etkin olanlar önerilmez.
 */
function restAction(s: GameState, perDay: number): NextAction | null {
  const career = s.career
  const stress = Math.max(s.lifestyle?.stress ?? 0, career.stress ?? 0)
  const health = s.health?.health ?? 100
  const penalised = stressIncomePenalty(stress, s.lifestyle?.burnoutDays ?? 0) <= 0.88
  if (!(penalised || health < 40)) return null
  if (typeof s.wellbeingStatus !== 'function') return null
  const opts = (['terapi', 'meditasyon'] as WellbeingActivityId[])
    .map((id) => ({ a: WELLBEING_ACTIVITIES.find((x) => x.id === id), st: s.wellbeingStatus(id) }))
    .filter((o): o is { a: NonNullable<typeof o.a>; st: typeof o.st } =>
      !!o.a && o.a.stressReduction >= 10 && o.st.reason !== 'active' && o.st.reason !== 'no_stress' && o.st.reason !== 'unknown')
  if (opts.length === 0) return null
  const can = opts.filter((o) => o.st.canBuy)
  const rank = (list: typeof opts) =>
    [...list].sort((x, y) => y.a.stressReduction / Math.max(1, y.st.cost) - x.a.stressReduction / Math.max(1, x.st.cost))
  const pick = rank(can)[0] ?? [...opts].sort((x, y) => x.st.cost - y.st.cost)[0]!
  const ok = pick.st.canBuy
  const lowHealth = health < 40 && !penalised
  const after = Math.max(0, Math.round(stress) - pick.a.stressReduction)
  return make({
    id: 'rest', priority: ok ? 44 : 85, emoji: pick.a.emoji,
    titleKey: 'ref_dash_nba_rest_t',
    descKey: lowHealth ? 'ref_dash_nba_rest_health_d' : 'ref_dash_nba_rest_stress_d',
    ctaKey: 'ref_dash_nba_cta_rest',
    params: { stress: Math.round(stress), after, health: Math.round(health), option: wellbeingName(pick.a) },
    money: { cost: pick.st.cost },
    target: ok ? { kind: 'rest', activityId: pick.a.id } : tab('career', 'health'), ready: ok, inPlace: ok,
    missing: ok ? undefined : moneyMissing(pick.st.cost, s.money, perDay),
  })
}

/** Koçun kendi listelediği ACİL (hazır) işlerin parası: diğer harcamalar bunu yemez. */
function urgentReserve(s: GameState): number {
  const perDay = Math.max(0, s.incomePerDay())
  let reserve = 0
  const d = diseaseAction(s, perDay)
  if (d?.ready) reserve += d.money.cost ?? 0
  const r = restAction(s, perDay)
  if (r?.ready) reserve += r.money.cost ?? 0
  return reserve
}

// ── TEK HESAP: en iyi alım / seviye hamlesi ─────────────────────────────────

/** İmparatorluk yatırımları (spor/siyaset/yeraltı/lüks/bilim/finans) Firmalar > İmparatorluk sekmesinde; "normal" listeden ayrı. */
export function isEmpireProducer(p: ProducerDef): boolean {
  return p.category === 'sport' || p.category === 'politics' || p.category === 'dark' || p.category === 'luxury'
    || p.category === 'science' || p.category === 'finance' || !!p.illegal
}

export interface BestMove {
  kind: 'buy' | 'level'
  producerId: string
  cost: number
  /** Günlük gelir artışı (motor önizlemesi). */
  gain: number
  /** Geri dönüş (gün) = maliyet / artış. */
  payback: number
  /** Şimdi alınabilir (nakit + acil rezerv). false → "hedef": biriktir. */
  affordable: boolean
  /** Alınamıyorsa tahmini bekleme (gün), gelir yoksa null. */
  etaDays: number | null
  /** kind==='level' → hedef seviye. */
  level: number
}

/** Her hamle türünün ortak ölçüsü: maliyet ÷ günlük gelir artışı (geri dönüş, gün). */
interface MoveBase {
  cost: number
  gain: number
  payback: number
  affordable: boolean
  etaDays: number | null
}

/**
 * "Daha iyi bir hedef için bekle" kuralı (yalnız sıralamayı etkiler): eldeki alım belirgin kötüyse
 * (≥ WAIT_MIN_PAYBACK_DAYS) ve çok daha iyi bir hedef (WAIT_BETTER_RATIO'dan iyi) en çok WAIT_MAX_ETA_DAYS uzaktaysa
 * kötü alımı önermek yerine biriktirt.
 */
const WAIT_MIN_PAYBACK_DAYS = 12
const WAIT_BETTER_RATIO = 0.75
const WAIT_MAX_ETA_DAYS = 6

/**
 * Dokunuş başına en çok gelir getiren hamle seçilirken geri ödeme sınırı: en iyi alınabilir hamlenin geri ödemesinin bu
 * katından kötü olanlar elenir. İnsan hızındaki ölçüm (3 tohum): yalnız geri ödemeyle sıralamak dokunuşların %25'ini
 * dokunuş başına %0,1-0,3 gelir getiren küçük şube hamlelerine harcatıyordu (firma alımı %0,6-2,3); dk 90 net servet 20-600× düştü.
 */
const PAYBACK_BAND = 3

/**
 * Nakit biriktirmiş (tüm gün geliri kadar günlük nakdi olan) oyuncuda en iyi hamle çoğu zaman bir kuruşluk ucuz birimdir; asıl
 * sınır nakit değil dokunuştur. Bu yüzden geri ödeme sınırı en az "eldeki nakdin kaç günlük gelir ettiği × CASH_HORIZON_SHARE"
 * kadardır: nakdin kısa sürede erişemeyeceği kadar uzun geri ödemeli büyük hamleler de uygun sayılır.
 */
const CASH_HORIZON_SHARE = 0.25
function cashHorizonDays(s: GameState): number {
  const perDay = Math.max(0, s.incomePerDay())
  return perDay > 0 ? (Math.max(0, s.money) / perDay) * CASH_HORIZON_SHARE : 0
}
/** Bir parti tek dokunuşta günlük geliri en çok bu oranda artırır (devasa tek dokunuşluk sıçramalar parçalanır). */
const BATCH_GAIN_SHARE = 0.5

/** Tek dokunuşta alınacak en çok birim (parti): arayüz tek dokunuşta bu kadarını gösterip tam bunu tahsil eder. */
const BATCH_MAX_UNITS = 20
/** Parti hesabı yalnız geri ödemesi en iyi bu kadar firma alımı adayı için yapılır (hesap maliyeti). */
const BATCH_FIRM_CANDIDATES = 4

/** Yükseltme/şube hedefleri en çok bu kadar gün uzaktaysa ("yakında alınabilir") değerlendirilir; uzak hedef kartı oyalamaz. */
const SOON_AFFORDABLE_DAYS = WAIT_MAX_ETA_DAYS

function moveEta(missing: number, perDay: number): number | null {
  return etaDays(Math.max(0, missing), perDay)
}

/**
 * TEK karşılaştırma: firma alımı, firma seviyesi, genel yükseltme, şube ve yönetici hamleleri AYNI ölçüyle (geri dönüş)
 * sıralanır. Alınabilir aday varsa en kısa geri dönüş; "bekle" kuralı yukarıda. Alınamıyorsa hedef = bekleme + geri dönüş
 * toplamı en küçük aday. Hem yalnız-firma hem karma liste için kullanılır; salt-okunur.
 */
function pickBestMove<T extends MoveBase>(cands: T[], horizonDays = 0): T | null {
  if (cands.length === 0) return null
  const byPayback = (a: T, b: T) => a.payback - b.payback
  // Şimdi alınabilenler: oyuncunun sınırı dokunuş sayısıdır (nakit birikir) → bir dokunuşta en çok gelir getiren hamle;
  // geri ödeme yalnız sağlık sınırı: en iyi geri ödemenin PAYBACK_BAND katından kötü hamleler elenir.
  const aff = cands.filter((c) => c.affordable)
  const pBest = aff.length > 0 ? Math.min(...aff.map((c) => c.payback)) : Infinity
  const bound = Math.max(pBest * PAYBACK_BAND, horizonDays)
  let bestAff: T | undefined = aff.filter((c) => c.payback <= bound).sort((a, b) => b.gain - a.gain || a.payback - b.payback)[0]
  // "Bekle" kuralı yalnız henüz alınamayan hedefler için: alınabilir daha iyi bir hamle zaten aday sıralamasında.
  const bestTarget = cands.filter((c) => !c.affordable).sort(byPayback)[0]
  if (bestAff && bestTarget
    && bestAff.payback > WAIT_MIN_PAYBACK_DAYS && bestTarget.payback < bestAff.payback * WAIT_BETTER_RATIO
    && bestTarget.etaDays != null && bestTarget.etaDays <= WAIT_MAX_ETA_DAYS) {
    bestAff = undefined
  }
  if (bestAff) return bestAff
  const goals = cands.filter((c) => !c.affordable)
  const finite = goals.filter((c) => c.etaDays != null)
  if (finite.length > 0) return [...finite].sort((a, b) => ((a.etaDays ?? 0) + a.payback) - ((b.etaDays ?? 0) + b.payback))[0]!
  return [...goals].sort((a, b) => a.cost - b.cost)[0] ?? null
}

/** Normal firmalar için alım + seviye adayları (İmparatorluk yatırımları ayrı sekmede). */
function firmMoveCands(s: GameState, reserve: number): BestMove[] {
  const money = s.money
  const perDay = Math.max(0, s.incomePerDay())
  const cands: BestMove[] = []
  const consider = (kind: 'buy' | 'level', def: ProducerDef, cost: number, gain: number, level: number) => {
    if (!(gain > 0) || !(cost > 0) || !isFinite(cost)) return
    const affordable = money >= cost && money - cost >= reserve
    cands.push({
      kind, producerId: def.id, cost, gain, payback: cost / gain, affordable,
      etaDays: affordable ? 0 : moveEta(cost + reserve - money, perDay), level,
    })
  }
  for (const def of PRODUCERS) {
    if (isEmpireProducer(def)) continue
    if (!isProducerUnlocked(def, s.totalEarned, s.forcedUnlocks, s.ipoCount)) continue
    const owned = s.producers[def.id] ?? 0
    consider('buy', def, s.producerCostFor(def, owned, 1), s.producerIncomeBuyDelta(def, 1), 0)
    if (owned > 0 && s.producerLevel(def.id) < FIRM_MAX_LEVEL) {
      const lv = s.firmLevelUpStatus(def)
      if (!lv.atMax) consider('level', def, lv.cost, lv.nextIncome - lv.currentIncome, lv.nextLevel)
    }
  }
  return cands
}

/**
 * Firmalar sayfasının "en iyi hamle" kartı (firma alımı/seviyesi). Karma karşılaştırma (yükseltme + şube + yönetici
 * dahil) `bestGrowthMove`; ikisi AYNI seçiciyi (`pickBestMove`) kullanır.
 */
export function bestPurchaseMove(s: GameState, reserve: number = urgentReserve(s)): BestMove | null {
  if (!s.firmsPurchaseUnlocked()) return null
  return pickBestMove(firmMoveCands(s, reserve), cashHorizonDays(s))
}

export type GrowthKind = 'buy' | 'level' | 'upgrade' | 'branch' | 'manager' | 'city'

/** Büyüme hamlesi (her tür): `producerId` firma/şube/yönetici hedefi; genel yükseltmede boş. */
export interface GrowthMove extends MoveBase {
  kind: GrowthKind
  producerId: string
  level: number
  upgradeId?: string
  cityId?: CityId
  /** kind==='branch': var olan şubeyi yükseltme mi (false → yeni şube). */
  branchUpgrade?: boolean
  managerId?: NamedManagerId
  managerCost?: number
  /** kind==='buy': tek dokunuşta alınacak birim sayısı (≥ 1); cost/gain toplamdır. */
  units?: number
  /** kind==='branch': tek dokunuşta yapılacak şube hamleleri (≥ 2 ise parti); cost/gain toplamdır. */
  batch?: { producerId: string; upgrade: boolean; quote: number }[]
}

/** Genel yükseltme adayları: yalnız şimdi veya yakında alınabilenler (gerçek etki motor önizlemesinden). */
function upgradeMoveCands(s: GameState, reserve: number): GrowthMove[] {
  const money = s.money
  const perDay = Math.max(0, s.incomePerDay())
  const out: GrowthMove[] = []
  for (const u of s.availableUpgrades()) {
    if (u.producerId) {
      const d = PRODUCERS.find((p) => p.id === u.producerId)
      if (!d || isEmpireProducer(d)) continue
    }
    const cost = s.upgradeCostFor(u)
    if (!(cost > 0) || !isFinite(cost)) continue
    if (cost + reserve > money + perDay * SOON_AFFORDABLE_DAYS) continue   // çok uzak: önizleme hesabı boşa gitmesin
    const pv = s.upgradeEffectPreview(u.id)
    if (!pv.hasEffect || !(pv.deltaPerDay > 0)) continue
    const affordable = money >= cost && money - cost >= reserve
    out.push({
      kind: 'upgrade', producerId: u.producerId ?? '', upgradeId: u.id, cost, gain: pv.deltaPerDay, payback: cost / pv.deltaPerDay,
      affordable, etaDays: affordable ? 0 : moveEta(cost + reserve - money, perDay), level: 0,
    })
  }
  return out
}

/** Şube adayları (açma/yükseltme): şimdi alınabilen en iyisi + bütçeye bakmadan en iyisi (hedef). */
function branchMoveCands(s: GameState, reserve: number): GrowthMove[] {
  const money = s.money
  const perDay = Math.max(0, s.incomePerDay())
  const out: GrowthMove[] = []
  const seen = new Set<string>()
  for (const affordableOnly of [true, false]) {
    const bm = s.bestBranchMove(Infinity, affordableOnly, 0)
    if (!bm) continue
    const key = `${bm.producerId}:${bm.cityId}`
    if (seen.has(key)) continue
    seen.add(key)
    const affordable = money >= bm.cost && money - bm.cost >= reserve
    if (!affordable && bm.cost + reserve > money + perDay * SOON_AFFORDABLE_DAYS) continue
    out.push({
      kind: 'branch', producerId: bm.producerId, cityId: bm.cityId, branchUpgrade: bm.status === 'upgrade', level: bm.toLevel,
      cost: bm.cost, gain: bm.gain, payback: bm.payback, affordable, etaDays: affordable ? 0 : moveEta(bm.cost + reserve - money, perDay),
    })
  }
  return out
}

/** Yeni şehir adayı: geri dönüş = açılış + o şehirdeki en iyi ilk şube (motorun `cityUnlockMove` önizlemesi). */
function cityMoveCands(s: GameState, reserve: number): GrowthMove[] {
  const mv = s.cityUnlockMove()
  if (!mv) return []
  const money = s.money
  const perDay = Math.max(0, s.incomePerDay())
  const affordable = money >= mv.unlockCost && money - mv.unlockCost >= reserve
  if (!affordable && mv.unlockCost + reserve > money + perDay * SOON_AFFORDABLE_DAYS) return []
  return [{
    kind: 'city', producerId: '', cityId: mv.cityId, level: 0, cost: mv.unlockCost, gain: mv.gain, payback: mv.payback,
    affordable, etaDays: affordable ? 0 : moveEta(mv.unlockCost + reserve - money, perDay),
  }]
}

/** Yönetici adayları (yalnız şimdi alınabilenler; atama Firma ayrıntısında onayla yapılır). */
function managerMoveCands(s: GameState, reserve: number): GrowthMove[] {
  const out: GrowthMove[] = []
  if (typeof s.firmAssignedManager !== 'function' || typeof s.managerHireStatus !== 'function') return out
  const idleHired = typeof s.managerTotals === 'function' ? s.managerTotals().idle > 0 : false
  for (const p of PRODUCERS) {
    if ((s.producers[p.id] ?? 0) <= 0 || s.firmAssignedManager(p.id)) continue
    let best: GrowthMove | undefined
    for (const m of NAMED_MANAGERS) {
      if (m.role !== 'economic') continue
      if (idleHired && !s.isNamedManagerHired(m.id)) continue   // H2-15: boşta menajer varken yeni ücretli menajer önerilmez
      const st = s.managerHireStatus(p.id, m.id)
      const outlay = st.hireCost + st.reassignFee
      if (!st.canAssign || !(st.netDailyDelta > 0) || s.money - outlay < reserve) continue
      const payback = outlay > 0 ? outlay / st.netDailyDelta : 0
      if (payback > LONG_TERM_PAYBACK_DAYS) continue // çok uzun geri dönüş: önerme
      if (!best || payback < best.payback) {
        best = { kind: 'manager', producerId: p.id, managerId: m.id, managerCost: st.hireCost, cost: outlay, gain: st.netDailyDelta, payback, affordable: true, etaDays: 0, level: 0 }
      }
    }
    if (best) out.push(best)
  }
  return out
}

/** Karma havuz: tüm büyüme hamleleri (firma alım/seviye, yükseltme, şube, yönetici). Koç yalnız bunu okur. */
export function growthMoveCands(s: GameState, reserve: number): GrowthMove[] {
  const unlocked = s.firmsPurchaseUnlocked()
  const firms: GrowthMove[] = unlocked ? firmMoveCands(s, reserve).map((c) => ({ ...c, units: c.kind === 'buy' ? 1 : undefined })) : []
  const single: GrowthMove[] = [...firms, ...upgradeMoveCands(s, reserve), ...(unlocked ? branchMoveCands(s, reserve) : []), ...(unlocked ? cityMoveCands(s, reserve) : []), ...managerMoveCands(s, reserve)]
  // Dokunuş sınırlı oyuncu için PARTİ hamleleri: aynı firmadan çok birim / aynı şehirde çok şube tek dokunuşta.
  const aff = single.filter((c) => c.affordable)
  if (aff.length === 0) return single
  const bound = Math.max(Math.min(...aff.map((c) => c.payback)) * PAYBACK_BAND, cashHorizonDays(s))
  const out: GrowthMove[] = []
  let firmBatches = 0
  const buys = single.filter((c) => c.kind === 'buy' && c.affordable && c.payback <= bound).sort((a, b) => a.payback - b.payback).slice(0, BATCH_FIRM_CANDIDATES)
  for (const c of single) {
    if (buys.includes(c)) {
      const def = PRODUCERS.find((p) => p.id === c.producerId)
      const b = def ? firmBatch(s, def, reserve, bound) : null
      if (b && b.n > 1) { firmBatches++; out.push({ ...c, units: b.n, cost: b.cost, gain: b.gain, payback: b.cost / b.gain }); continue }
    }
    out.push(c)
  }
  void firmBatches
  if (unlocked) {
    const bb = branchBatch(s, reserve, bound)
    if (bb) out.push(bb)
  }
  return out
}

/** Aynı firmadan tek dokunuşta alınacak en iyi parti: nakitle ve rezervle sınırlı; sınır birimin KENDİ (marjinal) geri ödemesi. */
function firmBatch(s: GameState, def: ProducerDef, reserve: number, bound: number): { n: number; cost: number; gain: number } | null {
  const owned = s.producers[def.id] ?? 0
  const budget = s.money - reserve
  const left = Math.min(BATCH_MAX_UNITS, s.producerUnitsLeft(def.id))
  if (left < 1 || s.producerCostFor(def, owned, 1) > budget) return null
  let lo = 1
  let hi = left
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (s.producerCostFor(def, owned, mid) <= budget) lo = mid; else hi = mid - 1 }
  const nAfford = lo
  if (nAfford < 2) return null
  const marginal = (n: number): number => {
    const dg = s.producerIncomeBuyDelta(def, n) - s.producerIncomeBuyDelta(def, n - 1)
    const dc = s.producerCostFor(def, owned, n) - s.producerCostFor(def, owned, n - 1)
    return dg > 0 ? dc / dg : Infinity
  }
  lo = 1
  hi = nAfford
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (marginal(mid) <= bound) lo = mid; else hi = mid - 1 }
  const cap = BATCH_GAIN_SHARE * Math.max(1, s.incomePerDay())
  while (lo > 1 && s.producerIncomeBuyDelta(def, lo) > cap) lo--
  const gain = s.producerIncomeBuyDelta(def, lo)
  if (!(gain > 0)) return null
  return { n: lo, cost: s.producerCostFor(def, owned, lo), gain }
}

/** Aynı şehirde şimdi alınabilen, geri ödemesi sınır içindeki şube hamleleri tek dokunuşta (≥ 2 hamle ise parti). */
function branchBatch(s: GameState, reserve: number, bound: number): GrowthMove | null {
  const best = s.bestBranchMove(Infinity, true, 0)
  if (!best) return null
  const budget = s.money - reserve
  const list: { producerId: string; upgrade: boolean; cost: number; gain: number; payback: number }[] = []
  for (const pid of Object.keys(s.producers)) {
    const pv = s.branchPreview(pid, best.cityId)
    if ((pv.status !== 'open' && pv.status !== 'upgrade') || !(pv.gain > 0) || pv.payback > bound) continue
    list.push({ producerId: pid, upgrade: pv.status === 'upgrade', cost: pv.cost, gain: pv.gain, payback: pv.payback })
  }
  list.sort((a, b) => a.payback - b.payback)
  const pick: typeof list = []
  let cost = 0
  let gain = 0
  for (const m of list) {
    if (cost + m.cost > budget) continue
    pick.push(m); cost += m.cost; gain += m.gain
  }
  if (pick.length < 2) return null
  return {
    kind: 'branch', producerId: pick[0]!.producerId, cityId: best.cityId, level: 0, cost, gain, payback: cost / gain, affordable: true, etaDays: 0,
    batch: pick.map((m) => ({ producerId: m.producerId, upgrade: m.upgrade, quote: m.cost })),
  }
}

/** Karma havuzun tek en iyisi (Firmalar kartındaki `bestPurchaseMove` ile AYNI seçici). */
export function bestGrowthMove(s: GameState, reserve: number = urgentReserve(s)): GrowthMove | null {
  return pickBestMove(growthMoveCands(s, reserve), cashHorizonDays(s))
}

/**
 * ENG3-05: koç için rakip olayı seçimi. Olay yalnız (a) bir cevabı oyuncunun parasıyla ve rezervi
 * bozmadan karşılanabiliyorsa, (b) o cevap, cevapsız bırakmanın para zararından ucuzsa (veya ücretsiz
 * bir cevap bir itibar zararını önlüyorsa) önerilir. Olayın kalan süresi bir oyun gününden kısaysa
 * `expiresSoon` true (öncelik yükselir).
 */
function rivalEventPick(s: GameState, keepsReserve: (cost: number) => boolean): { event: NonNullable<GameState['activeRivalEvents']>[number]; expiresSoon: boolean } | null {
  const ev = s.activeRivalEvents?.[0]
  if (!ev) return null
  const ignore = s.rivalEventOutcome(ev.id, null)
  if (!ignore) return null
  const damageIgnored = ignore.moneyDamage > 0 || ignore.reputationDamage > 0
  if (!damageIgnored) return null
  let best: { total: number; cost: number; repDamage: number } | null = null
  for (const r of ev.responses) {
    if (r.cost > 0 && (!s.canAfford(r.cost) || !keepsReserve(r.cost))) continue
    const out = s.rivalEventOutcome(ev.id, r.id)
    if (!out) continue
    if (!best || out.totalMoney < best.total) best = { total: out.totalMoney, cost: r.cost, repDamage: out.reputationDamage }
  }
  if (!best) return null
  const cheaper = best.total <= ignore.moneyDamage
  const freeReputationSave = best.cost === 0 && ignore.reputationDamage > best.repDamage
  if (!cheaper && !freeReputationSave) return null
  const expiresSoon = (ev.expiresAtDay - gameDay(s.gameTimeMs)) <= 1
  return { event: ev, expiresSoon }
}

export function computeNextActions(s: GameState): NextAction[] {
  const out: NextAction[] = []
  const money = s.money
  const perDay = Math.max(0, s.incomePerDay())
  const career = s.career
  const hasJob = career.jobId != null && !career.isEntrepreneur
  const lock = s.firmsPurchaseLockStatus()
  const choreIds = hasJob ? remainingCareerActions(s) : []
  const free = choreIds.length
  const ownedFirms = PRODUCERS.filter((p) => (s.producers[p.id] ?? 0) > 0)

  // 1) İş seç. Firma satın alma kilidi hâlâ kapalıysa ilerlemenin anahtarı budur; kilit
  //    açıksa (ör. zengin oyuncu işten ayrıldı) yalnız düşük öncelikli bir hatırlatmadır.
  if (!lock.jobSelected) {
    const again = hasWorkedBefore(s)
    out.push(make({
      id: 'pick_job', priority: lock.locked ? 10 : 90, emoji: '💼',
      titleKey: again ? 'bal_nba_pick_job_again_t' : 'ref_dash_nba_pick_job_t', descKey: lock.locked ? (again ? 'bal_nba_pick_job_again_d' : 'ref_dash_nba_pick_job_d') : 'ref_dash_nba_pick_job_late_d',
      ctaKey: 'ref_dash_nba_cta_pick_job',
      target: tab('career', 'job'), ready: true,
    }))
  }

  // 2) Firma kilidi: kariyer aksiyonlarıyla aç — ana sayfadan tek dokunuş
  const pv = careerChorePreview(s)
  const choreParams = { free, stressFrom: Math.round(pv.stressFrom), stressTo: Math.round(pv.stressTo), penaltyPct: pv.penaltyTo > pv.penaltyFrom ? Math.round(pv.penaltyTo * 100) : 0 }
  if (lock.jobSelected && lock.locked) {
    const cur = Math.min(lock.actions, lock.actionsNeeded)
    if (free > 0) {
      out.push(make({
        id: 'career_unlock', priority: 20, emoji: '🔨',
        titleKey: 'ref_dash_nba_career_unlock_t', descKey: 'ref_dash_nba_career_unlock_d2', ctaKey: 'ref_dash_nba_cta_do_all',
        params: { cur, need: lock.actionsNeeded, wage: formatMoney(lock.incomeNeeded), ...choreParams }, money: { pay: pv.pay },
        target: { kind: 'careerAll' }, ready: true, inPlace: true,
        missing: { kind: 'progress', cur, need: lock.actionsNeeded },
      }))
    } else {
      const msToDay = MS_PER_GAME_DAY - (s.gameTimeMs % MS_PER_GAME_DAY)
      out.push(make({
        id: 'wait_day', priority: 95, emoji: '⏳',
        titleKey: 'ref_dash_nba_wait_day_t', descKey: 'ref_dash_nba_wait_day_d', ctaKey: 'ref_dash_nba_cta_open',
        params: { cur, need: lock.actionsNeeded },
        target: tab('career', 'job'), ready: false,
        missing: { kind: 'wait', seconds: Math.max(1, Math.ceil(msToDay / 1000)) },
      }))
    }
  }

  // 4) Hastalık / düşük sağlık + stres (acil işler; paraları rezerv sayılır)
  const dis = diseaseAction(s, perDay)
  if (dis) out.push(dis)
  const rest = restAction(s, perDay)
  if (rest) out.push(rest)
  let reserve = 0
  if (dis?.ready) reserve += dis.money.cost ?? 0
  if (rest?.ready) reserve += rest.money.cost ?? 0
  /** Harcama sonrası acil işlerin parası kalıyor mu? */
  const keepsReserve = (cost: number): boolean => money - cost >= reserve

  // 3) Rakip olayı / ittifak teklifi (ENG3-05). Olay yalnız cevabı karşılanabilir VE değerliyse önerilir;
  //    değerli bir alımın ARKASINDA durur, yalnız bir oyun gününden kısa sürede dolacaksa önde.
  const rivalsOpen = typeof s.rivalEventsUnlocked === 'function' ? s.rivalEventsUnlocked() : true
  const rivalPick = rivalsOpen ? rivalEventPick(s, keepsReserve) : null
  if (rivalPick) {
    out.push(make({
      id: 'rival_event', priority: rivalPick.expiresSoon ? 25 : 56, emoji: '⚔️',
      titleKey: 'ref_dash_nba_rival_t', descKey: 'ref_dash_nba_rival_d', ctaKey: 'ref_dash_nba_cta_open',
      params: { name: rivalPick.event.rivalName, headline: rivalPick.event.headline },
      target: tab('empire', 'rivals'), ready: true,
    }))
  } else if (rivalsOpen && s.pendingRivalOffer && Date.now() <= s.pendingRivalOffer.expiresAt) {
    // İttifak teklifi ücretsiz; yalnız son bir oyun gününde ise öne geçer.
    const soon = s.pendingRivalOffer.expiresAt - Date.now() <= MS_PER_GAME_DAY
    out.push(make({
      id: 'rival_offer', priority: soon ? 26 : 57, emoji: '🤝',
      titleKey: 'ref_dash_nba_rival_offer_t', descKey: 'ref_dash_nba_rival_offer_d', ctaKey: 'ref_dash_nba_cta_open',
      params: { name: s.pendingRivalOffer.rivalName },
      target: tab('empire', 'rivals'), ready: true,
    }))
  }

  // 5-6) Büyüme hamleleri: firma alımı / seviye / genel yükseltme / şube / yönetici TEK geri dönüş karşılaştırmasıyla
  //      (`growthMoveCands` + `pickBestMove`; Firmalar sayfasındaki "en iyi hamle" kartıyla aynı seçici). Sabit sıra yok:
  //      kartların sırası her türün en iyi hamlesinin geri dönüşüne göre belirlenir.
  const pool = growthMoveCands(s, reserve)
  const winner = pickBestMove(pool, cashHorizonDays(s))
  const firstFirm = ownedFirms.length === 0

  const growthCard = (m: GrowthMove, priority: number): NextAction => {
    const days = Math.max(1, Math.round(m.payback))
    const amounts = { cost: m.cost, income: m.gain }
    const def = PRODUCERS.find((p) => p.id === m.producerId)
    const name = def ? producerName(def) : m.producerId
    if (m.kind === 'manager') {
      const nm = NAMED_MANAGERS.find((x) => x.id === m.managerId)!
      return make({
        id: 'hire_manager', priority, emoji: nm.emoji,
        titleKey: 'ref_dash_nba_manager_t', descKey: 'ref_dash_nba_manager_d2', ctaKey: 'ref_dash_nba_cta_manager',
        params: { name, manager: managerDisplayName(nm), days },
        money: { cost: m.managerCost ?? m.cost, income: m.gain },
        // Firma ayrıntısında yönetici paneli açılır: ücretli işe alım orada onayla yapılır.
        target: tab('firms', `normal:manager:${m.producerId}`), ready: true,
      })
    }
    if (m.kind === 'upgrade') {
      const u = UPGRADES.find((x) => x.id === m.upgradeId)!
      return make({
        id: 'buy_upgrade', priority, emoji: '⬆️',
        titleKey: 'ref_dash_nba_buy_firm_t', descKey: 'ref_dash_nba_level_d', ctaKey: 'ref_dash_nba_cta_buy_now',
        params: { name: upgradeName(u), days }, money: amounts,
        target: { kind: 'upgrade', upgradeId: u.id }, ready: true, inPlace: true,
      })
    }
    if (m.kind === 'city') {
      const cid = m.cityId as CityId
      const meta = s.cityMetaOf(cid)
      return make({
        id: 'city', priority, emoji: meta.emoji,
        titleKey: 'ref_dash_nba_city_t', descKey: 'ref_dash_nba_city_d', ctaKey: 'bal_nba_cta_open_city',
        params: { name: cityLabel(cid) }, money: { cost: m.cost },
        target: { kind: 'unlockCity', cityId: cid, quote: m.cost }, ready: true, inPlace: true,
      })
    }
    if (m.kind === 'branch' && m.batch && m.batch.length >= 2) {
      return make({
        id: 'branch', priority, emoji: '🏙️',
        titleKey: 'bal_nba_branch_batch_t', descKey: 'bal_nba_branch_batch_d', ctaKey: 'bal_nba_cta_branch_batch',
        params: { city: cityLabel(m.cityId as CityId), n: m.batch.length, days }, money: amounts,
        target: { kind: 'branchBatch', cityId: m.cityId as CityId, moves: m.batch }, ready: true, inPlace: true,
      })
    }
    if (m.kind === 'branch') {
      return make({
        id: 'branch', priority, emoji: '🏙️',
        // Hamle şube AÇMA ya da şube YÜKSELTME olabilir: metin ve düğme gerçeği söyler.
        titleKey: m.branchUpgrade ? 'chk_a_nba_up_t' : 'city2_nba_branch_t', descKey: 'city2_nba_branch_d',
        ctaKey: m.branchUpgrade ? 'chk_a_cta_branch_up' : 'chk_a_cta_branch',
        params: { name, city: cityLabel(m.cityId as CityId), days, level: m.level }, money: amounts,
        // Tek dokunuşla açar/yükseltir (gösterilen bedel tahsil edilir); sayfa açmaz.
        target: { kind: 'branch', producerId: m.producerId, cityId: m.cityId as CityId, quote: m.cost, upgrade: !!m.branchUpgrade }, ready: true, inPlace: true,
      })
    }
    const emoji = def?.emoji ?? '🏢'
    if (firstFirm && m.kind === 'buy') {
      return make({
        id: 'first_firm', priority: 35, emoji,
        titleKey: 'ref_dash_nba_first_firm_t', descKey: 'ref_dash_nba_first_firm_d', ctaKey: 'ref_dash_nba_cta_buy_now',
        params: { name }, money: amounts, target: { kind: 'buy', producerId: m.producerId }, ready: true, inPlace: true,
      })
    }
    if (m.kind === 'buy' && (m.units ?? 1) > 1) {
      return make({
        id: 'buy_firm', priority, emoji,
        titleKey: 'bal_nba_buy_batch_t', descKey: 'bal_nba_buy_batch_d', ctaKey: 'bal_nba_cta_buy_batch',
        params: { name, n: m.units as number, days }, money: amounts, target: { kind: 'buy', producerId: m.producerId, count: m.units as number }, ready: true, inPlace: true,
      })
    }
    if (m.kind === 'buy') {
      return make({
        id: 'buy_firm', priority, emoji,
        titleKey: 'ref_dash_nba_buy_firm_t', descKey: 'ref_dash_nba_buy_firm_d', ctaKey: 'ref_dash_nba_cta_buy_now',
        params: { name, days }, money: amounts, target: { kind: 'buy', producerId: m.producerId }, ready: true, inPlace: true,
      })
    }
    return make({
      id: 'level_firm', priority, emoji: '⬆️',
      titleKey: 'ref_dash_nba_level_t', descKey: 'ref_dash_nba_level_d', ctaKey: 'ref_dash_nba_cta_level_now',
      params: { name, days }, money: amounts, target: { kind: 'level', producerId: m.producerId }, ready: true, inPlace: true,
    })
  }

  if (winner && winner.affordable) {
    // Her türün şimdi alınabilir en iyi hamlesi; geri dönüşü kısa olan önce (kazanan = ilk).
    const bestOfKind = new Map<string, GrowthMove>()
    for (const c of pool) {
      if (!c.affordable) continue
      const k = c.kind === 'buy' || c.kind === 'level' ? 'firm' : c.kind
      const cur = bestOfKind.get(k)
      if (c === winner || (cur !== winner && (!cur || c.payback < cur.payback))) bestOfKind.set(k, c)
    }
    const ranked = [...bestOfKind.values()].sort((a, b) => (a === winner ? -1 : b === winner ? 1 : a.payback - b.payback))
    ranked.forEach((m, i) => out.push(growthCard(m, GROWTH_PRIORITY_BASE + i)))
  } else if (winner) {
    // Hiçbir şey alınamıyorsa (ya da çok daha iyi bir hedef yakınsa): en iyi hedef için biriktir.
    const def = PRODUCERS.find((p) => p.id === winner.producerId)
    const nm = winner.kind === 'upgrade' ? upgradeName(UPGRADES.find((x) => x.id === winner.upgradeId)!) : def ? producerName(def) : winner.producerId
    if (winner.kind === 'manager') {
      // yönetici hedefi olmaz (yalnız alınabilirler aday)
    } else if (firstFirm && winner.kind === 'buy') {
      out.push(make({
        id: 'first_firm', priority: 80, emoji: def?.emoji ?? '🏢',
        titleKey: 'ref_dash_nba_save_firm_t', descKey: 'ref_dash_nba_save_firm_d', ctaKey: 'ref_dash_nba_cta_open',
        params: { name: nm }, money: { cost: winner.cost, income: winner.gain },
        target: tab('firms', `normal:focus:${winner.producerId}`), ready: false,
        missing: moneyMissing(winner.cost, money, perDay),
      }))
    } else if (ownedFirms.length > 0) {
      out.push(make({
        id: 'save_firm', priority: 80, emoji: winner.kind === 'upgrade' ? '⬆️' : winner.kind === 'branch' ? '🏙️' : (def?.emoji ?? '🏢'),
        titleKey: 'ref_dash_nba_save_firm_t', descKey: 'ref_dash_nba_save_firm_d', ctaKey: 'ref_dash_nba_cta_open',
        params: { name: winner.kind === 'branch' ? `${cityLabel(winner.cityId as CityId)} · ${nm}` : nm }, money: { cost: winner.cost, income: winner.gain },
        target: winner.kind === 'upgrade' ? tab('empire', 'manage') : winner.kind === 'branch' ? tab('empire', `city:${winner.cityId}`) : tab('firms', `normal:focus:${winner.producerId}`),
        ready: false,
        missing: moneyMissing(winner.cost, money, perDay),
      }))
    }
  }

  // 6b) Halka arz turu: ücretsiz, hiçbir şeyi sıfırlamaz ve her zaman kazandırır → hazırsa hemen öner.
  const ipo = s.ipoAdvice()
  if (ipo.ready) {
    out.push(make({
      id: 'ipo_round', priority: 32, emoji: '📈',
      titleKey: 'ipo2_nba_t', descKey: 'ipo2_nba_d', ctaKey: 'ref_dash_nba_cta_open',
      params: { n: ipo.round, pts: ipo.pointsToEarn },
      target: tab('market', 'ins'), ready: true,
    }))
  }

  // 7) Ödüller: günlük görev ödülleri + günün bonusu + ödül merkezi → TEK satır, yerinde "hepsini al"
  const plan = s.dailyPlan
  const readyTasks = readyDailyTaskIds(s)
  let dailyMoney = readyTasks.reduce((a, id) => a + (TASK_DEFS.find((d) => d.id === id)?.reward ?? 0), 0)
  let bonusN = 0
  if (plan && plan.taskIds.length === 4 && !plan.completionBonusClaimed
    && plan.taskIds.every((i) => plan.claimed.includes(i) || readyTasks.includes(i))) {
    bonusN = 1
    dailyMoney += dailyCompletionBonusAmount(plan.taskIds)
  }
  const hubN = claimableRewards(s)
  // H1-16/H2-13: başlıktaki sayı, rozet/dikkat listesinin CLAIM toplamıyla AYNI (tek tanım); eski formül yedek.
  const attnClaims = typeof s.attentionItems === 'function' ? s.attentionItems().filter((i) => i.kind.startsWith('reward_') && i.kind !== 'reward_bankruptcy').length : 0
  const claimN = Math.max(attnClaims, readyTasks.length + bonusN + hubN)
  if (claimN > 0) {
    const onlyOneTask = claimN === 1 && readyTasks.length === 1
    out.push(make({
      id: 'claim_all', priority: 38, emoji: '🎁',
      titleKey: onlyOneTask ? 'ref_dash_nba_claim_t' : 'ref_dash_nba_claim_all_t',
      descKey: onlyOneTask ? 'ref_dash_nba_claim_d' : 'ref_dash_nba_claim_all_d',
      ctaKey: 'ref_dash_nba_cta_claim_all',
      params: onlyOneTask
        ? { task: taskLabel(TASK_DEFS.find((d) => d.id === readyTasks[0])!) }
        : { n: claimN },
      money: { reward: dailyMoney },
      target: { kind: 'claimAll' }, ready: true, inPlace: true,
    }))
  }

  // 9) Borç — yalnız tamamını ödedikten sonra da elde pay kalıyorsa (nakdi sıfırlayıp oyuncuyu çaresiz bırakma).
  const loan = s.bank?.loan ?? 0
  if (loan > 0 && money >= loan * 1.2 && keepsReserve(loan)) {
    out.push(make({
      id: 'repay_debt', priority: 60, emoji: '💳',
      titleKey: 'ref_dash_nba_debt_t', descKey: 'ref_dash_nba_debt_d', ctaKey: 'ref_dash_nba_cta_open',
      money: { debt: loan },
      target: tab('market', 'bank'), ready: true,
    }))
  }

  // 10) Kariyer aksiyonları (kilit açıldıktan sonra): TEK satır, ana sayfadan tek dokunuşla "kalanları yap".
  //     Her oyun günü yenilendiği için ilerleme getiren alım/seviye/yönetici önerilerinin ARKASINDA (birincil değil), ama
  //     departman/şehir gibi seyrek işlerin ÖNÜNDE: ilk üç satırda kalır ki her gün tek dokunuşla yapılabilsin.
  if (hasJob && !lock.locked && free > 0) {
    out.push(make({
      id: 'career_actions', priority: 58, emoji: '🔨',
      titleKey: 'ref_dash_nba_career_go_t', descKey: 'ref_dash_nba_career_go_d3', ctaKey: 'ref_dash_nba_cta_do_all',
      params: { ...choreParams }, money: { pay: pv.pay },
      target: { kind: 'careerAll' }, ready: true, inPlace: true,
    }))
  }

  // 11) Departman
  const dept = DEPARTMENTS
    .filter((d) => s.isDepartmentUnlocked(d.id) && (s.departments[d.id] ?? 0) < DEPARTMENT_MAX_LEVEL && ownedFirms.length > 0)
    .map((d) => ({ d, cost: s.departmentUpgradeCostFor(d.id) }))
    .filter((e) => isFinite(e.cost))
    .sort((a, b) => a.cost - b.cost)[0]
  if (dept) {
    const ok = money >= dept.cost && keepsReserve(dept.cost)
    if (ok) {
      out.push(make({
        id: 'department', priority: 65, emoji: dept.d.emoji,
        titleKey: 'ref_dash_nba_dept_t', descKey: 'ref_dash_nba_dept_d', ctaKey: 'ref_dash_nba_cta_open',
        params: { name: departmentName(dept.d), level: (s.departments[dept.d.id] ?? 0) + 1 },
        money: { cost: dept.cost },
        target: tab('empire', 'manage'), ready: true,
      }))
    }
  }

  // 12) Şehir haritası (v5): şube hamleleri artık karma karşılaştırmanın (5-6) parçası. Haritanın "sıradaki adımı"
  //     şube gerektiriyorsa YALNIZ hedef şehirde şimdi alınabilen bir şube varsa önerilir ve tek dokunuşla açılır
  //     (alınamayan adım kartı oyalamaz: eskiden "1 şube daha aç" kartı 18 dakika alınamayan bir işte takılıyordu).
  const cityStep = ownedFirms.length > 0 ? s.cityNextStep() : null
  if (cityStep && cityStep.kind === 'branches') {
    let pick: { pid: string; cost: number; gain: number } | null = null
    for (const pid of Object.keys(s.producers)) {
      const pv = s.branchPreview(pid, cityStep.cityId)
      if (pv.status !== 'open' || !(pv.gain > 0) || money < pv.cost || !keepsReserve(pv.cost)) continue
      if (!pick || pv.cost / pv.gain < pick.cost / pick.gain) pick = { pid, cost: pv.cost, gain: pv.gain }
    }
    if (pick) {
      const bdef = PRODUCERS.find((p) => p.id === pick!.pid)
      out.push(make({
        id: 'city_step', priority: 62, emoji: '🗺️',
        titleKey: 'city2_nba_step_t', descKey: 'city2_nba_step_d', ctaKey: 'chk_a_cta_branch',
        params: { city: cityLabel(cityStep.cityId), n: cityStep.n, pct: cityStep.pct, target: cityStep.targetPct, name: bdef ? producerName(bdef) : pick.pid },
        money: { cost: pick.cost, income: pick.gain },
        target: { kind: 'branch', producerId: pick.pid, cityId: cityStep.cityId, quote: pick.cost, upgrade: false }, ready: true, inPlace: true,
      }))
    }
  }
  const nextCity = s.nextCityToUnlock()
  if (nextCity && ownedFirms.length > 0) {
    const st = s.cityUnlockStatus(nextCity.id, money)
    const cityCost = st.cost
    const gatesOk = st.reqs.every((r) => r.kind === 'money' || r.ok)
    // Alınabilir şehir açma artık karma karşılaştırmanın (5-6) parçası; burada yalnız "biriktir" hedefi kalır.
    if (st.ok && keepsReserve(cityCost)) {
      // karşılaştırmada değerlendirildi
    } else if (gatesOk && money >= cityCost * 0.25) {
      out.push(make({
        id: 'save_city', priority: 84, emoji: nextCity.emoji,
        titleKey: 'ref_dash_nba_save_city_t', descKey: 'ref_dash_nba_save_city_d', ctaKey: 'ref_dash_nba_cta_open',
        params: { name: cityLabel(nextCity.id) }, money: { cost: cityCost },
        target: tab('empire', 'city'), ready: false,
        missing: moneyMissing(cityCost, money, perDay),
      }))
    }
  }

  // Yedek: hiçbir şey yoksa yine de yönlendir (kart asla ölü kalmaz)
  if (out.length === 0) {
    out.push(make({
      id: 'explore', priority: 99, emoji: '🧭',
      titleKey: 'ref_dash_nba_explore_t', descKey: 'ref_dash_nba_explore_d', ctaKey: 'ref_dash_nba_cta_open',
      target: ownedFirms.length > 0 ? tab('market', 'stocks') : tab('firms', 'normal'), ready: true,
    }))
  }

  // Yapılabilir olanlar önce (öncelik sırasıyla), sonra bekleyen "biriktir" hedefleri.
  out.sort((a, b) => (a.ready === b.ready ? 0 : a.ready ? -1 : 1) || a.priority - b.priority)
  // ENG3-05: tamamlanamayan bir eylem hiçbir zaman en üstte olmasın; hepsi bekliyorsa önce
  // yapılabilir bir gezinme satırı (firmalar) gelir, bekleyen hedef ikinci sırada kalır.
  if (out.length > 0 && !out[0]!.ready) {
    out.unshift(make({
      id: 'explore', priority: 99, emoji: '🧭',
      titleKey: 'ref_dash_nba_explore_t', descKey: 'ref_dash_nba_explore_d', ctaKey: 'ref_dash_nba_cta_open',
      target: tab('firms', 'normal'), ready: true,
    }))
  }
  return out.slice(0, MAX_LIST)
}
