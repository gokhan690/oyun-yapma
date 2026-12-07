import { producerEconomyMult, producerCostExtraMult, type ProducerDef } from './Economy'

/**
 * IPO2: teknoloji eskimesi kaldırıldı. Halka arz artık hiçbir şeyi sıfırlamadığı için "her turda eski firmalar
 * değer kaybeder, modernize ederek geri al" bir ilerleme vergisi olurdu. Çarpan her zaman 1'dir; fonksiyon
 * yalnız eski çağrılar derlensin diye durur.
 */
export function obsolescenceMult(_producerTier: number, _ipoCount: number): number {
  return 1
}

export const MODERNIZE_COST_BASE = 25_000

export function modernizeCost(def: ProducerDef, owned: number): number {
  return Math.floor(
    def.baseCost *
    producerEconomyMult(def) *
    producerCostExtraMult(def) *
    0.40 *
    Math.max(1, owned * 0.5)
  )
}
