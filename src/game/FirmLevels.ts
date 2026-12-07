import { producerEconomyMult, producerCostExtraMult, type ProducerDef } from './Economy'

/**
 * Firma seviye sistemi (Karar 7-9): tıklama yerine işletme geliştirme.
 * Her firma 1→5 seviye alır; her seviye gelir bonusu verir, maliyeti artar.
 */

export const FIRM_MAX_LEVEL = 5

/** Seviye başına kümülatif gelir çarpanı (Lv1 = baz) */
const LEVEL_INCOME_MULT: Record<number, number> = {
  1: 1.0,
  2: 1.10,
  3: 1.25,
  4: 1.45,
  5: 1.70,
}

/** Firma seviyesinin gelir çarpanı */
export function firmLevelIncomeMult(level: number): number {
  const lv = Math.max(1, Math.min(FIRM_MAX_LEVEL, Math.floor(level)))
  return LEVEL_INCOME_MULT[lv] ?? 1
}

/** Bir sonraki seviyenin etiketi (UI) */
export function firmLevelBonusLabel(nextLevel: number): string {
  const lv = Math.max(2, Math.min(FIRM_MAX_LEVEL, nextLevel))
  const pct = Math.round((LEVEL_INCOME_MULT[lv]! - 1) * 100)
  if (lv === FIRM_MAX_LEVEL) return `Maks seviye · +%${pct} gelir + özel bonus`
  return `+%${pct} toplam gelir`
}

/**
 * Bir firmayı bir seviye yükseltmenin maliyeti.
 * Sahip olunan adet ve mevcut seviyeye göre ölçeklenir.
 */
export function firmLevelUpCost(def: ProducerDef, currentLevel: number, owned: number): number {
  const nextLevel = currentLevel + 1
  if (nextLevel > FIRM_MAX_LEVEL) return Infinity

  return Math.floor(
    def.baseCost *
    producerEconomyMult(def) *
    producerCostExtraMult(def) *
    0.05 *
    Math.max(1, owned) *
    Math.pow(2.4, currentLevel - 1)
  )
}

/**
 * Sektör verimliliği (geç oyun para sink'i, tekrarlanabilir ama sınırlı): her firma tier'ı 0..100 seviye alır.
 * Her seviye o tier'daki tüm firmalara +%0.5 gelir verir (en fazla +%50). Maliyet tier'ın mevcut günlük gelirine
 * bağlıdır: (seviye+1) × 0.3 günlük gelir. Ödenen tutar varlık sayılır (servet değişmez, yalnız gelir artar).
 */
export const TIER_EFFICIENCY_MAX_LEVEL = 100
/** Geç oyun: sektör verimliliği bu toplam kazanç eşiğinden sonra açılır (erken oyunu değiştirmez). */
export const TIER_EFFICIENCY_UNLOCK_EARNED = 100_000_000
export const TIER_EFFICIENCY_STEP = 0.005
export const TIER_EFFICIENCY_COST_DAYS = 0.3

/** Tier verimliliğinin gelir çarpanı */
export function tierEfficiencyMultFor(level: number): number {
  const lv = Math.max(0, Math.min(TIER_EFFICIENCY_MAX_LEVEL, Math.floor(level)))
  return 1 + lv * TIER_EFFICIENCY_STEP
}

/** Bir sonraki tier verimliliği seviyesinin fiyatı (maks seviyede Infinity). */
export function tierEfficiencyCost(tierIncomePerDay: number, currentLevel: number): number {
  if (currentLevel >= TIER_EFFICIENCY_MAX_LEVEL) return Infinity
  return Math.ceil(tierIncomePerDay * TIER_EFFICIENCY_COST_DAYS * (currentLevel + 1))
}

/** Firma maks seviyede mi? */
export function isFirmMaxLevel(level: number): boolean {
  return level >= FIRM_MAX_LEVEL
}
