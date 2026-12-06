export type CommodityId = 'gold' | 'oil' | 'wheat' | 'coffee'

export interface CommodityDef {
  id: CommodityId
  name: string
  emoji: string
  basePrice: number
  unit: string
}

export const COMMODITIES: CommodityDef[] = [
  { id: 'gold', name: 'Altın', emoji: '🥇', basePrice: 3240, unit: 'gr' },
  { id: 'oil', name: 'Ham Petrol', emoji: '🛢️', basePrice: 1820, unit: 'varil' },
  { id: 'wheat', name: 'Buğday', emoji: '🌾', basePrice: 890, unit: 'ton' },
  { id: 'coffee', name: 'Kahve', emoji: '☕', basePrice: 2100, unit: 'kg' },
]

export interface CommodityMarketState {
  prices: Record<CommodityId, number>
  holdings: Record<CommodityId, number>
  avgBuy: Record<CommodityId, number>
  lastTick: number
}

export function createCommodityMarket(): CommodityMarketState {
  const prices = {} as Record<CommodityId, number>
  const holdings = {} as Record<CommodityId, number>
  const avgBuy = {} as Record<CommodityId, number>
  for (const c of COMMODITIES) {
    prices[c.id] = c.basePrice
    holdings[c.id] = 0
    avgBuy[c.id] = 0
  }
  return { prices, holdings, avgBuy, lastTick: Date.now() }
}

/** Fiyat bandı: temel fiyatın bu çarpanları arasında kalır (ENG2-06: eskiden yukarı yönlü sapma sınırsızdı). */
export const COMMODITY_MIN_MULT = 0.5
export const COMMODITY_MAX_MULT = 2

/**
 * Ortalamaya dönen (log-OU) fiyat yürüyüşü: gürültü ±%5 civarı, taban fiyata geri çekim %3/tick,
 * ve sert bant [0.5×, 2×]. Beklenen sapma 0 — uzun vadede kâr/zarar yönü yok.
 */
export function tickCommodityPrices(state: CommodityMarketState): void {
  for (const c of COMMODITIES) {
    const cur = Math.max(1, state.prices[c.id] ?? c.basePrice)
    let lp = Math.log(cur / c.basePrice)
    lp += -0.03 * lp + (Math.random() - 0.5) * 0.1
    lp = Math.max(Math.log(COMMODITY_MIN_MULT), Math.min(Math.log(COMMODITY_MAX_MULT), lp))
    state.prices[c.id] = Math.max(1, Math.round(c.basePrice * Math.exp(lp)))
  }
  state.lastTick = Date.now()
}

export function commodityChangePct(state: CommodityMarketState, id: CommodityId): number {
  const def = COMMODITIES.find((c) => c.id === id)!
  const cur = state.prices[id] ?? def.basePrice
  return ((cur - def.basePrice) / def.basePrice) * 100
}
