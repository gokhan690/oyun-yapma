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
import { formatMoney, PRODUCERS, isProducerUnlocked, producerName, type ProducerDef } from './Economy'
import { BINDABLE_CAREER_ACTION_IDS, careerActionPreview, careerStressPenalty } from './Career'
import { gameDay, MS_PER_GAME_DAY } from './GameClock'
import { FIRM_MAX_LEVEL } from './FirmLevels'
import { cityLabel } from './ExpansionMap'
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
  | { kind: 'careerAll' }
  | { kind: 'claimAll' }
  | { kind: 'buy'; producerId: string }
  | { kind: 'level'; producerId: string }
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

/**
 * Koç kartı VE Firmalar sayfasının "en iyi hamle" kartı bunu okur (başka hesap yok).
 * Aday = normal firmalardan (+1 alım) ve sahip olunanların seviye yükseltmesi. Alınabilir aday varsa en kısa geri dönüş;
 * eldeki alım belirgin kötüyse (12+ gün) ve çok daha iyi bir hedef ≤6 gün uzaktaysa kötü alımı önermek yerine biriktirt.
 * Alınamıyorsa hedef = bekleme + geri dönüş toplamı en küçük aday. Salt-okunur.
 */
export function bestPurchaseMove(s: GameState, reserve: number = urgentReserve(s)): BestMove | null {
  if (!s.firmsPurchaseUnlocked()) return null
  const money = s.money
  const perDay = Math.max(0, s.incomePerDay())
  const cands: BestMove[] = []
  const consider = (kind: 'buy' | 'level', def: ProducerDef, cost: number, gain: number, level: number) => {
    if (!(gain > 0) || !(cost > 0) || !isFinite(cost)) return
    const affordable = money >= cost && money - cost >= reserve
    cands.push({
      kind, producerId: def.id, cost, gain, payback: cost / gain, affordable,
      etaDays: affordable ? 0 : etaDays(Math.max(0, cost + reserve - money), perDay), level,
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
  if (cands.length === 0) return null
  const byPayback = (a: BestMove, b: BestMove) => a.payback - b.payback
  let bestAff: BestMove | undefined = cands.filter((c) => c.affordable).sort(byPayback)[0]
  const bestTarget = [...cands].sort(byPayback)[0]!
  if (bestAff && (bestTarget.producerId !== bestAff.producerId || bestTarget.kind !== bestAff.kind)
    && bestAff.payback > 12 && bestTarget.payback < bestAff.payback * 0.75
    && bestTarget.etaDays != null && bestTarget.etaDays <= 6) {
    bestAff = undefined
  }
  if (bestAff) return bestAff
  const goals = cands.filter((c) => !c.affordable)
  const finite = goals.filter((c) => c.etaDays != null)
  if (finite.length > 0) return [...finite].sort((a, b) => ((a.etaDays ?? 0) + a.payback) - ((b.etaDays ?? 0) + b.payback))[0]!
  return [...goals].sort((a, b) => a.cost - b.cost)[0] ?? null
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

function moveName(m: BestMove): string {
  const def = PRODUCERS.find((p) => p.id === m.producerId)
  return def ? producerName(def) : m.producerId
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
    out.push(make({
      id: 'pick_job', priority: lock.locked ? 10 : 90, emoji: '💼',
      titleKey: 'ref_dash_nba_pick_job_t', descKey: lock.locked ? 'ref_dash_nba_pick_job_d' : 'ref_dash_nba_pick_job_late_d',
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

  // 5-6) Alım / seviye: TEK hesap (Firmalar sayfasındaki "en iyi hamle" kartıyla aynı)
  const best = bestPurchaseMove(s, reserve)

  // Yönetici: yalnız CANLI arayüzün yapabildiği şey — Firma ayrıntısı > Yönetici Seç ile ATANAN isimli yönetici.
  // Fiyat/etki motorun managerHireStatus önizlemesinden: "yönetici yokmuş gibi" taban ile düzeltilmiş net katkı.
  interface MgrOpt { p: ProducerDef; mgr: NamedManagerId; cost: number; net: number; payback: number }
  let bestMgr: MgrOpt | undefined
  if (ownedFirms.length > 0 && typeof s.firmAssignedManager === 'function' && typeof s.managerHireStatus === 'function') {
    // H2-15: boşta (işe alınmış, görevsiz) menajer varken yeni ücretli menajer önerilmez — önce o atanır.
    const idleHired = typeof s.managerTotals === 'function' ? s.managerTotals().idle > 0 : false
    for (const p of ownedFirms) {
      if (s.firmAssignedManager(p.id)) continue
      for (const m of NAMED_MANAGERS) {
        if (m.role !== 'economic') continue
        if (idleHired && !s.isNamedManagerHired(m.id)) continue
        const st = s.managerHireStatus(p.id, m.id)
        const outlay = st.hireCost + st.reassignFee
        if (!st.canAssign || !(st.netDailyDelta > 0) || !keepsReserve(outlay)) continue
        const payback = outlay > 0 ? outlay / st.netDailyDelta : 0
        if (payback > LONG_TERM_PAYBACK_DAYS) continue // çok uzun geri dönüş: önerme
        if (!bestMgr || payback < bestMgr.payback) bestMgr = { p, mgr: m.id, cost: st.hireCost, net: st.netDailyDelta, payback }
      }
    }
  }

  const buyDays = best?.affordable ? best.payback : Infinity
  const mgrDays = bestMgr ? bestMgr.payback : Infinity
  const bestDays = Math.min(buyDays, mgrDays)

  if (bestMgr) {
    const m = NAMED_MANAGERS.find((x) => x.id === bestMgr!.mgr)!
    out.push(make({
      id: 'hire_manager', priority: mgrDays <= bestDays ? 48 : 54, emoji: m.emoji,
      titleKey: 'ref_dash_nba_manager_t', descKey: 'ref_dash_nba_manager_d2', ctaKey: 'ref_dash_nba_cta_manager',
      params: { name: producerName(bestMgr.p), manager: managerDisplayName(m), days: Math.max(1, Math.round(bestMgr.payback)) },
      money: { cost: bestMgr.cost, income: bestMgr.net },
      // Firma ayrıntısında yönetici paneli açılır: ücretli işe alım orada onayla yapılır.
      target: tab('firms', `normal:manager:${bestMgr.p.id}`), ready: true,
    }))
  }

  if (best) {
    const name = moveName(best)
    if (ownedFirms.length === 0 && best.kind === 'buy') {
      // İlk firma
      out.push(make({
        id: 'first_firm', priority: best.affordable ? 35 : 80, emoji: PRODUCERS.find((p) => p.id === best.producerId)?.emoji ?? '🏢',
        titleKey: best.affordable ? 'ref_dash_nba_first_firm_t' : 'ref_dash_nba_save_firm_t',
        descKey: best.affordable ? 'ref_dash_nba_first_firm_d' : 'ref_dash_nba_save_firm_d',
        ctaKey: best.affordable ? 'ref_dash_nba_cta_buy_now' : 'ref_dash_nba_cta_open',
        params: { name }, money: { cost: best.cost, income: best.gain },
        target: best.affordable ? { kind: 'buy', producerId: best.producerId } : tab('firms', `normal:focus:${best.producerId}`),
        ready: best.affordable, inPlace: best.affordable,
        missing: best.affordable ? undefined : moneyMissing(best.cost, money, perDay),
      }))
    } else if (best.affordable && best.kind === 'buy') {
      out.push(make({
        id: 'buy_firm', priority: buyDays <= bestDays ? 50 : 53, emoji: PRODUCERS.find((p) => p.id === best.producerId)?.emoji ?? '🏢',
        titleKey: 'ref_dash_nba_buy_firm_t', descKey: 'ref_dash_nba_buy_firm_d', ctaKey: 'ref_dash_nba_cta_buy_now',
        params: { name, days: Math.max(1, Math.round(best.payback)) },
        money: { cost: best.cost, income: best.gain },
        target: { kind: 'buy', producerId: best.producerId }, ready: true, inPlace: true,
      }))
    } else if (best.affordable) {
      out.push(make({
        id: 'level_firm', priority: buyDays <= bestDays ? 50 : 53, emoji: '⬆️',
        titleKey: 'ref_dash_nba_level_t', descKey: 'ref_dash_nba_level_d', ctaKey: 'ref_dash_nba_cta_level_now',
        params: { name, days: Math.max(1, Math.round(best.payback)) },
        money: { cost: best.cost, income: best.gain },
        target: { kind: 'level', producerId: best.producerId }, ready: true, inPlace: true,
      }))
    } else if (ownedFirms.length > 0) {
      // Hiçbir şey alınamıyorsa: en iyi hedef için biriktir (satıra dokununca o firmanın satırına gider)
      const def = PRODUCERS.find((p) => p.id === best.producerId)
      out.push(make({
        id: 'save_firm', priority: 80, emoji: def?.emoji ?? '🏢',
        titleKey: 'ref_dash_nba_save_firm_t', descKey: 'ref_dash_nba_save_firm_d', ctaKey: 'ref_dash_nba_cta_open',
        params: { name }, money: { cost: best.cost, income: best.gain },
        target: tab('firms', `normal:focus:${best.producerId}`), ready: false,
        missing: moneyMissing(best.cost, money, perDay),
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

  // 12) Şehir haritası (v5): şube önerisi (geri ödemesi en iyi firma hamlesinden iyiyse) + yeni şehir
  const branchMove = ownedFirms.length > 0 ? s.bestBranchMove() : null
  if (branchMove && keepsReserve(branchMove.cost) && (!best || branchMove.payback < best.payback * 0.9)) {
    const bdef = PRODUCERS.find((p) => p.id === branchMove.producerId)
    out.push(make({
      id: 'branch', priority: 49, emoji: '🏙️',
      // Hamle şube AÇMA ya da şube YÜKSELTME olabilir: metin ve düğme gerçeği söyler.
      titleKey: branchMove.status === 'upgrade' ? 'chk_a_nba_up_t' : 'city2_nba_branch_t', descKey: 'city2_nba_branch_d',
      ctaKey: branchMove.status === 'upgrade' ? 'chk_a_cta_branch_up' : 'chk_a_cta_branch',
      params: { name: bdef ? producerName(bdef) : branchMove.producerId, city: cityLabel(branchMove.cityId), days: Math.max(1, Math.round(branchMove.payback)), level: branchMove.toLevel },
      money: { cost: branchMove.cost, income: branchMove.gain },
      // Tek dokunuşla açar/yükseltir (gösterilen bedel tahsil edilir); sayfa açmaz.
      target: { kind: 'branch', producerId: branchMove.producerId, cityId: branchMove.cityId, quote: branchMove.cost, upgrade: branchMove.status === 'upgrade' }, ready: true, inPlace: true,
    }))
  }
  // Haritanın "sıradaki adımı" şube gerektiriyorsa tek satırda göster (hedef şehir ayrıntısı açılır).
  const cityStep = ownedFirms.length > 0 ? s.cityNextStep() : null
  if (cityStep && cityStep.kind === 'branches') {
    out.push(make({
      id: 'city_step', priority: 62, emoji: '🗺️',
      titleKey: 'city2_nba_step_t', descKey: 'city2_nba_step_d', ctaKey: 'ref_dash_nba_cta_open',
      params: { city: cityLabel(cityStep.cityId), n: cityStep.n, pct: cityStep.pct, target: cityStep.targetPct },
      target: tab('empire', `city:${cityStep.cityId}`), ready: true,
    }))
  }
  const nextCity = s.nextCityToUnlock()
  if (nextCity && ownedFirms.length > 0) {
    const st = s.cityUnlockStatus(nextCity.id, money)
    const cityCost = st.cost
    const gatesOk = st.reqs.every((r) => r.kind === 'money' || r.ok)
    if (st.ok && keepsReserve(cityCost)) {
      out.push(make({
        id: 'city', priority: 66, emoji: nextCity.emoji,
        titleKey: 'ref_dash_nba_city_t', descKey: 'ref_dash_nba_city_d', ctaKey: 'ref_dash_nba_cta_open',
        params: { name: cityLabel(nextCity.id) }, money: { cost: cityCost },
        target: { kind: 'openCity' }, ready: true,
      }))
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
