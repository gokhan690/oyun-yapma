import { formatMoney } from './Economy'

export interface BankInterestSnapshot {
  depositGain: number
  bondGain: number
  loanCost: number
  net: number
  at: number
}

export interface BankState {
  deposit: number
  loan: number
  bonds: number
  lastInterestTick: number
  /** Son faiz ödemesinin duvar saati (epoch ms); yeniden yüklemede periyodu korur. */
  lastInterestWall?: number
  /** Kredinin alındığı oyun günü (kredi puanı çiftçiliğini önler). */
  loanTakenDay?: number
  creditScore: number
  bankruptcyCooldownUntil: number
  lastInterestSnapshot?: BankInterestSnapshot
}

export const INTEREST_TICK_MS = 60_000
export const IPO_START_BASE = 12_000
export const IPO_START_PER_POINT = 40_000
export const MAX_LOAN_RATIO = 0.35

export function createBankState(): BankState {
  return {
    deposit: 0,
    loan: 0,
    bonds: 0,
    // tick döngüsünün performance.now() ölçeğiyle karşılaştırılır; 0 = "henüz kurulmadı".
    lastInterestTick: 0,
    creditScore: 78,
    bankruptcyCooldownUntil: 0,
  }
}

export function depositRate(centralRate: number): number {
  return Math.max(0.01, centralRate * 0.82)
}

export function bondRate(centralRate: number): number {
  return Math.max(0.015, centralRate * 1.05)
}

export function loanRate(centralRate: number, creditScore: number): number {
  const risk = (100 - Math.min(100, Math.max(30, creditScore))) * 0.0008
  return Math.max(0.03, centralRate * 1.45 + risk)
}

/** Faiz tick başına uygulanan oran (INTEREST_TICK_MS = 1 dk gerçek zaman) */
export function perTickDepositRate(centralRate: number): number {
  return depositRate(centralRate) / 60
}

export function perTickBondRate(centralRate: number): number {
  return bondRate(centralRate) / 60
}

export function perTickLoanRate(centralRate: number, creditScore: number): number {
  return loanRate(centralRate, creditScore) / 60
}

export function projectInterestTick(
  bank: BankState,
  centralRate: number,
): { depositGain: number; bondGain: number; loanCost: number; net: number } {
  const depositGain = Math.floor(bank.deposit * perTickDepositRate(centralRate))
  const bondGain = Math.floor(bank.bonds * perTickBondRate(centralRate))
  const loanCost = Math.floor(bank.loan * perTickLoanRate(centralRate, bank.creditScore))
  return { depositGain, bondGain, loanCost, net: depositGain + bondGain - loanCost }
}

export function interestTickCountdownMs(bank: BankState, now: number): number {
  if (bank.lastInterestTick <= 0) return INTEREST_TICK_MS
  return Math.max(0, INTEREST_TICK_MS - (now - bank.lastInterestTick))
}

export function maxLoan(totalEarned: number, netWorth: number): number {
  const cap = Math.max(50_000, totalEarned * MAX_LOAN_RATIO)
  return Math.floor(Math.min(cap, netWorth * 0.6))
}

export function calcIpoStartingCash(
  pointsEarned: number,
  prestigePoints: number,
  liquidationNet: number,
): number {
  const fromPoints = pointsEarned * IPO_START_PER_POINT
  const fromPrestige = prestigePoints * 8_000
  const fromLiquid = Math.min(5_000_000, Math.floor(Math.max(0, liquidationNet) * 0.18))
  return IPO_START_BASE + fromPoints + fromPrestige + fromLiquid
}

export interface InterestTickResult {
  depositGain: number
  bondGain: number
  loanCost: number
  bankrupt: boolean
  headline: string
}

export function tickBankInterest(
  bank: BankState,
  centralRate: number,
  now: number,
  /** Eldeki nakit + hisse portföyü: iflas kontrolünde borcu karşılayan likit varlık (varsayılan 0 = eski davranış). */
  otherLiquid = 0,
  /** Araştırma: mevduat/tahvil faiz getirisi çarpanı (TAPS2-09). */
  depositMult = 1,
): InterestTickResult | null {
  if (bank.lastInterestTick <= 0 || bank.lastInterestTick > now) {
    // Henüz kurulmamış (yeni oyun / yükleme) ya da başka bir saatten kalma değer.
    // Duvar saatiyle (epoch) son ödemeden bu yana geçen süreyi koru: yeniden yükleme
    // faiz periyodunu sıfırlamasın (ENG-14). Bir periyottan uzun süre geçtiyse bu çağrıda öde.
    const wallNow = Date.now()
    const wallLast = bank.lastInterestWall ?? 0
    const elapsed = wallLast > 0 && wallLast <= wallNow ? wallNow - wallLast : 0
    bank.lastInterestTick = Math.max(1, now - Math.min(elapsed, INTEREST_TICK_MS))
    if (elapsed < INTEREST_TICK_MS) return null
    // Bir periyottan uzun süre geçti: bu çağrıda öde (aşağıdaki erken çıkış atlanır).
  } else if (now - bank.lastInterestTick < INTEREST_TICK_MS) return null
  bank.lastInterestTick = now
  bank.lastInterestWall = Date.now()

  const depositGain = Math.floor(bank.deposit * perTickDepositRate(centralRate) * depositMult)
  const bondGain = Math.floor(bank.bonds * perTickBondRate(centralRate) * depositMult)
  const loanCost = Math.floor(bank.loan * perTickLoanRate(centralRate, bank.creditScore))

  bank.deposit += depositGain
  bank.bonds += bondGain
  bank.loan += loanCost

  const net = depositGain + bondGain - loanCost
  bank.lastInterestSnapshot = {
    depositGain,
    bondGain,
    loanCost,
    net,
    at: now,
  }

  let headline = ''
  if (depositGain + bondGain > 0) {
    headline = `Faiz geliri: ${formatMoney(depositGain + bondGain)}`
  }
  if (loanCost > 0) {
    headline = headline
      ? `${headline} · Kredi faizi: ${formatMoney(loanCost)}`
      : `Kredi faizi: ${formatMoney(loanCost)}`
  }

  // Nakit ve portföy de borcu karşılar (TAPS2-01): yalnız mevduat+tahvile bakmak, parası
  // cüzdanında duran oyuncuyu bir sonraki faiz ucunda iflas ettiriyordu.
  const bankrupt = bank.loan > 0 && bank.deposit + bank.bonds + Math.max(0, otherLiquid) < bank.loan * 0.08 && loanCost > 0
  return { depositGain, bondGain, loanCost, bankrupt, headline }
}

export interface IpoPreviewData {
  pointsToEarn: number
  newTotal: number
  newMultiplier: number
  portfolioValue: number
  depositValue: number
  bondValue: number
  loanDebt: number
  liquidationNet: number
  /** Başlangıç parası: tohum + bu IPO'nun tetiklediği başarı ödülleri (ENG3-06; doPrestige ile birebir). */
  startingCash: number
  /** Bu IPO'nun tetiklediği başarı nakdi (startingCash'in içinde). */
  firstIpoBonus: number
  businessesOwned: number
  upgradesOwned: number
  managersOwned: number
  keepsPrestigeTree: boolean
  keepsResearch: boolean
}

export function netWorth(
  money: number,
  portfolioValue: number,
  bank: BankState,
): number {
  return money + portfolioValue + bank.deposit + bank.bonds - bank.loan
}
