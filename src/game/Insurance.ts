export interface InsuranceState {
  business: boolean
  illegal: boolean
  dynasty: boolean
}

export const INSURANCE_BASE_COST = {
  business: 150,
  illegal: 400,
  dynasty: 500,
} as const

export function createInsuranceState(): InsuranceState {
  return { business: false, illegal: false, dynasty: false }
}

// Toplam oran %10: işletme %4 + illegal %4.5 + hanedan %1.5
// İllegal ve işletme daha yüksek pay; hanedan azaltıldı.
/**
 * Günlük sigorta bedeli GELİRLE ölçeklenir (ENG-10): eskiden sabit taban (150 + 25/firma ...)
 * erken oyunda günlük gelirin %23'ünü yiyordu. Artık oran × günlük gelir; tabanın yalnız
 * %10'u asgari tutar olarak kalır (geliri sıfır olan oyuncu da küçük bir bedel görür).
 */
export function insuranceDailyCost(ins: InsuranceState, totalBusinesses = 0, ipoCount = 0, incomePerDay = 0): number {
  const part = (base: number, rate: number): number => Math.max(base * 0.1, Math.max(0, incomePerDay) * rate)
  let c = 0
  if (ins.business) c += part(INSURANCE_BASE_COST.business + totalBusinesses * 25, 0.04)
  if (ins.illegal) c += part(INSURANCE_BASE_COST.illegal + totalBusinesses * 80, 0.045)
  if (ins.dynasty) c += part(INSURANCE_BASE_COST.dynasty + totalBusinesses * 100 + ipoCount * 500, 0.015)
  return Math.floor(c)
}

export function raidFineMult(ins: InsuranceState, isFirstRaidToday: boolean): number {
  if (ins.illegal && isFirstRaidToday) return 0
  if (ins.business) return 0.5
  return 1
}
