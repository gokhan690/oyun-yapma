/**
 * Koç kartları (NextBestAction): kartta söylenen sayılar (bedel, günlük gelir artışı, geri dönüş günü) =
 * kartın hedefi çalıştırılınca gerçekleşen sonuç. Kart hedefleri arayüzdeki RefDashboardPage.performAction ile
 * AYNI motor çağrılarıyla çalıştırılır. Bot, kartları sırayla uygular ve para biriktirmek için gün ilerletir.
 */
import { describe, it, expect } from 'vitest'
import { makeGame, measure, near, seeded } from '../helpers/game'
import type { GameState } from '../helpers/game'
import { computeNextActions } from '../../src/game/NextBestAction'
import type { NextAction } from '../../src/game/NextBestAction'
import { NAMED_MANAGERS, managerDisplayName } from '../../src/game/NamedManagers'

/** RefDashboardPage.performAction'ın yerinde yapılan kollarının motor karşılığı. */
function execute(g: GameState, a: NextAction): boolean {
  const t = a.target
  switch (t.kind) {
    case 'buy': return g.buyProducer(t.producerId, t.count ?? 1)
    case 'level': return g.levelUpFirm(t.producerId)
    case 'upgrade': return g.buyUpgrade(t.upgradeId)
    case 'unlockCity': return g.unlockCity(t.cityId, t.quote)
    case 'branch': return t.upgrade ? g.upgradeBranch(t.producerId, t.cityId as never, t.quote) : g.openBranch(t.producerId, t.cityId as never, t.quote)
    case 'branchBatch': {
      let n = 0
      for (const mv of t.moves) if (mv.upgrade ? g.upgradeBranch(mv.producerId, t.cityId, mv.quote) : g.openBranch(mv.producerId, t.cityId, mv.quote)) n++
      return n > 0
    }
    default: return false
  }
}

const EXEC_KINDS = new Set(['buy', 'level', 'upgrade', 'unlockCity', 'branch', 'branchBatch'])

/** Botu, ilk şube partisi kartı çıkana dek sür; kartı uygula ve gerçek sonucu döndür. */
function runUntilBatch(seed: number): { card: NextAction; spent: number; incomeDelta: number } | null {
  const rnd = seeded(seed * 31)
  const { g, days } = makeGame({ seed, money: 2_000, totalEarned: 1e6 })
  g.career.isEntrepreneur = true
  for (let step = 0; step < 220; step++) {
    const cards = computeNextActions(g)
    const cands = cards.filter((c) => c.ready && c.inPlace && EXEC_KINDS.has(c.target.kind) && c.money.cost != null)
    if (cands.length === 0) { days(2 + Math.floor(rnd() * 3)); continue }
    const card = cands[Math.floor(rnd() * Math.min(cands.length, 2))]!
    if (g.money < card.money.cost!) { days(2); continue }
    const m = measure(g, () => execute(g, card))
    if (card.target.kind === 'branchBatch') return { card, spent: m.spent, incomeDelta: m.incomeDelta }
    days(1)
  }
  return null
}

describe('koç kartları: söylenen sayılar = sonuç', () => {
  const covered = new Map<string, number>()

  for (const seed of [1, 2, 3]) {
    it(`bot ${seed}: ilk kartı uygula → bedel, gelir artışı ve geri dönüş günü kartın söylediği gibi`, () => {
      const rnd = seeded(seed * 31)
      const { g, days } = makeGame({ seed, money: 2_000, totalEarned: 1e6 })
      g.career.isEntrepreneur = true
      let executed = 0
      for (let step = 0; step < 220 && executed < 90; step++) {
        const cards = computeNextActions(g)
        const cands = cards.filter((c) => c.ready && c.inPlace && EXEC_KINDS.has(c.target.kind) && c.money.cost != null)
        if (cands.length === 0) { days(2 + Math.floor(rnd() * 3)); continue }
        // İlk kart ya da (bazen) ikinci kart: farklı türler görülsün
        const card = cands[Math.floor(rnd() * Math.min(cands.length, 2))]!
        const cost = card.money.cost!
        const income = card.money.income
        if (g.money < cost) { days(2); continue }
        const m = measure(g, () => execute(g, card))
        expect(m.result, `${card.id}/${card.target.kind} çalışmadı`).toBe(true)
        covered.set(card.target.kind, (covered.get(card.target.kind) ?? 0) + 1)
        // GERÇEK HATA (R2'ye): şube PARTİSİ kartı tek tek önizleme kazançlarını toplar; hamleler birbirinin payını/kademesini
        // değiştirdiği için gerçek toplam farklı çıkar. Aşağıdaki `it.fails` testi bunu sabitler; burada yalnız bedel sınanır.
        if (card.target.kind === 'branchBatch') {
          expect(Math.abs(m.spent - cost)).toBeLessThanOrEqual(Math.max(1, cost * 0.05))
          executed++
          days(1)
          continue
        }
        // Bedel: kartta yazan = tahsil edilen
        expect(Math.abs(m.spent - cost), `${card.id}: kartta bedel ${cost}, tahsil edilen ${m.spent}`).toBeLessThanOrEqual(Math.max(1, cost * 1e-9))
        // Günlük gelir artışı: kartta yazan = gerçek (baseline) fark
        if (income != null) {
          expect(near(m.incomeDelta, income, 1e-6, 1.01), `${card.id}/${card.target.kind}: kartta +${income}/gün, gerçek +${m.incomeDelta}/gün`).toBe(true)
          const days_ = card.params.days
          if (typeof days_ === 'number' && income > 0) {
            expect(days_).toBe(Math.max(1, Math.round(cost / income)))
          }
        }
        executed++
        days(1)
      }
      expect(executed).toBeGreaterThan(15)
    })
  }

  it('şube partisi kartı bu tohumlarda gerçekten çıkar (aşağıdaki bilinen hata testinin önkoşulu)', () => {
    const r = runUntilBatch(2)
    expect(r).not.toBeNull()
    expect(r!.card.target.kind).toBe('branchBatch')
  })

  // BİLİNEN HATA (src/game/NextBestAction.ts branchBatch, ~satır 546-561): kartta yazan günlük gelir artışı,
  // partideki her şubenin BAĞIMSIZ önizleme kazançlarının toplamıdır; gerçekte şubeler aynı şehir payını/kademesini
  // paylaştığından toplam farklı çıkar (tohum 2: kartta +195.9/gün, gerçek +222.3; tohum 3: kartta +14498, gerçek +8737).
  // Düzelince bu test geçer → `it.fails` başarısız olur → işareti kaldırın.
  it.fails('şube partisi kartı: kartta yazan gelir artışı = gerçek (BİLİNEN HATA)', () => {
    const r = runUntilBatch(2)!
    expect(near(r.incomeDelta, r.card.money.income!, 1e-6, 1.01)).toBe(true)
  })

  it('bot turlarında kart türlerinin çoğu sınandı (firma, seviye, yükseltme, şube, şehir)', () => {
    expect(covered.get('buy') ?? 0).toBeGreaterThan(0)
    for (const k of ['level', 'upgrade', 'branch', 'unlockCity']) expect(covered.get(k) ?? 0, k).toBeGreaterThan(0)
  })

  it('menajer kartı: söylenen bedel ve net gelir artışı = işe alınca gerçekleşen', () => {
    const { g, days } = makeGame({ seed: 7, money: 5_000, totalEarned: 3e6 })
    g.career.isEntrepreneur = true
    let seen = 0
    for (let step = 0; step < 300 && seen < 2; step++) {
      // koçun önerisini uygula (menajer olmayanları), menajer kartı çıkınca onu sına
      const cards = computeNextActions(g)
      const mc = cards.find((c) => c.id === 'hire_manager')
      if (mc && mc.target.kind === 'tab') {
        const firmId = String(mc.target.sub).split(':')[2]!
        const name = String(mc.params.manager)
        const def = NAMED_MANAGERS.find((m) => managerDisplayName(m) === name)!
        expect(def, `menajer bulunamadı: ${name}`).toBeTruthy()
        const need = mc.money.cost!
        if (g.money >= need + 10) {
          const net0 = g.baselineIncomePerDay() - g.assignedManagerDailySalary()
          const m = measure(g, () => g.assignFirmManager(firmId, def.id))
          expect(m.result.ok).toBe(true)
          expect(Math.abs(m.spent - need)).toBeLessThanOrEqual(1)
          const net1 = g.baselineIncomePerDay() - g.assignedManagerDailySalary()
          expect(near(net1 - net0, mc.money.income!, 1e-6, 1.5), `menajer kartı +${mc.money.income}, gerçek +${net1 - net0}`).toBe(true)
          seen++
          continue
        }
      }
      const c = cards.find((x) => x.ready && x.inPlace && EXEC_KINDS.has(x.target.kind) && (x.money.cost ?? Infinity) <= g.money)
      if (c) execute(g, c)
      else days(2)
    }
    expect(seen).toBeGreaterThan(0)
  })
})
