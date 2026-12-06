import { tRaw } from '../i18n'
import type { BoostKind } from './BoostInventory'
import { GOLDEN_EVENT_CLAIM_MS, GOLDEN_EVENT_INTERVAL_MS } from './EventDirector'

export type EventKind = 'investor' | 'tax_refund' | 'viral_ad'

export interface GameEventDef {
  id: EventKind
  title: string
  description: string
  emoji: string
  durationMs: number
  rewardType: 'income_boost'
  rewardValue: number
  boostKind: BoostKind
  boostDurationMs: number
  pendingLabel: string
  acceptLabel: string
  acceptBoostDurationMs: number
}

export const EVENT_DEFS: GameEventDef[] = [
  {
    id: 'investor',
    title: 'Yatırımcı Teklifi',
    description: 'Reklam izle — bonus envanterine gelir x2 eklenir (2 dk).',
    emoji: '💼',
    durationMs: GOLDEN_EVENT_CLAIM_MS,
    rewardType: 'income_boost',
    rewardValue: 0,
    boostKind: 'income_2x',
    boostDurationMs: 120_000,
    pendingLabel: 'Yatırımcı teklifi',
    acceptLabel: 'Küçük yatırım al (60sn)',
    acceptBoostDurationMs: 60_000,
  },
  {
    id: 'tax_refund',
    title: 'Vergi İadesi',
    description: 'Reklam izle — kısa süreli gelir x2 bonusu envantere gider.',
    emoji: '🧾',
    durationMs: GOLDEN_EVENT_CLAIM_MS,
    rewardType: 'income_boost',
    rewardValue: 0,
    boostKind: 'income_2x',
    boostDurationMs: 90_000,
    pendingLabel: 'Vergi iadesi',
    acceptLabel: 'Küçük iade al (45sn)',
    acceptBoostDurationMs: 45_000,
  },
  {
    id: 'viral_ad',
    title: 'Viral Reklam',
    description: 'Reklam izle — gelir x3 bonusu envantere eklenir (3 dk).',
    emoji: '📱',
    durationMs: GOLDEN_EVENT_CLAIM_MS,
    rewardType: 'income_boost',
    rewardValue: 0,
    boostKind: 'income_3x',
    boostDurationMs: 180_000,
    pendingLabel: 'Viral reklam',
    acceptLabel: 'Küçük viral al (90sn)',
    acceptBoostDurationMs: 90_000,
  },
]

// Metinler okunurken aktif dile çözülür (kaynak Türkçe değerler yedek).
for (const def of EVENT_DEFS) {
  for (const [field, suffix] of [['title', 'title'], ['description', 'desc'], ['pendingLabel', 'pending'], ['acceptLabel', 'accept']] as const) {
    const literal = def[field]
    Object.defineProperty(def, field, {
      enumerable: true, configurable: true,
      get: () => tRaw(`event_${def.id}_${suffix}`) ?? literal,
    })
  }
}

export function pickRandomEvent(): GameEventDef {
  const idx = Math.floor(Math.random() * EVENT_DEFS.length)
  return EVENT_DEFS[idx]!
}

export function nextEventDelayMs(): number {
  return GOLDEN_EVENT_INTERVAL_MS
}
