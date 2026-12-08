import { PRODUCERS, producerCost, type ProducerDef } from './Economy'

export const BANKRUPTCY_COOLDOWN_MS = 120_000
/** İlk iflasta borcun bu oranı silinir (değişmedi); sonraki her iflasta silinen pay bölünür: oran / (1 + önceki iflas sayısı). */
export const BANKRUPTCY_WRITE_OFF_RATE = 0.45
/** Bekleme süresi her iflasta uzar (önceki iflas sayısı × bu çarpan, en çok 5 kat). */
export const BANKRUPTCY_COOLDOWN_MAX_MULT = 5

export function bankruptcyWriteOffRate(previousCount: number): number {
  return BANKRUPTCY_WRITE_OFF_RATE / (1 + Math.max(0, Math.floor(previousCount)))
}
export function bankruptcyCooldownMs(previousCount: number): number {
  return BANKRUPTCY_COOLDOWN_MS * Math.min(BANKRUPTCY_COOLDOWN_MAX_MULT, 1 + Math.max(0, Math.floor(previousCount)))
}
export const BANKRUPTCY_CASH_GRACE_MS = 180_000
export const BANKRUPTCY_RECOVERY_BASE_RATE = 0.4
/** Borçlu oyuncuda iflas: net servet < borç × bu oran (net servet = empireNetWorth). */
export const BANKRUPTCY_LOAN_NETWORTH_RATIO = 0.35
/** Tam iflas: net servet bu değerin altına düşerse. */
export const BANKRUPTCY_FULL_NETWORTH_FLOOR = 0
/** Nakit bitmişken pasif günlük gelir ≥ borç × bu oran ise borç ödenebilir sayılır. */
export const BANKRUPTCY_DEBT_SERVICE_RATIO = 0.002

export interface SeizedBusiness {
  id: string
  name: string
  emoji: string
  units: number
  value: number
  /** Firma tamamen haczedildiyse: o andaki görev ilişkileri (geri alınınca aynen döner). */
  assignedManager?: string
  genericManager?: boolean
  autoBuy?: boolean
}

/** İflas sonrası ekranın gösterdiği GERÇEK sayılar (kayda yazılır; sayfa yenilenince de aynı kart çıkar). */
export interface BankruptcyReport {
  reason: string
  /** Gerçek varlık kaybı: haczedilen işletmeler + mevduat + tahvil + portföy satış kaybı (borç silinmesi DEĞİL). */
  loss: number
  businessLoss: number
  depositLoss: number
  bondLoss: number
  portfolioSold: number
  portfolioLoss: number
  loanBefore: number
  loanAfter: number
  creditBefore: number
  creditAfter: number
}

/** Geri alma oranı: reklamsız %35, reklamlı %50 (sayı = max(1, taban(birim × oran))). */
export function bankruptcyRestoreFraction(multiplier: number): number {
  return multiplier >= 2 ? 0.5 : 0.35
}

export function restoredUnitsOf(item: SeizedBusiness, fraction: number): number {
  return Math.max(1, Math.floor(item.units * fraction))
}

export function estimateProducerFireSaleValue(def: ProducerDef, units: number, ownedBefore: number): number {
  if (units <= 0) return 0
  let total = 0
  const start = Math.max(0, ownedBefore - units)
  for (let i = start; i < ownedBefore; i++) {
    total += producerCost(def, i, 1)
  }
  return Math.floor(total * 0.55)
}

export function seizeBusinesses(producers: Record<string, number>): {
  seized: SeizedBusiness[]
  updated: Record<string, number>
} {
  const ownedDefs = PRODUCERS.filter((p) => (producers[p.id] ?? 0) > 0)
  const totalUnits = ownedDefs.reduce((sum, p) => sum + (producers[p.id] ?? 0), 0)
  if (ownedDefs.length === 0 || totalUnits <= 1) {
    return { seized: [], updated: { ...producers } }
  }

  const updated = { ...producers }
  const seized: SeizedBusiness[] = []
  const seizeRatio = 0.12 + Math.random() * 0.08
  let unitsToSeize = Math.max(1, Math.ceil(totalUnits * seizeRatio))
  unitsToSeize = Math.min(unitsToSeize, totalUnits - 1)

  const weighted = ownedDefs
    .map((def) => ({
      def,
      owned: producers[def.id] ?? 0,
      weight: def.tier * (producers[def.id] ?? 0) + Math.random() * 0.5,
    }))
    .sort((a, b) => b.weight - a.weight)

  for (const entry of weighted) {
    if (unitsToSeize <= 0) break
    const current = updated[entry.def.id] ?? 0
    if (current <= 0) continue

    const remainingElsewhere = PRODUCERS.reduce((sum, p) => {
      if (p.id === entry.def.id) return sum
      return sum + (updated[p.id] ?? 0)
    }, 0)
    const maxTake = Math.min(current, unitsToSeize, current - (remainingElsewhere === 0 ? 1 : 0))
    if (maxTake <= 0) continue

    updated[entry.def.id] = current - maxTake
    const value = estimateProducerFireSaleValue(entry.def, maxTake, current)
    seized.push({
      id: entry.def.id,
      name: entry.def.name,
      emoji: entry.def.emoji,
      units: maxTake,
      value,
    })
    unitsToSeize -= maxTake
  }

  return { seized, updated }
}

export function restoreSeizedBusinesses(
  producers: Record<string, number>,
  seized: SeizedBusiness[],
  fraction = 0.5,
): Record<string, number> {
  const updated = { ...producers }
  for (const item of seized) {
    const restore = restoredUnitsOf(item, fraction)
    updated[item.id] = (updated[item.id] ?? 0) + restore
  }
  return updated
}
