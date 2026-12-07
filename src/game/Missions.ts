import { requiredDomainText, tRaw } from '../i18n'
import { formatMoney } from './Economy'

export type MissionType = 'buy_business' | 'buy_upgrade' | 'earn_money' | 'season_xp' | 'autobuy_enable' | 'use_underground' | 'claim_daily' | 'season_tier' | 'stock_trade' | 'reach_heat'

export type MissionTier = 'easy' | 'strategic' | 'risky'

export interface MissionDef {
  id: string
  type: MissionType
  label: string
  target: number
  tier: MissionTier
  rewardMoney?: number
  rewardBoostMinutes?: number
}

export interface MissionProgress {
  id: string
  type: MissionType
  label: string
  target: number
  tier: MissionTier
  progress: number
  claimed: boolean
  /** mission_complete olayı bir kez yayımlandı (ENG-08). */
  notified?: boolean
  rewardMoney: number
  rewardBoostMinutes: number
}

const EASY_POOL: Omit<MissionDef, 'id'>[] = [
  // Karar 23: tıklama görevleri kaldırıldı — kazanç/işletme görevleri
  { type: 'earn_money', label: '₺ kazan', target: 800, tier: 'easy', rewardMoney: 100 },
  { type: 'earn_money', label: '₺ kazan', target: 1_500, tier: 'easy', rewardMoney: 120 },
  { type: 'claim_daily', label: 'günlük ödül topla', target: 1, tier: 'easy', rewardMoney: 200 },
  { type: 'buy_business', label: 'işletme satın al', target: 1, tier: 'easy', rewardMoney: 150 },
  { type: 'season_tier', label: 'sezon tier ödülü topla', target: 1, tier: 'easy', rewardMoney: 300 },
]

const STRATEGIC_POOL: Omit<MissionDef, 'id'>[] = [
  { type: 'buy_business', label: 'işletme satın al', target: 3, tier: 'strategic', rewardBoostMinutes: 4 },
  { type: 'buy_business', label: 'işletme satın al', target: 5, tier: 'strategic', rewardMoney: 350 },
  { type: 'buy_upgrade', label: 'yükseltme al', target: 1, tier: 'strategic', rewardMoney: 250 },
  { type: 'earn_money', label: '₺ kazan', target: 8_000, tier: 'strategic', rewardMoney: 700 },
  { type: 'season_xp', label: 'sezon XP kazan', target: 200, tier: 'strategic', rewardMoney: 500 },
  { type: 'autobuy_enable', label: 'işletmede auto-buy aç', target: 1, tier: 'strategic', rewardBoostMinutes: 5 },
  { type: 'stock_trade', label: 'borsa işlemi yap', target: 1, tier: 'strategic', rewardMoney: 400 },
]

const RISKY_POOL: Omit<MissionDef, 'id'>[] = [
  { type: 'use_underground', label: 'underground aksiyon kullan', target: 1, tier: 'risky', rewardMoney: 600 },
  { type: 'reach_heat', label: '% heat seviyesine ulaş', target: 20, tier: 'risky', rewardMoney: 500 },
  { type: 'stock_trade', label: 'borsa işlemi yap', target: 3, tier: 'risky', rewardMoney: 800 },
  { type: 'use_underground', label: 'underground aksiyon kullan', target: 2, tier: 'risky', rewardBoostMinutes: 8 },
]

/**
 * H1-11 — Görev üretimi oyuncunun DURUMUNA bakar: yapamayacağı görev (yasa dışı işi yokken underground/heat,
 * menajeri yokken auto-buy, piyasa kapalıyken borsa, sezon henüz görünmezken sezon görevi) önerilmez.
 */
export interface MissionContext {
  hasIllegalBusiness: boolean
  canAutoBuy: boolean
  marketOpen: boolean
  seasonOpen: boolean
}

const OPEN_CONTEXT: MissionContext = { hasIllegalBusiness: true, canAutoBuy: true, marketOpen: true, seasonOpen: true }

export function missionAllowed(type: MissionType, ctx: MissionContext): boolean {
  switch (type) {
    case 'use_underground':
    case 'reach_heat': return ctx.hasIllegalBusiness
    case 'autobuy_enable': return ctx.canAutoBuy
    case 'stock_trade': return ctx.marketOpen
    case 'season_tier':
    case 'season_xp': return ctx.seasonOpen
    default: return true
  }
}

export function generateDailyMissions(seed: string, ctx: MissionContext = OPEN_CONTEXT): MissionProgress[] {
  const rng = seededRandom(seed)
  const missions: MissionProgress[] = []

  const pickFrom = (pool: Omit<MissionDef, 'id'>[], prefix: string): MissionProgress | null => {
    const allowedIdx = pool.map((d, i) => (missionAllowed(d.type, ctx) ? i : -1)).filter((i) => i >= 0)
    if (allowedIdx.length === 0) return null
    const idx = allowedIdx[Math.floor(rng() * allowedIdx.length)]!
    const def = pool[idx]!
    return {
      id: `${prefix}_${idx}_${seed}`,
      type: def.type,
      label: `${def.target} ${def.label}`,
      target: def.target,
      tier: def.tier,
      progress: 0,
      claimed: false,
      rewardMoney: def.rewardMoney ?? 0,
      rewardBoostMinutes: def.rewardBoostMinutes ?? 0,
    }
  }

  const e = pickFrom(EASY_POOL, 'e')
  const st = pickFrom(STRATEGIC_POOL, 's')
  // Riskli slot: oyuncu yapabiliyorsa riskli görev; yapamıyorsa ikinci bir stratejik (aynısı değil) görev.
  let r = pickFrom(RISKY_POOL, 'r')
  if (!r) r = pickFrom(STRATEGIC_POOL.filter((d) => !st || d.type !== st.type), 'r')
  for (const m of [e, st, r]) if (m) missions.push(m)
  return missions
}

export function missionLabel(def: MissionDef): string {
  return requiredDomainText(`mission_${def.type}_${def.tier}_label`)
}

/** Localized "{target} {label}" for a generated mission (rebuilds from type+tier+target). */
export function missionProgressLabel(m: { type: MissionType; tier: MissionTier; target: number }): string {
  // H1-11/H1-18: tam cümle şablonu ("İşletme satın al: 3"); sayı çoğul eki/yazım sorunu çıkarmaz.
  const tpl = tRaw(`mission_fmt_${m.type}`)
  if (tpl) return tpl.replace('{n}', m.type === 'earn_money' ? formatMoney(m.target) : String(m.target))
  return `${m.target} ${requiredDomainText(`mission_${m.type}_${m.tier}_label`)}`
}

function seededRandom(seed: string): () => number {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (Math.imul(31, h) + seed.charCodeAt(i)) | 0
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
}
