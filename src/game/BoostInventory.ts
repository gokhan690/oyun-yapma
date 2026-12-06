export type BoostKind = 'income_2x' | 'income_3x' | 'shop_1_5x'

import { tRaw } from '../i18n'

export interface PendingBoostItem {
  id: string
  kind: BoostKind
  durationMs: number
  /** Okunurken `labelKey` varsa aktif dile çözülür (getter); yoksa kayıtlı düz metin. */
  label: string
  emoji: string
  /** i18n anahtarı (kayıtta saklanır; etiket dil değişince de doğru kalır). */
  labelKey?: string
  /** `{rarity}` yer tutucusu için başka bir i18n anahtarı (sandık nadirliği). */
  labelArg?: string
}

/** Eski kayıtlarda saklanan düz Türkçe etiket → anahtar. */
const LEGACY_LABEL_KEYS: Record<string, string> = {
  'Görev bonusu': 'boost_label_mission',
  'Sezon bonusu': 'boost_label_season',
  'Kampanya ödülü': 'boost_label_campaign',
  'Yatırımcı': 'boost_label_investor',
  'Yatırımcı teklifi': 'event_investor_pending',
  'Vergi iadesi': 'event_tax_refund_pending',
  'Viral reklam': 'event_viral_ad_pending',
}
const LEGACY_RARITY: Record<string, string> = {
  'Sıradan': 'common', 'Nadir': 'uncommon', 'Efsanevi': 'rare', 'Epik': 'epic', 'Efsane': 'legendary',
}

/** `label` alanını `labelKey` üzerinden okuma anında çözen getter'a bağlar (eski kayıtlar için anahtarı çıkarır). */
export function bindBoostLabel(item: PendingBoostItem): PendingBoostItem {
  if (!item.labelKey) {
    const literal = item.label
    const direct = LEGACY_LABEL_KEYS[literal]
    const chest = /^(.+) sandık$/.exec(literal)
    if (direct) item.labelKey = direct
    else if (chest && LEGACY_RARITY[chest[1]!]) {
      item.labelKey = 'boost_label_chest'
      item.labelArg = `chest_rarity_${LEGACY_RARITY[chest[1]!]}`
    }
  }
  if (!item.labelKey) return item
  const literal = typeof item.label === 'string' ? item.label : ''
  const key = item.labelKey
  const arg = item.labelArg
  Object.defineProperty(item, 'label', {
    enumerable: true,
    configurable: true,
    get: () => {
      const base = tRaw(key)
      if (base === undefined) return literal
      return base.replace('{rarity}', arg ? (tRaw(arg) ?? '') : '')
    },
  })
  return item
}

let boostSeq = 0

export function createPendingBoost(
  kind: BoostKind,
  durationMs: number,
  label: string,
  emoji: string,
  labelKey?: string,
  labelArg?: string,
): PendingBoostItem {
  boostSeq += 1
  const item: PendingBoostItem = {
    id: `boost_${Date.now()}_${boostSeq}`,
    kind,
    durationMs: Math.max(1000, durationMs),
    label,
    emoji,
  }
  if (labelKey) {
    item.labelKey = labelKey
    if (labelArg) item.labelArg = labelArg
  }
  return bindBoostLabel(item)
}

export function boostDurationLabel(ms: number): string {
  if (ms < 60_000) return `${Math.round(ms / 1000)} sn`
  const min = Math.round(ms / 60_000)
  if (min < 60) return `${min} dk`
  return `${(min / 60).toFixed(min % 60 === 0 ? 0 : 1)} sa`
}
