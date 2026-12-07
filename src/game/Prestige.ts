/**
 * Halka arz (IPO) turları — hiçbir şeyi sıfırlamayan kilometre taşı.
 *
 * Tur N, "toplam kazanç" (ömür boyu kazanılan para; satın alma/satışla oynanamaz, asla düşmez)
 * eşiğe ulaşınca açılır. Eşikler geometrik merdiven: T(N) = ilk eşik × oran^(N-1).
 * Tur başına ödül sabit bir puan merdiveni: N. tur = N + 2 prestij puanı.
 */
/** Eski sürümde tamamlanan tur başına gelir çarpanı (eski kayıtlar korur). */
export const LEGACY_IPO_ROUND_INCOME = 1.15

export const IPO_LADDER = {
  /** 1. turun eşiği (toplam kazanç). */
  first: 100_000_000,
  /** Her turda eşiğin büyüme oranı. */
  ratio: 12,
  /** Tamamlanan tur başına kalıcı gelir çarpanı (tur sayısı üssü; prestij puanı çarpanına ek). */
  perRoundIncome: 1.02,
  /** Tamamlanan tur başına global çarpan yumuşak tavanının artışı. */
  softCapPerRound: 3,
}

/** Geriye dönük ad: 1. turun eşiği. */
export const PRESTIGE_THRESHOLD = IPO_LADDER.first

/** Tablo/liste ekranları için en çok gösterilecek tur sayısı. */
export const IPO_TABLE_ROUNDS = 15

/**
 * Sıradaki turun eşiği. `ipoCount` = tamamlanmış tur sayısı; yani (ipoCount + 1). turun eşiği döner.
 */
export function ipoThreshold(ipoCount = 0): number {
  return IPO_LADDER.first * Math.pow(IPO_LADDER.ratio, Math.max(0, Math.floor(ipoCount)))
}

/** N. turun (1'den başlar) temel prestij puanı: N + 2. */
export function ipoRoundPoints(round: number): number {
  return Math.max(0, Math.floor(round)) + 2
}

/**
 * Tamamlanmış `ipoCount` tur varken, ölçülen değer sıradaki turun eşiğine ulaştıysa o turun puanı; değilse 0.
 * (İlk parametre: ipoValue = toplam kazanç + eski kayıt dengesi.)
 */
export function calcPrestigePoints(value: number, ipoCount = 0): number {
  if (!(value >= ipoThreshold(ipoCount))) return 0
  return ipoRoundPoints(ipoCount + 1)
}

export function prestigeMultiplier(prestigePoints: number): number {
  return 1 + prestigePoints * 0.01
}

export function canPrestige(value: number, ipoCount = 0): boolean {
  return calcPrestigePoints(value, ipoCount) > 0
}
