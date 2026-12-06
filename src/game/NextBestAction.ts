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
import { BINDABLE_CAREER_ACTION_IDS, careerActionPreview } from './Career'
import { gameDay, MS_PER_GAME_DAY } from './GameClock'
import { FIRM_MAX_LEVEL, firmLevelIncomeMult } from './FirmLevels'
import { EXPANSION_CITIES, canUnlockCity, cityLabel } from './ExpansionMap'
import { DEPARTMENTS, DEPARTMENT_MAX_LEVEL, departmentName } from './EmpireDepartments'
import { WELLBEING_ACTIVITIES, wellbeingName, stressIncomePenalty } from './Lifestyle'
import { currentTier } from './SeasonPass'
import { DISEASES } from './Diseases'
import { TASK_DEFS, TASK_SEQUENTIAL_DEPS, taskLabel, dailyCompletionBonusAmount } from './DailyPlan'
import { NAMED_MANAGERS, managerDisplayName, type NamedManagerId } from './NamedManagers'
import { LONG_TERM_PAYBACK_DAYS } from './CompanyEconomy'

type TabId = 'home' | 'career' | 'firms' | 'market' | 'empire' | 'life'
type K = keyof Translations

/** Önerinin götürdüğü yer. UI: tab → onNavigate/ref-nav; newFirm/openCity → hızlı callback'ler. */
export type NbaTarget =
  | { kind: 'tab'; tab: TabId; sub?: string }
  | { kind: 'open'; page: 'achievements' }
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

  // 2) Firma kilidi: kariyer aksiyonlarıyla aç
  if (lock.jobSelected && lock.locked) {
    const cur = Math.min(lock.actions, lock.actionsNeeded)
    if (free > 0) {
      out.push(make({
        id: 'career_unlock', priority: 20, emoji: '🔨',
        titleKey: 'ref_dash_nba_career_unlock_t', descKey: 'ref_dash_nba_career_unlock_d', ctaKey: 'ref_dash_nba_cta_career',
        params: { cur, need: lock.actionsNeeded, free },
        target: tab('career', 'job'), ready: true,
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

  // 3) Rakip olayı / ittifak teklifi
  const rivalsOpen = typeof s.rivalEventsUnlocked === 'function' ? s.rivalEventsUnlocked() : true
  const rivalEvent = rivalsOpen ? s.activeRivalEvents?.[0] : undefined
  if (rivalEvent) {
    out.push(make({
      id: 'rival_event', priority: 25, emoji: '⚔️',
      titleKey: 'ref_dash_nba_rival_t', descKey: 'ref_dash_nba_rival_d', ctaKey: 'ref_dash_nba_cta_open',
      params: { name: rivalEvent.rivalName, headline: rivalEvent.headline },
      target: tab('empire', 'rivals'), ready: true,
    }))
  } else if (rivalsOpen && s.pendingRivalOffer && Date.now() <= s.pendingRivalOffer.expiresAt) {
    out.push(make({
      id: 'rival_offer', priority: 26, emoji: '🤝',
      titleKey: 'ref_dash_nba_rival_offer_t', descKey: 'ref_dash_nba_rival_offer_d', ctaKey: 'ref_dash_nba_cta_open',
      params: { name: s.pendingRivalOffer.rivalName },
      target: tab('empire', 'rivals'), ready: true,
    }))
  }

  // 4) Hastalık / düşük sağlık
  let reserve = 0 // Koçun kendi listelediği ACİL (hazır) işlerin parası: diğer harcamalar bunu yemez.
  const disease = (s.diseases ?? [])[0]
  if (disease) {
    const def = DISEASES.find((d) => d.id === disease.id)
    if (def) {
      const ok = money >= def.treatCost
      if (ok) reserve += def.treatCost
      out.push(make({
        id: 'treat_disease', priority: ok ? 30 : 82, emoji: def.emoji,
        titleKey: 'ref_dash_nba_treat_t', descKey: 'ref_dash_nba_treat_d', ctaKey: 'ref_dash_nba_cta_open',
        params: { name: def.name }, money: { cost: def.treatCost },
        target: tab('career', 'health'), ready: ok,
        missing: ok ? undefined : moneyMissing(def.treatCost, money, perDay),
      }))
    }
  }

  // 4b) Stres / sağlık — yalnız gelir cezası doğuran stres düzeyinde. Yalnız Kariyer > Sağlık
  //     sayfasında GERÇEKTEN satın alınabilen seçenekler (terapi, meditasyon) ve zaten etkin
  //     olanlar hariç; öneri, harcamadan ÖNCE gelir ki para onu karşılayabilsin.
  const stress = Math.max(s.lifestyle?.stress ?? 0, career.stress ?? 0)
  const health = s.health?.health ?? 100
  const penalised = stressIncomePenalty(stress, s.lifestyle?.burnoutDays ?? 0) <= 0.88
  if (penalised || health < 40) {
    const today = gameDay(s.gameTimeMs)
    const costOf = (id: string): number =>
      typeof s.wellbeingCost === 'function' ? s.wellbeingCost(id as never) : (WELLBEING_ACTIVITIES.find((a) => a.id === id)?.cost ?? 0)
    const activeUntil = (id: string): number =>
      id === 'terapi' ? (s.lifestyle?.therapyActiveUntilDay ?? 0) : (s.lifestyle?.vacationActiveUntilDay ?? 0)
    const opts = WELLBEING_ACTIVITIES
      .filter((a) => (a.id === 'terapi' || a.id === 'meditasyon') && a.stressReduction >= 10 && activeUntil(a.id) <= today)
      .map((a) => ({ a, cost: costOf(a.id) }))
    const can = opts.filter((o) => o.cost <= money)
    const rank = (list: typeof opts) =>
      [...list].sort((x, y) => y.a.stressReduction / Math.max(1, y.cost) - x.a.stressReduction / Math.max(1, x.cost))
    const pick = rank(can)[0] ?? [...opts].sort((x, y) => x.cost - y.cost)[0]
    if (pick) {
      const ok = pick.cost <= money
      if (ok) reserve += pick.cost
      const lowHealth = health < 40 && !penalised
      out.push(make({
        id: 'rest', priority: ok ? 44 : 85, emoji: pick.a.emoji,
        titleKey: 'ref_dash_nba_rest_t',
        descKey: lowHealth ? 'ref_dash_nba_rest_health_d' : 'ref_dash_nba_rest_stress_d',
        ctaKey: 'ref_dash_nba_cta_open',
        params: { stress: Math.round(stress), health: Math.round(health), option: wellbeingName(pick.a) },
        money: { cost: pick.cost },
        target: tab('career', 'health'), ready: ok,
        missing: ok ? undefined : moneyMissing(pick.cost, money, perDay),
      }))
    }
  }
  /** Harcama sonrası acil işlerin parası kalıyor mu? */
  const keepsReserve = (cost: number): boolean => money - cost >= reserve

  // 5) İlk firma
  const unlocked = unlockedProducers(s)
  const buyable = lock.locked ? [] : unlocked
  const evalBuy = buyable.map((p) => {
    const owned = s.producers[p.id] ?? 0
    const cost = s.producerCostFor(p, owned, 1)
    const delta = Math.max(0, s.producerIncomeBuyDelta(p, 1))
    return { p, cost, delta, payback: delta > 0 ? cost / delta : Infinity }
  })
  function p0(def: ProducerDef, st: GameState): boolean {
    // Siyasi işletme itibar kilidi — alımı engelleyen durumları öneriye sokma.
    return def.category === 'politics' && (st.producers[def.id] ?? 0) === 0 && st.reputation < 30
  }
  const affordable = evalBuy.filter((e) => e.cost <= money && keepsReserve(e.cost) && !p0(e.p, s))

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
        target: ok ? { kind: 'newFirm' } : tab('firms', 'normal'), ready: ok,
        missing: ok ? undefined : moneyMissing(cheapest.cost, money, perDay),
      }))
    }
  }

  // 6) Kalıcı faydalı hamle: en hızlı geri dönen alım / seviye / yönetici (firma sahibi oyuncu)
  if (ownedFirms.length > 0) {
    let bestBuy: (typeof evalBuy)[number] | undefined = affordable.filter((e) => e.delta > 0).sort((a, b) => a.payback - b.payback)[0]
    interface LevelOpt { p: ProducerDef; cost: number; gain: number; payback: number }
    const levelOpts: LevelOpt[] = []
    for (const p of ownedFirms) {
      const lv = s.producerLevel(p.id)
      if (lv >= FIRM_MAX_LEVEL) continue
      const cost = s.firmLevelUpCostFor(p)
      if (!isFinite(cost) || cost <= 0) continue
      let gain: number
      if (typeof s.firmLevelUpStatus === 'function') {
        const st = s.firmLevelUpStatus(p)
        gain = st.nextIncome - st.currentIncome
      } else {
        gain = s.producerIncome(p) * (firmLevelIncomeMult(lv + 1) / firmLevelIncomeMult(lv) - 1)
      }
      levelOpts.push({ p, cost, gain, payback: gain > 0 ? cost / gain : Infinity })
    }
    let bestLevel: LevelOpt | undefined = levelOpts.filter((o) => o.cost <= money && keepsReserve(o.cost) && o.gain > 0).sort((a, b) => a.payback - b.payback)[0]

    // Bütün (alınamayanlar dahil) en iyi geri dönüşlü hedef: yakınsa (≤6 gün birikim) ve eldeki alım
    // belirgin biçimde kötüyse (12+ gün ve hedefin %75'inden fazla), kötü alımı tekrar önermek yerine biriktirt.
    const bestTarget = [...evalBuy].filter((e) => e.delta > 0 && !p0(e.p, s)).sort((a, b) => a.payback - b.payback)[0]
    if (bestBuy && bestTarget && bestTarget.p.id !== bestBuy.p.id && bestBuy.payback > 12 && bestTarget.payback < bestBuy.payback * 0.75) {
      const eta = etaDays(Math.max(0, bestTarget.cost - money), perDay)
      if (eta != null && eta <= 6) bestBuy = undefined
    }
    if (bestLevel && bestTarget && bestLevel.payback > 12 && bestTarget.payback < bestLevel.payback * 0.75) {
      const eta = etaDays(Math.max(0, bestTarget.cost - money), perDay)
      if (eta != null && eta <= 6) bestLevel = undefined
    }

    // Yönetici: yalnız CANLI arayüzün yapabildiği şey — Firma ayrıntısı > Yönetici Seç ile ATANAN isimli yönetici.
    // Fiyat/etki motorun managerHireStatus önizlemesinden (oyuncunun gerçekten ödeyeceği tutar); firmada zaten
    // yönetici varsa bir daha önerilmez.
    interface MgrOpt { p: ProducerDef; mgr: NamedManagerId; cost: number; net: number; payback: number }
    let bestMgr: MgrOpt | undefined
    if (typeof s.firmAssignedManager === 'function' && typeof s.managerHireStatus === 'function') {
      for (const p of ownedFirms) {
        if (s.firmAssignedManager(p.id)) continue
        for (const m of NAMED_MANAGERS) {
          if (m.role !== 'economic') continue
          const st = s.managerHireStatus(p.id, m.id)
          if (!st.canAssign || !(st.netDailyDelta > 0) || !keepsReserve(st.hireCost)) continue
          if (st.hireCost / st.netDailyDelta > LONG_TERM_PAYBACK_DAYS) continue // çok uzun geri dönüş: önerme
          const payback = st.hireCost > 0 ? st.hireCost / st.netDailyDelta : 0
          if (!bestMgr || payback < bestMgr.payback) bestMgr = { p, mgr: m.id, cost: st.hireCost, net: st.netDailyDelta, payback }
        }
      }
    }

    const buyDays = bestBuy ? bestBuy.payback : Infinity
    const lvlDays = bestLevel ? bestLevel.payback : Infinity
    const mgrDays = bestMgr ? bestMgr.payback : Infinity
    const bestDays = Math.min(buyDays, lvlDays, mgrDays)
    if (bestMgr) {
      const m = NAMED_MANAGERS.find((x) => x.id === bestMgr!.mgr)!
      out.push(make({
        id: 'hire_manager', priority: mgrDays <= bestDays ? 48 : 54, emoji: m.emoji,
        titleKey: 'ref_dash_nba_manager_t', descKey: 'ref_dash_nba_manager_d2', ctaKey: 'ref_dash_nba_cta_open',
        params: { name: producerName(bestMgr.p), manager: managerDisplayName(m), days: Math.max(1, Math.round(bestMgr.payback)) },
        money: { cost: bestMgr.cost, income: bestMgr.net },
        target: tab('firms', 'normal'), ready: true,
      }))
    }
    if (bestBuy && buyDays <= lvlDays) {
      out.push(make({
        id: 'buy_firm', priority: buyDays <= bestDays ? 50 : 53, emoji: bestBuy.p.emoji,
        titleKey: 'ref_dash_nba_buy_firm_t', descKey: 'ref_dash_nba_buy_firm_d', ctaKey: 'ref_dash_nba_cta_buy',
        params: { name: producerName(bestBuy.p), days: Math.max(1, Math.round(bestBuy.payback)) },
        money: { cost: bestBuy.cost, income: bestBuy.delta },
        target: { kind: 'newFirm' }, ready: true,
      }))
    } else if (bestLevel) {
      out.push(make({
        id: 'level_firm', priority: lvlDays <= bestDays ? 50 : 53, emoji: '⬆️',
        titleKey: 'ref_dash_nba_level_t', descKey: 'ref_dash_nba_level_d', ctaKey: 'ref_dash_nba_cta_buy',
        params: { name: producerName(bestLevel.p), days: Math.max(1, Math.round(bestLevel.payback)) },
        money: { cost: bestLevel.cost, income: bestLevel.gain },
        target: tab('firms', 'normal'), ready: true,
      }))
    }

    // Hiçbir şey alınamıyorsa: en iyi geri dönüşlü, yakın hedef için biriktir
    if (!bestBuy && !bestLevel) {
      const cands = [...evalBuy].filter((e) => e.delta > 0 && !p0(e.p, s))
      const near = cands.filter((e) => (etaDays(Math.max(0, e.cost - money), perDay) ?? Infinity) <= 40)
      const target = near.length > 0
        ? near.sort((a, b) => a.payback - b.payback)[0]
        : cands.sort((a, b) => a.cost - b.cost)[0]
      if (target) {
        out.push(make({
          id: 'save_firm', priority: 80, emoji: target.p.emoji,
          titleKey: 'ref_dash_nba_save_firm_t', descKey: 'ref_dash_nba_save_firm_d', ctaKey: 'ref_dash_nba_cta_open',
          params: { name: producerName(target.p) }, money: { cost: target.cost, income: target.delta },
          target: tab('firms', 'normal'), ready: false,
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

  // 7b) Ödül merkezi (görev, günlük hedef, haftalık, kampanya, sezon)
  const claimN = claimableRewards(s)
  if (claimN > 0) {
    out.push(make({
      id: 'claim_rewards', priority: 38, emoji: '🏆',
      titleKey: 'ref_dash_nba_claim_rewards_t', descKey: 'ref_dash_nba_claim_rewards_d', ctaKey: 'ref_dash_nba_cta_open',
      params: { n: claimN },
      target: { kind: 'open', page: 'achievements' }, ready: true,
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

  // 10) Kariyer aksiyonları (kilit açıldıktan sonra): TEK, düşük öncelikli "tekrar eden iş" satırı.
  //     Her oyun günü yenilendiği için ana öneri değildir; Kariyer sayfasındaki "kalanları yap" düğmesi tek dokunuş.
  if (hasJob && !lock.locked && free > 0) {
    const used = career.lastActionDay === gameDay(s.gameTimeMs) ? career.actionsUsedToday : []
    let pay = 0
    for (const id of BINDABLE_CAREER_ACTION_IDS) if (!used.includes(id)) pay += careerActionPreview(career, id).pay
    out.push(make({
      id: 'career_actions', priority: 88, emoji: '🔨',
      titleKey: 'ref_dash_nba_career_go_t', descKey: 'ref_dash_nba_career_go_d2', ctaKey: 'ref_dash_nba_cta_career_all',
      params: { free }, money: { pay },
      target: tab('career', 'job'), ready: true,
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

  // 12) Yeni şehir
  const nextCity = EXPANSION_CITIES.find((c) => !s.cities.unlocked.includes(c.id))
  if (nextCity && ownedFirms.length > 0) {
    const chk = canUnlockCity(nextCity.id, s.cities, money, s.reputation, s.ipoCount)
    const gatesOk = s.reputation >= nextCity.repReq && s.ipoCount >= nextCity.ipoReq
    if (chk.ok && keepsReserve(nextCity.unlockCost)) {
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
        target: tab('empire', 'city'), ready: false,
        missing: moneyMissing(nextCity.unlockCost, money, perDay),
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
  return out.slice(0, MAX_LIST)
}
