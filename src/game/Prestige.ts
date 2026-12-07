export const PRESTIGE_THRESHOLD = 10_000_000

/** Her IPO sonrası eşik katlanarak artar: 10M → 20M → 40M … */
export function ipoThreshold(ipoCount = 0): number {
  return PRESTIGE_THRESHOLD * Math.pow(2, Math.max(0, ipoCount))
}

/**
 * ENG3-04: eşik kadar kazanınca 1 puan, her ikiye katlanışta +1 puan (logaritmik). Eskiden karekök
 * idi: uzun koşuda (ör. 4·10^15 kazanç) tek IPO 20 000 puan, yani ×200 kalıcı çarpan veriyordu.
 */
export function calcPrestigePoints(totalEarned: number, ipoCount = 0): number {
  const threshold = ipoThreshold(ipoCount)
  if (totalEarned < threshold) return 0
  return 1 + Math.floor(Math.log2(totalEarned / threshold))
}

export function prestigeMultiplier(prestigePoints: number): number {
  return 1 + prestigePoints * 0.01
}

export function canPrestige(totalEarned: number, ipoCount = 0): boolean {
  return calcPrestigePoints(totalEarned, ipoCount) > 0
}
