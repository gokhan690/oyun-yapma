import { i18n, fmt } from '../../i18n'
import type { GameState } from '../../game/GameState'
import { PRODUCERS, producerName } from '../../game/Economy'
import { DEPARTMENTS, DEPARTMENT_MAX_LEVEL, departmentName } from '../../game/EmpireDepartments'
import { cityLabel, type CityId } from '../../game/ExpansionMap'
import { enemyDef, enemyName, enemyBackstory, enemyResolveLabel, enemyResolveDesc } from '../../game/MentorEnemy'
import { remainingCareerActions } from '../../game/NextBestAction'
import type { DepartmentId } from '../../game/EmpireDepartments'
import type { AttRow } from './refAttention'
import { buildRewardRows, claimToast, measureClaim, openOneChest, type ClaimOutcome, type RewardRow } from './extras/opportunities'
import { achievementName } from '../../game/Achievements'
import { buyNeedsConfirm, fmtMoney, fmtMoneyExact, refToast, refToastGain, registerSheetDismiss, escapeHtml } from './refShared'
import { openConfirmSheet } from './RefFirmDetailPage'
import { careerPayWithBg, runRemainingCareerChores } from './RefCareerPage'

type I18nKey = Parameters<typeof fmt>[0]
const tr = (k: string): string => i18n.t(k as I18nKey)

/**
 * Yapılacaklar satırının TEK davranış tanımı (şerit + bildirimler listesi aynı kodu kullanır).
 *
 *  claim  : ödül satırın üstünde alınır (ödül kutusuyla aynı kod yolu: tutar, başarı payı, toast aynı)
 *  decide : karar kartı/sayfası hemen açılır (sekme değişmez)
 *  today  : günlük hamleler orada yapılır
 *  buy    : tek, belirsizliği olmayan satın alma orada yapılır (nakdin ≥ %25'i ise önce onay)
 *  go     : oyuncunun başka sayfada gerçekten seçim yapması gerekir: sekme + tam denetim + vurgu + ipucu
 */
export type AttAct = 'claim' | 'decide' | 'today' | 'buy' | 'go'

export interface AttView {
  act: AttAct
  /** Sağdaki tek eylem düğmesinin fiili ("Al", "Karar ver", "Al · ₺X"). */
  label: string
  /** Satırın ne yapacağı ("+₺330", "≈₺164 · 4 hamle"); boş olabilir. */
  effect: string
  /** `go` için varış ipucu (tek satır). */
  hint?: string
}

/** Satırı uygulayan kabuğun sağladıkları (RefApp). */
export interface AttHost {
  state: GameState
  /** Başka sayfaya git: sekme/alt sekme + kaydır + vurgula + ipucu. */
  navigate(row: AttRow, hint?: string): void
  /** Bekleyen ödül kartını (iflas: vazgeç seçeneği var) hemen aç. */
  openRewardCard(id: 'bankruptcy'): boolean
  /** Bekleyen karar modalını bulunulan sayfada hemen aç. */
  openDecision(kind: string, id: string): boolean
  /** Eylem bitti: sayfaları tazele, kaydet, şeridi hemen güncelle. */
  done(claimed?: boolean): void
}

const DECIDE_KINDS = new Set(['life_event', 'annual_summary', 'age_milestone', 'marriage_crisis', 'rival_event'])
const SHEET_KINDS = new Set(['rival_offer', 'enemy', 'child_crisis'])

function rewardRowFor(row: AttRow, rrs: readonly RewardRow[]): RewardRow | undefined {
  if (row.kind === 'reward_chest') return rrs.find((r) => r.kind === 'chest' && r.ready)
  if (row.kind === 'reward_season') return rrs.find((r) => r.kind === 'season' && r.ready)
  return rrs.find((r) => r.id === row.id && r.ready)
}

function firmOf(id: string | undefined) {
  return id ? PRODUCERS.find((p) => p.id === id) : undefined
}

function perDay(n: number): string {
  return `${fmtMoney(Math.round(n))}/${i18n.t('time_day')}`
}

function goView(hint: string): AttView {
  return { act: 'go', label: i18n.t('v4_att_git'), effect: hint, hint }
}

/** Satırların görünümü (etiket + etki). Saf: durumu değiştirmez. */
export function describeAtt(s: GameState, rows: readonly AttRow[]): Map<string, AttView> {
  const out = new Map<string, AttView>()
  let rrs: RewardRow[] | null = null
  for (const row of rows) {
    const k = row.kind
    if (k.startsWith('reward_')) {
      rrs ??= buildRewardRows(s)
      const rr = rewardRowFor(row, rrs)
      if (!rr) { out.set(row.id, goView(i18n.t('todo_hint_card'))); continue }
      const label = k === 'reward_chest' || k === 'reward_bankruptcy' ? i18n.t('todo_btn_open')
        : k === 'reward_boost' ? i18n.t('ref_rw_boost_activate') : i18n.t('ref_rw_claim')
      const effect = k === 'reward_chest' ? i18n.t('todo_eff_chest') : rr.amount > 0 ? `+${rr.reward}` : rr.reward
      out.set(row.id, { act: 'claim', label, effect })
      continue
    }
    if (DECIDE_KINDS.has(k) || SHEET_KINDS.has(k)) {
      out.set(row.id, { act: 'decide', label: i18n.t('todo_btn_decide'), effect: i18n.t('todo_eff_decide') })
      continue
    }
    switch (k) {
      case 'career_action': {
        const ids = remainingCareerActions(s)
        const pay = ids.reduce((sum, id) => sum + careerPayWithBg(s, id), 0)
        const n = ids.length
        const cnt = fmt('smk_moves_n', { n })
        // Kariyer sayfasındaki "Hepsini yap" önizlemesiyle aynı: ≈ tutar + prim (rastgele prim sonradan eklenir).
        out.set(row.id, { act: 'today', label: i18n.t('todo_btn_all'), effect: pay > 0 ? `≈${fmtMoney(pay)} + ${i18n.t('ref_career_bonus_suffix')} · ${cnt}` : cnt })
        break
      }
      case 'career_job':
        out.set(row.id, { ...goView(i18n.t('todo_hint_job')), label: i18n.t('todo_btn_job') })
        break
      case 'ipo_ready':
        out.set(row.id, goView(i18n.t('todo_hint_ipo')))
        break
      case 'manager_idle':
        out.set(row.id, goView(i18n.t('todo_hint_manager')))
        break
      case 'firm_buy': {
        const def = firmOf(row.dataSub)
        if (!def) { out.set(row.id, goView(i18n.t('todo_hint_card'))); break }
        const cost = s.producerCostFor(def, s.producers[def.id] ?? 0, 1)
        out.set(row.id, {
          act: 'buy', label: fmt('todo_btn_buy_fmt', { price: fmtMoney(cost) }),
          effect: `+${perDay(s.producerIncomeBuyDelta(def, 1))}`,
        })
        break
      }
      case 'firm_levelup': {
        const def = firmOf(row.dataSub)
        if (!def) { out.set(row.id, goView(i18n.t('todo_hint_card'))); break }
        const lv = s.firmLevelUpStatus(def)
        out.set(row.id, {
          act: 'buy', label: fmt('todo_btn_upgrade_fmt', { price: fmtMoney(lv.cost) }),
          effect: `+${perDay(lv.nextIncome - lv.currentIncome)}`,
        })
        break
      }
      case 'department_upgrade': {
        const id = row.dataSub as DepartmentId | undefined
        if (!id) { out.set(row.id, goView(i18n.t('todo_hint_card'))); break }
        const lvl = s.departments[id] ?? 0
        out.set(row.id, {
          act: 'buy', label: fmt('todo_btn_upgrade_fmt', { price: fmtMoney(s.departmentUpgradeCostFor(id)) }),
          effect: fmt('ref_empire_research_level_fmt', { level: lvl + 1, max: DEPARTMENT_MAX_LEVEL }),
        })
        break
      }
      case 'city_unlock': {
        // Gerçek bedel: motorun canlı şehir bedeli (taban ile günlük gelirin birkaç günü arasında büyük olan).
        const id = row.dataSub as CityId | undefined
        if (!id || !s.cityPath().some((c) => c.id === id)) { out.set(row.id, goView(i18n.t('todo_hint_card'))); break }
        out.set(row.id, {
          act: 'buy', label: fmt('todo_btn_unlock_fmt', { price: fmtMoney(s.cityUnlockCost(s.cityMetaOf(id))) }),
          effect: i18n.t('todo_eff_city'),
        })
        break
      }
      case 'city_branch': {
        const [cityId, firmId] = (row.dataSub ?? '').split(':')
        const def = firmOf(firmId)
        const pv = def && cityId ? s.branchPreview(def.id, cityId as CityId) : null
        if (!def || !pv || (pv.status !== 'open' && pv.status !== 'upgrade')) { out.set(row.id, goView(i18n.t('todo_hint_card'))); break }
        out.set(row.id, {
          act: 'buy',
          label: `${pv.status === 'upgrade' ? fmt('city2_b_upgrade', { level: pv.toLevel }) : i18n.t('city2_b_open')} · ${fmtMoney(pv.cost)}`,
          effect: fmt('city2_b_gain_pct', { gain: fmtMoney(Math.round(pv.gain)), from: pv.pctFrom, to: pv.pctTo }),
        })
        break
      }
      default:
        out.set(row.id, goView(i18n.t('todo_hint_card')))
    }
  }
  return out
}

/* ───────────────────────────── Uygulama ───────────────────────────── */

const recent = new Map<string, number>()
/** Aynı satıra 450 ms içinde gelen ikinci dokunuş yok sayılır (çift ödeme/çift satın alma olmaz). */
function firstTap(id: string): boolean {
  const now = performance.now()
  if ((recent.get(id) ?? 0) > now) return false
  recent.set(id, now + 450)
  return true
}

/**
 * Eylemin açtığı başarılar satırın kendi toast'una yazılır (ödül kutusundaki gibi): ayrı "🏆" bandı çıkmaz.
 * Başarı bandı dokunulabilir ve üstte durur; şeridin altındaki satırın dokunuşunu yutardı.
 */
function ach(o: ClaimOutcome | null): string {
  if (!o || o.achievements.length === 0) return ''
  const names = o.achievements.map((a) => `🏆 ${achievementName(a)}`).join(', ')
  return ` · ${names}${o.achMoney > 0 ? ` (+${fmtMoneyExact(o.achMoney)})` : ''}`
}

/** Satırın eylemini uygular; yapılabilirse bulunulan sayfada, değilse hedef denetime götürerek. */
export function runAtt(host: AttHost, row: AttRow, view: AttView): void {
  if (!firstTap(row.id)) return
  const s = host.state
  switch (view.act) {
    case 'claim': return runClaim(host, row)
    case 'decide': return runDecide(host, row)
    case 'today': {
      const m0 = s.money
      let res: ReturnType<typeof runRemainingCareerChores> | null = null
      const o = measureClaim(s, () => { res = runRemainingCareerChores(s); return { ok: res.n > 0, money: 0 } })
      const r = res as ReturnType<typeof runRemainingCareerChores> | null
      if (r && r.n > 0 && r.toast) refToastGain(Math.round(s.money - m0), r.toast + ach(o), i18n.t('v4_rw_unit_default'))
      else refToast('⚠️ ' + i18n.t('ref_career_toast_action_used'), 'err')
      host.done()
      return
    }
    case 'buy': return runBuy(host, row)
    case 'go':
      host.navigate(row, view.hint)
  }
}

function runClaim(host: AttHost, row: AttRow): void {
  const s = host.state
  if (row.kind === 'reward_bankruptcy') {
    // Vazgeç seçeneği olan kart: alma yerine kartın kendisi açılır.
    if (!host.openRewardCard('bankruptcy')) host.done()
    return
  }
  if (row.kind === 'reward_chest') {
    const r = openOneChest(s)
    if (!r) { host.done(); return }
    const lines: string[] = []
    if (r.loot.money > 0) lines.push(fmt('ref_chest_money_fmt', { amount: fmtMoney(r.loot.money) }))
    if (r.loot.boostMinutes > 0) lines.push(fmt('ref_chest_boost_fmt', { min: String(r.loot.boostMinutes) }))
    if (r.loot.seasonXp > 0) lines.push(fmt('ref_chest_xp_fmt', { xp: String(r.loot.seasonXp) }))
    if (r.loot.chestTickets > 0) lines.push(fmt('ref_chest_ticket_fmt', { n: String(r.loot.chestTickets) }))
    refToast(`${r.loot.emoji} ${r.loot.label}${lines.length ? ` · ${lines.join(' · ')}` : ''}`)
    host.done(true)
    return
  }
  const rr = rewardRowFor(row, buildRewardRows(s))
  if (!rr) { host.done(); return }
  const outcome = rr.claim()
  if (outcome) {
    claimToast(outcome, fmt('ref_rw_claimed_toast_fmt', { reward: rr.reward }))
    host.done(true)
  } else {
    refToast(i18n.t('ref_reward_already_claimed'), 'err')
    host.done()
  }
}

function runDecide(host: AttHost, row: AttRow): void {
  if (DECIDE_KINDS.has(row.kind)) {
    if (!host.openDecision(row.kind, row.id)) host.done()
    return
  }
  openDecisionSheet(host, row)
}

/** Para harcayan satırlar: nakdin ≥ %25'i ise önce onay sheet'i (tek kural: buyNeedsConfirm). */
function withConfirm(host: AttHost, title: string, cost: number, label: string, gain: number, go: () => void): void {
  const s = host.state
  if (!buyNeedsConfirm(cost, s.money)) { go(); return }
  const rows = [
    { label: i18n.t('firmx_buy_total'), value: fmtMoney(cost), strong: true },
    { label: i18n.t('firmx_buy_cash_share'), value: `%${Math.round((cost / s.money) * 100)}` },
    ...(gain > 0 ? [{ label: i18n.t('firmx_buy_gain'), value: `+${perDay(gain)}` }] : []),
    { label: i18n.t('firmx_cash_after'), value: fmtMoney(Math.max(0, s.money - cost)) },
  ]
  openConfirmSheet({ title: escapeHtml(title), rows, confirmLabel: label, onConfirm: go })
}

function runBuy(host: AttHost, row: AttRow): void {
  const s = host.state
  const view = describeAtt(s, [row]).get(row.id)
  if (!view || view.act !== 'buy') { host.navigate(row, i18n.t('todo_hint_card')); return }
  const afford = (): void => host.navigate(row, i18n.t('todo_hint_afford'))
  switch (row.kind) {
    case 'firm_buy': {
      const def = firmOf(row.dataSub)
      if (!def) return afford()
      const owned = s.producers[def.id] ?? 0
      const cost = s.producerCostFor(def, owned, 1)
      if (s.money < cost) return afford()
      withConfirm(host, `${def.emoji} ${producerName(def)}`, cost, view.label, s.producerIncomeBuyDelta(def, 1), () => {
        const before = s.producers[def.id] ?? 0
        const planned = s.producerCostFor(def, before, 1)
        const o = measureClaim(s, () => ({ ok: s.buyProducer(def.id, 1) && (s.producers[def.id] ?? 0) > before, money: 0 }))
        if (o) refToast(`${def.emoji} ${fmt('firms_toast_bought_paid_fmt', { name: producerName(def), qty: '1', amount: fmtMoneyExact(planned) })}${ach(o)}`, 'ok')
        else refToast(i18n.t('firms_toast_buy_failed'), 'err')
        host.done()
      })
      return
    }
    case 'firm_levelup': {
      const def = firmOf(row.dataSub)
      if (!def) return afford()
      const lv = s.firmLevelUpStatus(def)
      if (!lv.canLevelUp) return afford()
      withConfirm(host, `${def.emoji} ${producerName(def)}`, lv.cost, view.label, lv.nextIncome - lv.currentIncome, () => {
        const o = measureClaim(s, () => ({ ok: s.levelUpFirm(def.id), money: 0 }))
        if (o) refToast(`⬆️ ${def.emoji} ${fmt('firms_toast_levelup_fmt', { name: producerName(def), level: String(s.producerLevel(def.id)) })}${ach(o)}`, 'ok')
        else refToast(i18n.t('firms_toast_levelup_failed'), 'err')
        host.done()
      })
      return
    }
    case 'department_upgrade': {
      const id = row.dataSub as DepartmentId
      const def = DEPARTMENTS.find((d) => d.id === id)
      const cost = s.departmentUpgradeCostFor(id)
      if (!def || s.money < cost) return afford()
      withConfirm(host, `${def.emoji} ${departmentName(def)}`, cost, view.label, 0, () => {
        const i0 = s.baselineIncomePerDay()
        const o = measureClaim(s, () => ({ ok: s.upgradeDepartment(id), money: 0 }))
        if (o) {
          const dI = s.baselineIncomePerDay() - i0
          const name = `${departmentName(def)} ${fmt('ref_empire_research_level_fmt', { level: s.departments[id] ?? 0, max: DEPARTMENT_MAX_LEVEL })}`
          const text = dI > 0.5
            ? fmt('ref_empire_bought_income_fmt', { name, cost: fmtMoney(cost), amount: fmtMoney(Math.round(dI)) })
            : fmt('ref_empire_bought_fmt', { name, cost: fmtMoney(cost) })
          refToast(`${def.emoji} ${text}${ach(o)}`, 'ok')
        } else refToast(i18n.t('ref_empire_insufficient_funds'), 'err')
        host.done()
      })
      return
    }
    case 'city_unlock': {
      const id = row.dataSub as CityId | undefined
      if (!id) return afford()
      const cost = s.cityUnlockCost(s.cityMetaOf(id))
      if (!s.cityUnlockStatus(id).ok) return afford()
      withConfirm(host, `🌍 ${cityLabel(id)}`, cost, view.label, 0, () => {
        const o = measureClaim(s, () => ({ ok: s.unlockCity(id, cost), money: 0 }))
        refToast(o ? fmt('ref_empire_city_unlocked_fmt', { city: cityLabel(id), cost: fmtMoney(cost) }) + ach(o) : i18n.t('ref_empire_city_failed'), o ? 'ok' : 'err')
        host.done()
      })
      return
    }
    case 'city_branch': {
      const [cityId, firmId] = (row.dataSub ?? '').split(':')
      const def = firmOf(firmId)
      if (!def || !cityId) return afford()
      const pv = s.branchPreview(def.id, cityId as CityId)
      if ((pv.status !== 'open' && pv.status !== 'upgrade') || !pv.afford) return afford()
      const up = pv.status === 'upgrade'
      withConfirm(host, `${def.emoji} ${producerName(def)} · ${cityLabel(cityId as CityId)}`, pv.cost, view.label, pv.gain, () => {
        const i0 = s.baselineIncomePerDay()
        const o = measureClaim(s, () => ({ ok: up ? s.upgradeBranch(def.id, cityId as CityId, pv.cost) : s.openBranch(def.id, cityId as CityId, pv.cost), money: 0 }))
        if (o) {
          const gain = fmtMoney(Math.round(s.baselineIncomePerDay() - i0))
          const lvl = s.branchOf(def.id, cityId as CityId)?.level ?? 1
          refToast(up
            ? fmt('city2_t_upgrade', { firm: producerName(def), city: cityLabel(cityId as CityId), level: lvl, gain })
            : fmt('city2_t_branch', { firm: producerName(def), city: cityLabel(cityId as CityId), gain }), 'ok')
        } else refToast(i18n.t('v4_emp_price_changed'), 'err')
        host.done()
      })
      return
    }
    default:
      host.navigate(row, i18n.t('todo_hint_card'))
  }
}

/* ───────────── Karar sayfası: köprünün kartı olmayan kararlar (teklif, düşman, çocuk krizi) ───────────── */

interface SheetOption { label: string; sub?: string; price?: number; disabled?: boolean; run: () => void }

function openOptionSheet(host: AttHost, spec: { emoji: string; title: string; body: string; options: SheetOption[] }): void {
  const overlay = document.createElement('div')
  overlay.className = 'ref-trade-overlay ref-firm-overlay v4-attsheet-overlay'
  const sheet = document.createElement('div')
  sheet.className = 'ref-trade-sheet ref-firm-sheet v4-attsheet'
  sheet.setAttribute('role', 'dialog')
  sheet.setAttribute('aria-modal', 'true')
  overlay.appendChild(sheet)
  let cleanup: (() => void) | null = registerSheetDismiss(() => close())
  let done = false
  const close = (): void => { overlay.remove(); cleanup?.(); cleanup = null }
  sheet.innerHTML = `
    <div class="ref-trade-handle"></div>
    <div class="ref-trade-head">
      <div class="ref-trade-title">${spec.emoji} ${spec.title}</div>
      <button class="ref-trade-close" type="button" data-sh-close aria-label="${i18n.t('v4_rw_later')}">✕</button>
    </div>
    <p class="v4-attsheet__body">${spec.body}</p>
    <div class="v4-attsheet__opts">
      ${spec.options.map((o, i) => `
        <button type="button" class="v4-attsheet__opt" data-sh-opt="${i}"${o.disabled ? ' disabled' : ''}>
          <span class="v4-attsheet__optmain"><b>${o.disabled ? '🔒 ' : ''}${o.label}</b>${o.sub ? `<small>${o.sub}</small>` : ''}</span>
          ${o.price !== undefined && o.price > 0 ? `<span class="v4-attsheet__price">${fmtMoney(o.price)}</span>` : ''}
        </button>`).join('')}
    </div>
    <button type="button" class="ref-confirm-cancel v4-attsheet__later" data-sh-close>${i18n.t('v4_rw_later')}</button>`
  overlay.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement
    if (t === overlay || t.closest('[data-sh-close]')) { close(); return }
    const opt = t.closest<HTMLButtonElement>('[data-sh-opt]')
    if (!opt || opt.disabled || done) return
    done = true // çift dokunuş korumasız ikinci seçim olmaz
    close()
    spec.options[Number(opt.dataset.shOpt)]?.run()
    host.done()
  })
  document.body.appendChild(overlay)
}

function openDecisionSheet(host: AttHost, row: AttRow): void {
  const s = host.state
  if (row.kind === 'rival_offer') {
    const offer = s.pendingRivalOffer
    if (!offer) { host.done(); return }
    openOptionSheet(host, {
      emoji: '🤝', title: `${escapeHtml(offer.rivalName)} — ${i18n.t('rival_offer_title')}`, body: escapeHtml(offer.message),
      options: [
        { label: i18n.t('rival_offer_accept'), run: () => { const ok = s.acceptRivalAllianceOffer(); refToast(ok ? i18n.t('ref_empire_alliance_accepted') : i18n.t('ref_empire_offer_not_found'), ok ? 'ok' : 'err') } },
        { label: i18n.t('rival_offer_decline'), run: () => { s.declineRivalAlliance(); refToast(i18n.t('ref_empire_offer_declined'), 'ok') } },
      ],
    })
    return
  }
  if (row.kind === 'enemy') {
    const id = s.mentorEnemy?.enemyId
    const info = s.enemyResolveOptions()
    if (!id || !info.active) { host.done(); return }
    const def = enemyDef(id)
    openOptionSheet(host, {
      emoji: def.emoji, title: escapeHtml(enemyName(def)), body: escapeHtml(enemyBackstory(def)),
      options: info.options.map((e) => {
        const o = def.resolveMethods.find((x) => x.method === e.method)
        return {
          label: escapeHtml(o ? enemyResolveLabel(id, o) : e.method), sub: o ? escapeHtml(enemyResolveDesc(id, o)) : undefined,
          price: e.cost, disabled: !e.affordable,
          run: () => {
            const m0 = s.money
            const r0 = s.reputation
            const i0 = s.baselineIncomePerDay()
            if (s.resolveEnemy(e.method)) {
              const dr = Math.round((s.reputation - r0) * 10) / 10
              refToast(fmt('ref_empire_enemy_resolved_toast_fmt', {
                cost: fmtMoney(Math.max(0, Math.round(m0 - s.money))),
                rep: `${dr >= 0 ? '+' : '−'}${Math.abs(dr)}`,
                gain: fmtMoney(Math.max(0, Math.round(s.baselineIncomePerDay() - i0))),
              }), 'ok')
            } else refToast(i18n.t('ref_empire_insufficient_funds'), 'err')
          },
        }
      }),
    })
    return
  }
  if (row.kind === 'child_crisis') {
    const childId = row.dataSub ?? ''
    const info = s.childCrisisInfo(childId)
    const child = s.dynasty.children.find((c) => c.id === childId)
    if (!info.active || !info.type || !child) { host.done(); return }
    openOptionSheet(host, {
      emoji: '👶', title: escapeHtml(child.name), body: tr(`ref_life_kid_crisis_${info.type}`),
      options: [{
        label: i18n.t('ref_life_kid_crisis_resolve_btn'), price: info.resolveCost, disabled: !info.affordable,
        run: () => {
          if (s.resolveChildCrisis(childId)) refToast(fmt('ref_life_kid_crisis_done_fmt', { name: child.name, cost: fmtMoney(info.resolveCost) }), 'ok')
          else refToast(i18n.t('ref_empire_insufficient_funds'), 'err')
        },
      }],
    })
    return
  }
  host.done()
}
