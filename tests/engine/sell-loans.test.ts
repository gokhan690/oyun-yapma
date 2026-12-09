/**
 * Satış + geri alma, krediler, iflas + toparlanma: "söylenen = gerçekleşen".
 */
import { describe, it, expect } from 'vitest'
import { makeGame, giveFirms, measure, advanceWall } from '../helpers/game'
import type { GameState } from '../helpers/game'
import { NAMED_MANAGERS } from '../../src/game/NamedManagers'

const FIRMS = { stajyer: 12, berber: 12, firin: 10, otel: 8, robot: 8, kafe: 6, kripto: 5, mobil_app: 5, holding: 3 }

function rich() {
  const gm = makeGame({ money: 1e6 })
  giveFirms(gm.g, FIRMS)
  gm.g.money = 1e12
  return gm
}

function assignAnyManager(g: GameState, firm: string): string | null {
  for (const m of NAMED_MANAGERS) {
    if (m.role !== 'economic') continue
    for (let i = 0; i < 6; i++) {
      const st = g.managerHireStatus(firm, m.id)
      if (st.canAssign) return g.assignFirmManager(firm, m.id).ok ? m.id : null
      if (st.code !== 'firm_level_required') break
      g.levelUpFirm(firm)
    }
  }
  return null
}

describe('satış', () => {
  it('kısmi satış: iade ve gelir kaybı önizleme ile aynı', () => {
    const { g } = rich()
    for (const n of [1, 3, 7]) {
      const pv = g.sellProducerPreview('berber', n)
      const m = measure(g, () => g.sellProducer('berber', n))
      expect(m.result).toBe(true)
      expect(m.credited, `satış iadesi (${n} adet)`).toBe(pv.refund)
      expect(g.producers.berber).toBe(pv.remaining)
      expect(Math.round(g.producerIncome(PRODUCER('berber')))).toBe(pv.incomeAfter)
      g.dismissUndo()
    }
  })

  it('satış + geri alma: birimler aynen döner; para yalnız geri alma ücreti kadar eksilir (iade geri çekilir)', () => {
    const { g } = rich()
    const before = g.producers.berber
    const m0 = g.money
    expect(g.sellProducer('berber', 4)).toBe(true)
    const u = g.pendingUndo!
    expect(u.kind).toBe('sell_producer')
    expect(g.producers.berber).toBe(before - 4)
    expect(g.executeUndo()).toBe(true)
    expect(g.producers.berber).toBe(before)
    expect(g.money).toBe(m0 - u.cost)
    expect(g.pendingUndo).toBeNull()
  })

  it('firma tamamen satılıp geri alınınca atanmış menajer ve genel menajer/otomatik alım aynen döner', () => {
    const { g } = rich()
    const firm = 'berber'
    const mid = assignAnyManager(g, firm)
    expect(mid).toBeTruthy()
    const assignedBefore = g.firmAssignedManager(firm)
    const total = g.producers[firm]
    const m0 = g.money
    expect(g.sellProducer(firm, total)).toBe(true)
    expect(g.firmAssignedManager(firm)).toBeUndefined()
    expect(g.isNamedManagerHired(mid!)).toBe(true) // işe alınmış kalır (boşta)
    const u = g.pendingUndo!
    expect(g.executeUndo()).toBe(true)
    expect(g.producers[firm]).toBe(total)
    expect(g.firmAssignedManager(firm)).toBe(assignedBefore)
    expect(g.money).toBe(m0 - u.cost)
    // Menajer iki yerde değil
    const vals = Object.values(g.firmManagerAssignments)
    expect(new Set(vals).size).toBe(vals.length)
  })

  it('geri alma süresi dolunca (25 sn) alınamaz; para ve birim değişmez', () => {
    const { g } = rich()
    g.sellProducer('berber', 2)
    const m = g.money
    const n = g.producers.berber
    advanceWall(26_000)
    expect(g.executeUndo()).toBe(false)
    expect(g.money).toBe(m)
    expect(g.producers.berber).toBe(n)
  })

  it('satılamayan miktar: sahip olunandan fazla satış reddedilir', () => {
    const { g } = rich()
    const m = g.money
    expect(g.sellProducer('berber', 999)).toBe(false)
    expect(g.sellProducer('berber', 0)).toBe(false)
    expect(g.money).toBe(m)
  })
})

import { PRODUCER_BY_ID } from '../helpers/game'
function PRODUCER(id: string) { return PRODUCER_BY_ID.get(id)! }

describe('krediler', () => {
  it('kredi al: alınan tutar tam kasaya girer, borç tam o kadar artar; limit aşılamaz', () => {
    const { g } = rich()
    g.money = 1000
    const cap = g.maxAvailableLoan()
    expect(cap).toBeGreaterThan(0)
    const m = measure(g, () => g.bankTakeLoan(cap / 2))
    expect(m.result).toBe(true)
    expect(m.credited).toBe(Math.floor(cap / 2))
    expect(g.bank.loan).toBe(Math.floor(cap / 2))
    // limit aşımı reddedilir
    const before = { m: g.money, l: g.bank.loan }
    expect(g.bankTakeLoan(cap * 10)).toBe(false)
    expect(g.money).toBe(before.m)
    expect(g.bank.loan).toBe(before.l)
  })

  it('kredi öde: ödenen = düşen borç = çıkan para; fazlası borçla sınırlı; yetersiz bakiye kırpılır', () => {
    const { g } = rich()
    g.bankTakeLoan(g.maxAvailableLoan() / 2)
    const debt = g.bank.loan
    const m = measure(g, () => g.bankRepayLoan(debt / 2))
    expect(m.result).toBe(true)
    expect(m.spent).toBe(Math.floor(debt / 2))
    expect(g.bank.loan).toBe(debt - Math.floor(debt / 2))
    // borçtan fazla ödeme → borç kadar çıkar
    const left = g.bank.loan
    const m2 = measure(g, () => g.bankRepayLoan(left * 5))
    expect(m2.spent).toBe(left)
    expect(g.bank.loan).toBe(0)
    // borç yokken ödeme reddedilir
    expect(g.bankRepayLoan(100)).toBe(false)
    // para yoksa ödeme kırpılır
    g.bankTakeLoan(g.maxAvailableLoan() / 2)
    const d2 = g.bank.loan
    g.money = 50
    g.bankRepayLoan(d2)
    expect(g.bank.loan).toBe(d2 - 50)
    expect(g.money).toBe(0)
  })

  it('mevduat: yatır/çek tam tutar; kazanç sayılmaz', () => {
    const { g } = rich()
    const te = g.totalEarned
    const m = measure(g, () => g.bankDeposit(1_000_000))
    expect(m.result).toBe(true)
    expect(m.spent).toBe(1_000_000)
    expect(g.bank.deposit).toBe(1_000_000)
    const w = measure(g, () => g.bankWithdraw(400_000))
    expect(w.credited).toBe(400_000)
    expect(g.totalEarned).toBe(te)
  })
})

describe('iflas + toparlanma', () => {
  function bankrupt() {
    const gm = rich()
    const { g } = gm
    g.bankTakeLoan(g.maxAvailableLoan() / 2)
    g.bankDeposit(5_000_000)
    advanceWall(48 * 3_600_000) // iflas bekleme süresi
    return gm
  }

  it('rapordaki kayıplar gerçek kayıplarla birebir; kurtarma önizlemesi = kredilenen', () => {
    const { g } = bankrupt()
    const prod0 = { ...g.producers }
    const dep0 = g.bank.deposit
    const loan0 = g.bank.loan
    const m0 = g.money
    g.resolveBankruptcy('test')
    expect(g.bankruptcyCount).toBe(1)
    const r = g.bankruptcyReport!
    expect(r).toBeTruthy()
    // İşletme kaybı: el konulan birim değeri; birimler gerçekten düştü
    const seizedUnits = Object.keys(prod0).filter((k) => (g.producers[k] ?? 0) < prod0[k]!)
    expect(seizedUnits.length).toBeGreaterThan(0)
    expect(r.loanBefore).toBe(loan0)
    expect(r.loanAfter).toBe(g.bank.loan)
    expect(r.depositLoss).toBe(dep0 - g.bank.deposit)
    expect(r.loss).toBe(r.portfolioLoss + r.depositLoss + r.bondLoss + r.businessLoss)
    // Tasfiye nakdi eklendi
    expect(g.money - m0).toBe(r.portfolioSold)
    // Kurtarma: gösterilen = kredilenen; havuz = kayıp × 0.85
    expect(g.hasPendingBankruptcyRecovery()).toBe(true)
    expect(g.bankruptcyRecoveryPool).toBe(Math.floor(r.loss * 0.85))
    const shown = g.bankruptcyRecoveryPreview(1)
    const unitsShown = g.bankruptcyRecoveryUnitsPreview(1)
    const unitsBefore = { ...g.producers }
    const m = measure(g, () => g.claimBankruptcyRecovery(1))
    expect(m.result).toBe(shown)
    expect(m.credited).toBe(shown)
    for (const u of unitsShown) expect((g.producers[u.id] ?? 0) - (unitsBefore[u.id] ?? 0)).toBe(u.units)
    expect(g.hasPendingBankruptcyRecovery()).toBe(false)
    // ikinci talep: 0
    expect(g.claimBankruptcyRecovery(1)).toBe(0)
  })

  it('reklamlı toparlanma (×çarpan): gösterilen nakit ve birim = gerçek', () => {
    const { g } = bankrupt()
    g.resolveBankruptcy('test')
    const mult = 2
    const shown = g.bankruptcyRecoveryPreview(mult)
    const unitsShown = g.bankruptcyRecoveryUnitsPreview(mult)
    const before = { ...g.producers }
    const m = measure(g, () => g.claimBankruptcyRecovery(mult))
    expect(m.credited).toBe(shown)
    for (const u of unitsShown) expect((g.producers[u.id] ?? 0) - (before[u.id] ?? 0)).toBe(u.units)
  })

  it('bekleme süresi içinde ikinci iflas olmaz', () => {
    const { g } = bankrupt()
    g.resolveBankruptcy('a')
    const c = g.bankruptcyCount
    g.resolveBankruptcy('b')
    expect(g.bankruptcyCount).toBe(c)
  })
})
