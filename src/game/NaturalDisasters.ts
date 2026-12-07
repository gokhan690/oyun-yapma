import type { CityId } from './ExpansionMap'

export type DisasterId = 'earthquake' | 'flood' | 'storm'

export interface DisasterDef {
  id: DisasterId
  title: string
  emoji: string
  affectedCities: CityId[]
  baseDamage: number
}

export const DISASTERS: DisasterDef[] = [
  { id: 'earthquake', title: 'Deprem', emoji: '⚡', affectedCities: ['izmir', 'istanbul'], baseDamage: 180_000 },
  { id: 'flood', title: 'Sel', emoji: '🌊', affectedCities: ['ankara', 'izmir', 'london'], baseDamage: 120_000 },
  { id: 'storm', title: 'Fırtına', emoji: '🌪️', affectedCities: ['istanbul', 'london', 'dubai'], baseDamage: 95_000 },
]

export function pickDisaster(activeCity: CityId): DisasterDef | null {
  const candidates = DISASTERS.filter((d) => d.affectedCities.includes(activeCity))
  if (candidates.length === 0) return null
  return candidates[Math.floor(Math.random() * candidates.length)]!
}

/**
 * H3-09: zarar oyuncunun ÖLÇEĞİNE göre (günlük gelirin ~3 katı, taban/üst sınır tanımla) hesaplanır; sabit
 * ₺47K–90K tabanı yok. `insured` ise kayıp 0'dır ama `disasterRawLoss` "karşılanan" tutar olarak gösterilir.
 */
export function disasterRawLoss(base: number, incomePerDay: number): number {
  return Math.floor(Math.max(0, Math.min(base * 2, incomePerDay * 3)))
}

/** Hiçbir afet nakdin bu oranından fazlasını almaz (yaşam olaylarının COMFORT-21 sınırıyla aynı). */
export const DISASTER_MAX_CASH_SHARE = 0.4

export function disasterDamage(base: number, incomePerDay: number, insured: boolean, cash = Infinity): number {
  if (insured) return 0
  return Math.floor(Math.min(disasterRawLoss(base, incomePerDay), Math.max(0, cash) * DISASTER_MAX_CASH_SHARE))
}
