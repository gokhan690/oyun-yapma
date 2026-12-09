/**
 * ESKİ KAYIT DOSYALARI: gerçek eski canlı yapılardan (02147e6 = v4 canlı, sıfırlamalı IPO + franchise + modernize;
 * dbf5ecf = ilk sıfırlamasız IPO canlı) üretilmiş ham localStorage kayıtları, GÜNCEL yapıda yüklenir.
 * Üretici: tests/fixtures/gen/make-saves.mjs (başlığında kullanım var).
 */
import { describe, it, expect, beforeAll, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { storage, setWall } from '../helpers/game'
import type { GameState as GS } from '../../src/game/GameState'
import type { SaveManager as SMType } from '../../src/security/SaveManager'

interface Fixture {
  name: string
  build: string
  savedAtWall: number
  saveKey: string
  raw: string
  facts: {
    money: number; incomePerDay: number; units: Record<string, number>; totalUnits: number
    namedManagers: string[]; assignments: Record<string, string>; upgrades: string[]
    firmUpgrades: Record<string, string[]>; firmLevels: Record<string, number>
    ipoCount: number; prestigePoints: number; lifetimePrestige: number
    cities: string[]; branches: string[]; franchises: string[]
    kids: number; spouse: string | null; enemy: string | null; loan: number; deposit: number; totalEarned: number
  }
}

const dir = fileURLToPath(new URL('../fixtures/saves/', import.meta.url))
const FILES = readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
const FIX: Fixture[] = FILES.map((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Fixture)

interface Engine { GameState: typeof GS; SaveManager: typeof SMType }

/**
 * Motor modülleri TAZE yüklenir (vi.resetModules): dateUtils içindeki "görülen en büyük duvar saati" işareti geri alınamaz;
 * her fixture kendi kayıt anına (+5 sn) dönebilsin diye ayrı modül grafiğinde çalışır. Kayıt anındaki takvim/hafta olayları
 * (hafta sonu, haftalık etkinlik) böylece yüklemede de aynıdır → gelir karşılaştırması adil.
 */
async function freshEngine(): Promise<Engine> {
  vi.resetModules()
  const { GameState } = await import('../../src/game/GameState')
  const { SaveManager } = await import('../../src/security/SaveManager')
  return { GameState, SaveManager }
}

function loadFixture(E: Engine, fx: Fixture): { g: GS; r: ReturnType<SMType['load']>; sm: SMType } {
  storage().clear()
  setWall(fx.savedAtWall + 5_000)
  storage().setItem(fx.saveKey, fx.raw)
  const g = new E.GameState()
  const sm = new E.SaveManager()
  const r = sm.load(g)
  return { g, r, sm }
}

describe('eski kayıt dosyaları: envanter', () => {
  it('beklenen 9 dosya var (02147e6: early/mid/rich; dbf5ecf: early/mid/rich/ipo1/ipo3/ipo8)', () => {
    expect(FILES).toEqual([
      '02147e6-early.json', '02147e6-mid.json', '02147e6-rich.json',
      'dbf5ecf-early.json', 'dbf5ecf-ipo1.json', 'dbf5ecf-ipo3.json', 'dbf5ecf-ipo8.json', 'dbf5ecf-mid.json', 'dbf5ecf-rich.json',
    ])
  })
})

for (const fx of FIX) {
  const id = `${fx.build}-${fx.name}`
  describe(`eski kayıt ${id}`, () => {
    let E: Engine
    beforeAll(async () => { E = await freshEngine() })
    it('hata vermeden yüklenir', () => {
      const { r } = loadFixture(E, fx)
      expect(r.ok, `yükleme: ${r.reason ?? ''}`).toBe(true)
    })

    it('firma adetleri, menajerler, atamalar, yükseltmeler korunur', () => {
      const { g } = loadFixture(E, fx)
      const f = fx.facts
      for (const [pid, n] of Object.entries(f.units)) expect(g.producers[pid] ?? 0, `${pid} adedi`).toBeGreaterThanOrEqual(n)
      const total = Object.values(g.producers).reduce((a, b) => a + b, 0)
      expect(total).toBeGreaterThanOrEqual(f.totalUnits)
      expect(g.namedManagers.map((m) => m.id).sort()).toEqual(expect.arrayContaining(f.namedManagers))
      for (const [firm, mid] of Object.entries(f.assignments)) expect(g.firmManagerAssignments[firm], `${firm} menajeri`).toBe(mid)
      for (const u of f.upgrades) expect(g.purchasedUpgrades.has(u), `yükseltme ${u}`).toBe(true)
      for (const [firm, ups] of Object.entries(f.firmUpgrades)) for (const u of ups) expect(g.firmUpgradesPurchased(firm)).toContain(u)
      for (const [firm, lv] of Object.entries(f.firmLevels)) expect(g.producerLevel(firm), `${firm} seviyesi`).toBeGreaterThanOrEqual(lv)
      const vals = Object.values(g.firmManagerAssignments)
      expect(new Set(vals).size).toBe(vals.length)
    })

    it('IPO turları, şehirler, aile, kredi korunur', () => {
      const { g } = loadFixture(E, fx)
      const f = fx.facts
      expect(g.ipoCount).toBe(f.ipoCount)
      expect(g.lifetimePrestige).toBeGreaterThanOrEqual(f.lifetimePrestige)
      for (const c of f.cities) expect(g.cities.unlocked, `şehir ${c}`).toContain(c)
      expect(g.dynasty.children.length).toBe(f.kids)
      expect(g.dynasty.spouseName ?? null).toBe(f.spouse)
      expect(g.mentorEnemy.enemyId ?? null).toBe(f.enemy)
      expect(Math.floor(g.bank.loan)).toBe(f.loan)
      // Şubeler (dbf5ecf+): açık şubeler duruyor
      const have = new Set((g.cities.branches ?? []).map((b) => `${b.cityId}:${b.producerId}:${b.level}`))
      for (const b of f.branches) expect(have.has(b), `şube ${b}`).toBe(true)
    })

    it('günlük gelir kayıt anındakinden AZ değil (aynı an, geçici güçlendirmeler hariç)', () => {
      const { g } = loadFixture(E, fx)
      const now = g.baselineIncomePerDay()
      expect(now, `kayıt anı ${fx.facts.incomePerDay}/gün, şimdi ${Math.round(now)}/gün`).toBeGreaterThanOrEqual(fx.facts.incomePerDay * 0.999)
    })

    it('franchise şubeleri (sıfırlamalı IPO yapısı) kaybolmaz', () => {
      const { g } = loadFixture(E, fx)
      expect((g.franchises ?? []).map((b) => `${b.city}:${b.producerId}`).sort()).toEqual(fx.facts.franchises)
    })

    it('iade kalemleri (emekli dükkân + modernizasyon): kasa/puan farkı = iade toplamı, yalnız bir kez', () => {
      const a = loadFixture(E, fx)
      const refund = a.g.pendingMigrationRefund()
      const moneyItems = (refund?.items ?? []).filter((i) => i.currency === 'money').reduce((n, i) => n + i.amount, 0)
      const ppItems = (refund?.items ?? []).filter((i) => i.currency === 'prestige').reduce((n, i) => n + i.amount, 0)
      // Yükleme anında geçen süre yok (tick çalışmadı): kasa = kayıt anı + iade
      expect(Math.floor(a.g.money)).toBe(Math.floor(fx.facts.money + moneyItems))
      expect(a.g.prestigePoints).toBe(fx.facts.prestigePoints + ppItems)
      expect(refund?.total ?? 0).toBe(moneyItems)
      // Modernizasyon/dükkân izi olan kayıtta iade gerçekten çıkar (testin boş geçmemesi için)
      if (fx.name === 'rich' && fx.build === '02147e6') {
        expect(moneyItems).toBeGreaterThan(0)
        expect(ppItems).toBeGreaterThan(0)
      }
      a.g.ackMigrationRefund()
      a.sm.save(a.g)
      const g2 = new E.GameState()
      new E.SaveManager().load(g2)
      expect(g2.pendingMigrationRefund()).toBeNull()
      expect(g2.prestigePoints).toBe(a.g.prestigePoints)
      expect(Math.floor(g2.money)).toBe(Math.floor(a.g.money))
    })

    it('göç/iade bir kez uygulanır: ikinci yükleme para/PP eklemez, durum aynı', () => {
      const a = loadFixture(E, fx)
      const refund1 = a.g.pendingMigrationRefund()
      const ppAfter1 = a.g.prestigePoints
      a.g.ackMigrationRefund()
      a.sm.save(a.g)
      // aynı depodan yeniden yükle
      const g2 = new E.GameState()
      const r2 = new E.SaveManager().load(g2)
      expect(r2.ok).toBe(true)
      expect(g2.pendingMigrationRefund(), 'iade ikinci kez verilmemeli').toBeNull()
      expect(Math.floor(g2.money)).toBe(Math.floor(a.g.money))
      expect(g2.prestigePoints).toBe(ppAfter1)
      expect(g2.producers).toEqual(a.g.producers)
      expect(g2.baselineIncomePerDay()).toBe(a.g.baselineIncomePerDay())
      // İade varsa nakit eklenmiştir (kayıt anı paraya göre ≥)
      if (refund1 && refund1.total > 0) expect(a.g.money).toBeGreaterThan(fx.facts.money - 1)
    })

    it('ham kayıt iki kez art arda yüklenince (kaydetmeden) aynı sonuç (göç idempotent)', () => {
      const a = loadFixture(E, fx)
      storage().clear()
      storage().setItem(fx.saveKey, fx.raw)
      const g2 = new E.GameState()
      new E.SaveManager().load(g2)
      expect(g2.producers).toEqual(a.g.producers)
      expect(Math.floor(g2.money)).toBe(Math.floor(a.g.money))
      expect(g2.baselineIncomePerDay()).toBe(a.g.baselineIncomePerDay())
      expect(g2.ipoCount).toBe(a.g.ipoCount)
    })

    it('yüklenen oyun oynanabilir: 3 gün ilerler, NaN/negatif para yok', () => {
      const { g } = loadFixture(E, fx)
      const before = g.money
      expect(Number.isFinite(before)).toBe(true)
      // doğrudan gerçek döngüyle 3 gün
      const prevRaf = globalThis.requestAnimationFrame
      let cb: ((n: number) => void) | null = null
      globalThis.requestAnimationFrame = ((f: (n: number) => void) => { cb = f; return 1 }) as typeof requestAnimationFrame
      const pn = performance.now
      let t = 0
      performance.now = () => t
      g.startTick()
      for (let i = 0; i < 36; i++) { t += 1000; const f = cb; cb = null; f?.(t) }
      performance.now = pn
      globalThis.requestAnimationFrame = prevRaf
      g.stopTick()
      expect(Number.isFinite(g.money)).toBe(true)
      expect(g.money).toBeGreaterThanOrEqual(0)
    })
  })
}
