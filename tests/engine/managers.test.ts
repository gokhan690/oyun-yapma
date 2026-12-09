/**
 * "Gösterilen = tahsil edilen = kazanılan" — isimli menajerler: işe alma, atama, taşıma, geri çekme, işten çıkarma.
 * Arayüz önizlemesi: managerHireStatus + previewManagerChange (RefManagersSheet).
 * Net gelir = incomePerDay() − assignedManagerDailySalary() (günlük settlement'ın gerçekten kestiği).
 */
import { describe, it, expect } from 'vitest'
import { makeGame, measure, giveFirms } from '../helpers/game'
import type { GameState } from '../helpers/game'
import { NAMED_MANAGERS } from '../../src/game/NamedManagers'

const FIRMS = { stajyer: 12, berber: 12, firin: 10, otel: 8, robot: 8, kafe: 6, kripto: 5, mobil_app: 5, holding: 3 }

function rich() {
  const gm = makeGame({ money: 1e6 })
  giveFirms(gm.g, FIRMS)
  gm.g.money = 1e12
  return gm
}

const net = (g: GameState): number => g.baselineIncomePerDay() - g.assignedManagerDailySalary()

/** Verilen menajer için işe alınabilir ilk firmayı bul (gerekirse firma seviyesini yükselt). */
function findPair(g: GameState, avoidFirms: string[] = [], avoidMgrs: string[] = []): { mid: string; firm: string } {
  for (const m of NAMED_MANAGERS) {
    if (m.role !== 'economic' || avoidMgrs.includes(m.id)) continue
    for (const firm of Object.keys(FIRMS)) {
      if (avoidFirms.includes(firm)) continue
      for (let lvl = 0; lvl < 6; lvl++) {
        const st = g.managerHireStatus(firm, m.id)
        if (st.canAssign && st.netDailyDelta > 0) return { mid: m.id, firm }
        if (st.code !== 'firm_level_required') break
        g.levelUpFirm(firm)
      }
    }
  }
  throw new Error('uygun menajer/firma çifti bulunamadı')
}

describe('menajer işe alma + atama', () => {
  it('ilk atama: işe alım bedeli tam bir kez, net gelir artışı = önizleme', () => {
    const { g } = rich()
    const { mid, firm } = findPair(g)
    const st = g.managerHireStatus(firm, mid)
    const pv = g.previewManagerChange(mid, firm)
    expect(pv.ok).toBe(true)
    expect(pv.kind).toBe('assign')
    expect(st.reassignFee).toBe(0)
    expect(pv.hireCost).toBe(st.hireCost)
    const netBefore = net(g)
    expect(Math.round(netBefore)).toBe(pv.netBefore)
    const m = measure(g, () => g.assignFirmManager(firm, mid))
    expect(m.result).toEqual({ ok: true, reason: 'ok' })
    expect(m.spent, 'işe alım bedeli bir kez').toBe(st.hireCost)
    expect(g.isNamedManagerHired(mid)).toBe(true)
    expect(g.namedManagerAssignedFirm(mid)).toBe(firm)
    expect(g.firmAssignedManager(firm)).toBe(mid)
    // Önizlenen net gelir = gerçek net gelir (yuvarlama ±1).
    expect(Math.abs(net(g) - pv.netAfter)).toBeLessThanOrEqual(1.5)
    expect(Math.abs((net(g) - netBefore) - st.netDailyDelta)).toBeLessThanOrEqual(1.5)
    expect(Math.abs(g.assignedManagerDailySalary() - st.salaryPerDay)).toBeLessThanOrEqual(1.5)
  })

  it('aynı menajer iki firmada olamaz; aynı firmada iki menajer olamaz; reddedilince para değişmez', () => {
    const { g } = rich()
    const a = findPair(g)
    expect(g.assignFirmManager(a.firm, a.mid).ok).toBe(true)
    const b = findPair(g, [a.firm], [a.mid])
    expect(g.assignFirmManager(b.firm, b.mid).ok).toBe(true)
    const m0 = g.money
    const r0 = g.assignFirmManager(b.firm, a.mid)
    expect(r0.ok).toBe(false)
    // a.mid başka bir boş firmaya
    const spare = Object.keys(FIRMS).find((f) => !g.firmAssignedManager(f))!
    const r = g.assignFirmManager(spare, a.mid)
    expect(r.ok).toBe(false)
    expect(r.reason === 'assigned_elsewhere' || r.reason === 'not_eligible' || r.reason === 'firm_level_required').toBe(true)
    expect(g.money).toBe(m0)
    // Değişmez: hiçbir menajer iki firmada değil.
    const vals = Object.values(g.firmManagerAssignments)
    expect(new Set(vals).size).toBe(vals.length)
  })

  it('para yetmiyor: işe alım reddedilir, durum değişmez', () => {
    const { g } = rich()
    const { mid, firm } = findPair(g)
    g.money = 10
    const r = g.assignFirmManager(firm, mid)
    expect(r.ok).toBe(false)
    expect(g.money).toBe(10)
    expect(g.isNamedManagerHired(mid)).toBe(false)
    expect(g.firmAssignedManager(firm)).toBeUndefined()
  })

  it('geri çek: bedel yok, net gelir önizlemedeki gibi; yedekte maaş yok; tekrar atama yalnız yeniden görevlendirme ücreti', () => {
    const { g } = rich()
    const { mid, firm } = findPair(g)
    g.assignFirmManager(firm, mid)
    const pv = g.previewManagerChange(mid, null)
    expect(pv.ok).toBe(true)
    expect(pv.kind).toBe('bench')
    expect(pv.fee).toBe(0)
    const m = measure(g, () => g.takeBackNamedManager(mid))
    expect(m.result).toBe(true)
    expect(m.spent).toBe(0)
    expect(Math.abs(net(g) - pv.netAfter)).toBeLessThanOrEqual(1.5)
    expect(g.assignedManagerDailySalary()).toBe(0)
    expect(g.isNamedManagerHired(mid)).toBe(true)
    // yedekten tekrar ata
    const fee = g.managerReassignFee(mid)
    const pv2 = g.previewManagerChange(mid, firm)
    expect(pv2.fee).toBe(fee)
    expect(pv2.hireCost).toBe(0)
    const m2 = measure(g, () => g.assignFirmManager(firm, mid))
    expect(m2.result.ok).toBe(true)
    expect(m2.spent, 'yalnız yeniden görevlendirme ücreti (işe alım bedeli tekrar ödenmez)').toBe(fee)
    expect(Math.abs(net(g) - pv2.netAfter)).toBeLessThanOrEqual(1.5)
  })

  it('taşı: ücret bir kez, net gelir önizleme; eski firmada menajer kalmaz', () => {
    const { g } = rich()
    // Taşınabilir (menajer, kaynak firma, hedef firma) üçlüsünü bul: gerçek atama + gerçek önizleme.
    let a: { mid: string; firm: string } | null = null
    let target: string | null = null
    outer: for (const m of NAMED_MANAGERS) {
      if (m.role !== 'economic') continue
      for (const f1 of Object.keys(FIRMS)) {
        if (!g.managerHireStatus(f1, m.id).canAssign) continue
        g.assignFirmManager(f1, m.id)
        for (const f2 of Object.keys(FIRMS)) {
          if (f2 !== f1 && g.previewManagerChange(m.id, f2).ok) { a = { mid: m.id, firm: f1 }; target = f2; break outer }
        }
        g.fireNamedManager(m.id)
      }
    }
    expect(a, 'taşınabilir menajer').toBeTruthy()
    expect(target, 'taşınabilir firma').toBeTruthy()
    a = a!
    const pv = g.previewManagerChange(a.mid, target!)
    expect(pv.kind).toBe('move')
    const m = measure(g, () => g.moveNamedManager(a.mid, target!))
    expect(m.result).toEqual({ ok: true, reason: 'ok' })
    expect(m.spent, 'taşıma ücreti bir kez').toBe(pv.fee)
    expect(g.firmAssignedManager(a.firm)).toBeUndefined()
    expect(g.firmAssignedManager(target!)).toBe(a.mid)
    expect(Math.abs(net(g) - pv.netAfter)).toBeLessThanOrEqual(1.5)
    const vals = Object.values(g.firmManagerAssignments)
    expect(new Set(vals).size).toBe(vals.length)
  })

  it('işten çıkar: bedel yok, iade yok; menajer kadrodan silinir; net gelir önizleme', () => {
    const { g } = rich()
    const { mid, firm } = findPair(g)
    g.assignFirmManager(firm, mid)
    g.dismissUndo()
    const pv = g.previewManagerChange(mid, null)
    const m = measure(g, () => g.fireNamedManager(mid))
    expect(m.result).toBe(true)
    expect(m.spent).toBe(0)
    expect(g.isNamedManagerHired(mid)).toBe(false)
    expect(g.firmAssignedManager(firm)).toBeUndefined()
    expect(Math.abs(net(g) - pv.netAfter)).toBeLessThanOrEqual(1.5)
    // yeniden almak işe alım bedelini yeniden öder
    const cost = g.namedManagerHireCost(mid)
    const m2 = measure(g, () => g.assignFirmManager(firm, mid))
    expect(m2.result.ok).toBe(true)
    expect(m2.spent).toBe(cost)
  })

  it('hireNamedManager (atamasız işe alma): bedel = namedManagerHireCost, geri alma ücreti ayrı', () => {
    const { g } = rich()
    const { mid } = findPair(g)
    const cost = g.namedManagerHireCost(mid)
    const m = measure(g, () => g.hireNamedManager(mid))
    expect(m.result).toBe(true)
    expect(m.spent).toBe(cost)
    expect(g.namedManagerAssignedFirm(mid)).toBeUndefined()
    expect(g.assignedManagerDailySalary()).toBe(0) // boşta menajer maaş almaz
    expect(g.hireNamedManager(mid)).toBe(false) // ikinci kez alınmaz
  })

  it('günlük settlement: kesilen maaş = gösterilen maaş; maaş yalnız atanmış menajerden', () => {
    const { g, days } = rich()
    const { mid, firm } = findPair(g)
    g.assignFirmManager(firm, mid)
    const salary = g.assignedManagerDailySalary()
    expect(salary).toBeGreaterThan(0)
    const sb = g.dailySettlementBreakdown()
    expect(sb.managerSalary).toBe(salary)
    const m0 = g.money
    days(1)
    // 1 gün: iş geliri − maaş (+ başka kalemler yok varsayımı: kariyer maaşı 0). Fark en fazla 1 günlük gelir kadar sapar.
    expect(g.money - m0).toBeGreaterThan(0)
  })
})
