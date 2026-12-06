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
 */
import type { GameState } from './GameState'
import type { Translations } from '../i18n/keys'
import { PRODUCERS, isProducerUnlocked, producerName, type ProducerDef } from './Economy'
import { BINDABLE_CAREER_ACTION_IDS } from './Career'
import { gameDay, MS_PER_GAME_DAY } from './GameClock'
import { FIRM_MAX_LEVEL, firmLevelIncomeMult } from './FirmLevels'
import { EXPANSION_CITIES, canUnlockCity, cityLabel } from './ExpansionMap'
import { DEPARTMENTS, DEPARTMENT_MAX_LEVEL, departmentName } from './EmpireDepartments'
import { WELLBEING_ACTIVITIES } from './Lifestyle'
import { DISEASES } from './Diseases'
import { TASK_DEFS, TASK_SEQUENTIAL_DEPS, taskLabel, dailyCompletionBonusAmount } from './DailyPlan'
import { hasManager } from './Managers'

type TabId = 'home' | 'career' | 'firms' | 'market' | 'empire' | 'life'
type K = keyof Translations

/** Önerinin götürdüğü yer. UI: tab → onNavigate/ref-nav; newFirm/openCity → hızlı callback'ler. */
export type NbaTarget =
  | { kind: 'tab'; tab: TabId }
  | { kind: 'newFirm' }
  | { kind: 'openCity' }
  | { kind: 'claimDaily'; taskId: string }
  | { kind: 'claimDailyBonus' }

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
}

const MAX_LIST = 6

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

function unlockedProducers(s: GameState): ProducerDef[] {
  return PRODUCERS.filter((p) => isProducerUnlocked(p, s.totalEarned, s.forcedUnlocks, s.ipoCount))
}

function freeCareerActions(s: GameState): number {
  const c = s.career
  const today = gameDay(s.gameTimeMs)
  const used = c.lastActionDay === today ? c.actionsUsedToday : []
  return BINDABLE_CAREER_ACTION_IDS.filter((id) => !used.includes(id)).length
}

export function computeNextActions(s: GameState): NextAction[] {
  const out: NextAction[] = []
  const money = s.money
  const perDay = Math.max(0, s.incomePerDay())
  const career = s.career
  const hasJob = career.jobId != null && !career.isEntrepreneur
  const lock = s.firmsPurchaseLockStatus()
  const free = hasJob ? freeCareerActions(s) : 0
  const ownedFirms = PRODUCERS.filter((p) => (s.producers[p.id] ?? 0) > 0)

  // 1) İş seç
  if (!lock.jobSelected) {
    out.push(make({
      id: 'pick_job', priority: 10, emoji: '💼',
      titleKey: 'ref_dash_nba_pick_job_t', descKey: 'ref_dash_nba_pick_job_d', ctaKey: 'ref_dash_nba_cta_pick_job',
      target: { kind: 'tab', tab: 'career' }, ready: true,
    }))
  }

  // 2) Firma kilidi: kariyer aksiyonlarıyla aç
  if (lock.jobSelected && lock.locked) {
    const cur = Math.min(lock.actions, lock.actionsNeeded)
    if (free > 0) {
      out.push(make({
        id: 'career_unlock', priority: 20, emoji: '🔨',
        titleKey: 'ref_dash_nba_career_unlock_t', descKey: 'ref_dash_nba_career_unlock_d', ctaKey: 'ref_dash_nba_cta_career',
        params: { cur, need: lock.actionsNeeded, free },
        target: { kind: 'tab', tab: 'career' }, ready: true,
        missing: { kind: 'progress', cur, need: lock.actionsNeeded },
      }))
    } else {
      const msToDay = MS_PER_GAME_DAY - (s.gameTimeMs % MS_PER_GAME_DAY)
      out.push(make({
        id: 'wait_day', priority: 95, emoji: '⏳',
        titleKey: 'ref_dash_nba_wait_day_t', descKey: 'ref_dash_nba_wait_day_d', ctaKey: 'ref_dash_nba_cta_open',
        params: { cur, need: lock.actionsNeeded },
        target: { kind: 'tab', tab: 'career' }, ready: false,
        missing: { kind: 'wait', seconds: Math.max(1, Math.ceil(msToDay / 1000)) },
      }))
    }
  }

  // 3) Rakip olayı / ittifak teklifi
  const rivalEvent = s.activeRivalEvents?.[0]
  if (rivalEvent) {
    out.push(make({
      id: 'rival_event', priority: 25, emoji: '⚔️',
      titleKey: 'ref_dash_nba_rival_t', descKey: 'ref_dash_nba_rival_d', ctaKey: 'ref_dash_nba_cta_open',
      params: { name: rivalEvent.rivalName, headline: rivalEvent.headline },
      target: { kind: 'tab', tab: 'empire' }, ready: true,
    }))
  } else if (s.pendingRivalOffer && Date.now() <= s.pendingRivalOffer.expiresAt) {
    out.push(make({
      id: 'rival_offer', priority: 26, emoji: '🤝',
      titleKey: 'ref_dash_nba_rival_offer_t', descKey: 'ref_dash_nba_rival_offer_d', ctaKey: 'ref_dash_nba_cta_open',
      params: { name: s.pendingRivalOffer.rivalName },
      target: { kind: 'tab', tab: 'empire' }, ready: true,
    }))
  }

  // 4) Hastalık / düşük sağlık
  const disease = (s.diseases ?? [])[0]
  if (disease) {
    const def = DISEASES.find((d) => d.id === disease.id)
    if (def) {
      const ok = money >= def.treatCost
      out.push(make({
        id: 'treat_disease', priority: ok ? 30 : 82, emoji: def.emoji,
        titleKey: 'ref_dash_nba_treat_t', descKey: 'ref_dash_nba_treat_d', ctaKey: 'ref_dash_nba_cta_open',
        params: { name: def.name }, money: { cost: def.treatCost },
        target: { kind: 'tab', tab: 'life' }, ready: ok,
        missing: ok ? undefined : moneyMissing(def.treatCost, money, perDay),
      }))
    }
  }

  // 5) İlk firma
  const unlocked = unlockedProducers(s)
  const buyable = lock.locked ? [] : unlocked
  const evalBuy = buyable.map((p) => {
    const owned = s.producers[p.id] ?? 0
    const cost = s.producerCostFor(p, owned, 1)
    const delta = Math.max(0, s.producerIncomeBuyDelta(p, 1))
    return { p, cost, delta, payback: delta > 0 ? cost / delta : Infinity }
  })
  const affordable = evalBuy.filter((e) => e.cost <= money && !(p0(e.p, s)))
  function p0(def: ProducerDef, st: GameState): boolean {
    // Siyasi işletme itibar kilidi — alımı engelleyen durumları öneriye sokma.
    return def.category === 'politics' && (st.producers[def.id] ?? 0) === 0 && st.reputation < 30
  }

  if (ownedFirms.length === 0 && !lock.locked && evalBuy.length > 0) {
    const cheapest = [...evalBuy].filter((e) => !p0(e.p, s)).sort((a, b) => a.cost - b.cost)[0]
    if (cheapest) {
      const ok = cheapest.cost <= money
      out.push(make({
        id: 'first_firm', priority: ok ? 35 : 80, emoji: cheapest.p.emoji,
        titleKey: ok ? 'ref_dash_nba_first_firm_t' : 'ref_dash_nba_save_firm_t',
        descKey: ok ? 'ref_dash_nba_first_firm_d' : 'ref_dash_nba_save_firm_d',
        ctaKey: ok ? 'ref_dash_nba_cta_buy' : 'ref_dash_nba_cta_open',
        params: { name: producerName(cheapest.p) }, money: { cost: cheapest.cost, income: cheapest.delta },
        target: ok ? { kind: 'newFirm' } : { kind: 'tab', tab: 'firms' }, ready: ok,
        missing: ok ? undefined : moneyMissing(cheapest.cost, money, perDay),
      }))
    }
  }

  // 6) En hızlı geri dönen alım / seviye yükseltme (firma sahibi oyuncu)
  if (ownedFirms.length > 0) {
    const bestBuy = affordable.filter((e) => e.delta > 0).sort((a, b) => a.payback - b.payback)[0]
    interface LevelOpt { p: ProducerDef; cost: number; gain: number; payback: number }
    const levelOpts: LevelOpt[] = []
    for (const p of ownedFirms) {
      const lv = s.producerLevel(p.id)
      if (lv >= FIRM_MAX_LEVEL) continue
      const cost = s.firmLevelUpCostFor(p)
      if (!isFinite(cost) || cost <= 0) continue
      const cur = s.producerIncome(p)
      const gain = cur * (firmLevelIncomeMult(lv + 1) / firmLevelIncomeMult(lv) - 1)
      levelOpts.push({ p, cost, gain, payback: gain > 0 ? cost / gain : Infinity })
    }
    const bestLevel = levelOpts.filter((o) => o.cost <= money && o.gain > 0).sort((a, b) => a.payback - b.payback)[0]

    const buyDays = bestBuy ? bestBuy.payback : Infinity
    const lvlDays = bestLevel ? bestLevel.payback : Infinity
    if (bestBuy && buyDays <= lvlDays) {
      out.push(make({
        id: 'buy_firm', priority: 50, emoji: bestBuy.p.emoji,
        titleKey: 'ref_dash_nba_buy_firm_t', descKey: 'ref_dash_nba_buy_firm_d', ctaKey: 'ref_dash_nba_cta_buy',
        params: { name: producerName(bestBuy.p), days: Math.max(1, Math.round(bestBuy.payback)) },
        money: { cost: bestBuy.cost, income: bestBuy.delta },
        target: { kind: 'newFirm' }, ready: true,
      }))
    } else if (bestLevel) {
      out.push(make({
        id: 'level_firm', priority: 50, emoji: '⬆️',
        titleKey: 'ref_dash_nba_level_t', descKey: 'ref_dash_nba_level_d', ctaKey: 'ref_dash_nba_cta_buy',
        params: { name: producerName(bestLevel.p), days: Math.max(1, Math.round(bestLevel.payback)) },
        money: { cost: bestLevel.cost, income: bestLevel.gain },
        target: { kind: 'tab', tab: 'firms' }, ready: true,
      }))
    }

    // Yönetici
    const mgr = ownedFirms
      .filter((p) => !hasManager(s.managers, p.id))
      .map((p) => ({ p, cost: s.managerCostFor(p) }))
      .filter((e) => e.cost <= money && isFinite(e.cost))
      .sort((a, b) => a.cost - b.cost)[0]
    if (mgr) {
      out.push(make({
        id: 'hire_manager', priority: 45, emoji: '🧑‍✈️',
        titleKey: 'ref_dash_nba_manager_t', descKey: 'ref_dash_nba_manager_d', ctaKey: 'ref_dash_nba_cta_buy',
        params: { name: producerName(mgr.p) }, money: { cost: mgr.cost },
        target: { kind: 'tab', tab: 'firms' }, ready: true,
      }))
    }

    // Hiçbir şey alınamıyorsa: en iyi geri dönüşlü alım için biriktir
    if (!bestBuy && !bestLevel) {
      const target = [...evalBuy].filter((e) => e.delta > 0 && !p0(e.p, s)).sort((a, b) => a.payback - b.payback)[0]
      if (target) {
        out.push(make({
          id: 'save_firm', priority: 80, emoji: target.p.emoji,
          titleKey: 'ref_dash_nba_save_firm_t', descKey: 'ref_dash_nba_save_firm_d', ctaKey: 'ref_dash_nba_cta_open',
          params: { name: producerName(target.p) }, money: { cost: target.cost, income: target.delta },
          target: { kind: 'tab', tab: 'firms' }, ready: false,
          missing: moneyMissing(target.cost, money, perDay),
        }))
      }
    }
  }

  // 7) Günlük plan: alınabilir ödül + bonus
  const plan = s.dailyPlan
  if (plan) {
    for (const id of plan.taskIds) {
      if (plan.claimed.includes(id)) continue
      const def = TASK_DEFS.find((d) => d.id === id)
      if (!def) continue
      const prereq = TASK_SEQUENTIAL_DEPS[id]
      if (prereq && plan.taskIds.includes(prereq)) {
        const pd = TASK_DEFS.find((d) => d.id === prereq)
        if (pd && (plan.progress[prereq] ?? 0) < pd.target) continue
      }
      if ((plan.progress[id] ?? 0) >= def.target) {
        out.push(make({
          id: `claim:${id}`, priority: 40, emoji: '🎁',
          titleKey: 'ref_dash_nba_claim_t', descKey: 'ref_dash_nba_claim_d', ctaKey: 'ref_dash_nba_cta_claim',
          params: { task: taskLabel(def) }, money: { reward: def.reward },
          target: { kind: 'claimDaily', taskId: id }, ready: true,
        }))
        break // tek satır yeter; sıradaki yenilemede gelir
      }
    }
    if (plan.taskIds.length === 4 && plan.taskIds.every((i) => plan.claimed.includes(i)) && !plan.completionBonusClaimed) {
      out.push(make({
        id: 'claim_bonus', priority: 39, emoji: '🏅',
        titleKey: 'ref_dash_nba_bonus_t', descKey: 'ref_dash_nba_bonus_d', ctaKey: 'ref_dash_nba_cta_claim',
        money: { reward: dailyCompletionBonusAmount(plan.taskIds) },
        target: { kind: 'claimDailyBonus' }, ready: true,
      }))
    }
  }

  // 8) Stres / sağlık
  const stress = Math.max(s.lifestyle?.stress ?? 0, 0)
  const careerStress = career.stress ?? 0
  const health = s.health?.health ?? 100
  if (stress >= 70 || careerStress >= 90 || health < 40) {
    const cheapest = WELLBEING_ACTIVITIES.reduce((a, b) => (a.cost <= b.cost ? a : b))
    const ok = money >= cheapest.cost
    const lowHealth = health < 40 && stress < 70 && careerStress < 90
    out.push(make({
      id: 'rest', priority: ok ? 55 : 85, emoji: lowHealth ? '❤️‍🩹' : '😮‍💨',
      titleKey: 'ref_dash_nba_rest_t',
      descKey: lowHealth ? 'ref_dash_nba_rest_health_d' : 'ref_dash_nba_rest_stress_d',
      ctaKey: 'ref_dash_nba_cta_open',
      params: { stress: Math.round(Math.max(stress, careerStress)), health: Math.round(health) },
      money: { cost: cheapest.cost },
      target: { kind: 'tab', tab: 'life' }, ready: ok,
      missing: ok ? undefined : moneyMissing(cheapest.cost, money, perDay),
    }))
  }

  // 9) Borç
  const loan = s.bank?.loan ?? 0
  if (loan > 0 && money >= loan) {
    out.push(make({
      id: 'repay_debt', priority: 60, emoji: '💳',
      titleKey: 'ref_dash_nba_debt_t', descKey: 'ref_dash_nba_debt_d', ctaKey: 'ref_dash_nba_cta_open',
      money: { debt: loan },
      target: { kind: 'tab', tab: 'market' }, ready: true,
    }))
  }

  // 10) Kariyer aksiyonları (kilit açıldıktan sonra: maaş + XP için)
  if (hasJob && !lock.locked && free > 0) {
    out.push(make({
      id: 'career_actions', priority: 70, emoji: '🔨',
      titleKey: 'ref_dash_nba_career_go_t', descKey: 'ref_dash_nba_career_go_d', ctaKey: 'ref_dash_nba_cta_career',
      params: { free },
      target: { kind: 'tab', tab: 'career' }, ready: true,
    }))
  }

  // 11) Departman
  const dept = DEPARTMENTS
    .filter((d) => s.isDepartmentUnlocked(d.id) && (s.departments[d.id] ?? 0) < DEPARTMENT_MAX_LEVEL && ownedFirms.length > 0)
    .map((d) => ({ d, cost: s.departmentUpgradeCostFor(d.id) }))
    .filter((e) => isFinite(e.cost))
    .sort((a, b) => a.cost - b.cost)[0]
  if (dept) {
    const ok = money >= dept.cost
    if (ok) {
      out.push(make({
        id: 'department', priority: 65, emoji: dept.d.emoji,
        titleKey: 'ref_dash_nba_dept_t', descKey: 'ref_dash_nba_dept_d', ctaKey: 'ref_dash_nba_cta_open',
        params: { name: departmentName(dept.d), level: (s.departments[dept.d.id] ?? 0) + 1 },
        money: { cost: dept.cost },
        target: { kind: 'tab', tab: 'empire' }, ready: true,
      }))
    }
  }

  // 12) Yeni şehir
  const nextCity = EXPANSION_CITIES.find((c) => !s.cities.unlocked.includes(c.id))
  if (nextCity && ownedFirms.length > 0) {
    const chk = canUnlockCity(nextCity.id, s.cities, money, s.reputation, s.ipoCount)
    const gatesOk = s.reputation >= nextCity.repReq && s.ipoCount >= nextCity.ipoReq
    if (chk.ok) {
      out.push(make({
        id: 'city', priority: 66, emoji: nextCity.emoji,
        titleKey: 'ref_dash_nba_city_t', descKey: 'ref_dash_nba_city_d', ctaKey: 'ref_dash_nba_cta_open',
        params: { name: cityLabel(nextCity.id) }, money: { cost: nextCity.unlockCost },
        target: { kind: 'openCity' }, ready: true,
      }))
    } else if (gatesOk && money >= nextCity.unlockCost * 0.25) {
      out.push(make({
        id: 'save_city', priority: 84, emoji: nextCity.emoji,
        titleKey: 'ref_dash_nba_save_city_t', descKey: 'ref_dash_nba_save_city_d', ctaKey: 'ref_dash_nba_cta_open',
        params: { name: cityLabel(nextCity.id) }, money: { cost: nextCity.unlockCost },
        target: { kind: 'tab', tab: 'empire' }, ready: false,
        missing: moneyMissing(nextCity.unlockCost, money, perDay),
      }))
    }
  }

  // Yedek: hiçbir şey yoksa yine de yönlendir (kart asla ölü kalmaz)
  if (out.length === 0) {
    out.push(make({
      id: 'explore', priority: 99, emoji: '🧭',
      titleKey: 'ref_dash_nba_explore_t', descKey: 'ref_dash_nba_explore_d', ctaKey: 'ref_dash_nba_cta_open',
      target: { kind: 'tab', tab: ownedFirms.length > 0 ? 'market' : 'firms' }, ready: true,
    }))
  }

  out.sort((a, b) => a.priority - b.priority)
  return out.slice(0, MAX_LIST)
}
