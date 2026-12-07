import { requiredDomainText, fmt } from '../i18n'

/**
 * Şehir kimlikleri. Eski 5 kimlik korunur (kayıt uyumu): `istanbul/ankara/izmir` = ev ülkesinin 3 yuvası
 * (adları ülkeye göre değişir), `dubai`/`london` = dünya şehirleri. Yeni: yabancı ülke şehirleri `<ülke>-<yuva>`.
 */
export type LegacyCityId = 'istanbul' | 'ankara' | 'izmir' | 'dubai' | 'london'
export type ForeignCityId = `${'tr' | 'us' | 'gb' | 'de' | 'fr' | 'es' | 'jp' | 'br'}-${0 | 1 | 2}`
export type CityId = LegacyCityId | ForeignCityId

export interface CityDef {
  id: CityId
  label: string
  emoji: string
  unlockCost: number
  repReq: number
  ipoReq: number
  skylineClass: string
  rivalFamily?: string
  categoryBonuses?: Record<string, number>  // category -> income multiplier bonus (additive, e.g. 0.2 = +20%)
}

// İzmir: eski 'hospitality' anahtarı hiçbir ProducerCategory ile eşleşmiyordu (bonus hiç uygulanmıyordu);
// turizm/tatil → 'luxury' (20%+10% → CITY_BONUS_CAP=25%).
// v5: bu 5 eski tanım "açılış bonusu" (kazanılmış hak) olarak aynen kalır; harita/şube sistemi Cities.ts'tedir.
export const EXPANSION_CITIES: CityDef[] = [
  { id: 'istanbul', label: 'İstanbul', emoji: '🌉', unlockCost: 0, repReq: 0, ipoReq: 0, skylineClass: 'city-istanbul' },
  { id: 'ankara', label: 'Ankara', emoji: '🏛️', unlockCost: 80_000, repReq: 25, ipoReq: 0, skylineClass: 'city-ankara', rivalFamily: 'Sabanoğlu', categoryBonuses: { politics: 0.20 } },
  { id: 'izmir', label: 'İzmir', emoji: '🌊', unlockCost: 300_000, repReq: 35, ipoReq: 0, skylineClass: 'city-izmir', rivalFamily: 'Koçak', categoryBonuses: { luxury: 0.25 } },
  { id: 'dubai', label: 'Dubai', emoji: '🏜️', unlockCost: 25_000_000, repReq: 60, ipoReq: 1, skylineClass: 'city-dubai', categoryBonuses: { luxury: 0.25, finance: 0.15 } },
  { id: 'london', label: 'Londra', emoji: '🇬🇧', unlockCost: 100_000_000, repReq: 70, ipoReq: 3, skylineClass: 'city-london', categoryBonuses: { finance: 0.25, science: 0.15 } },
]

export interface CityBranch {
  producerId: string
  cityId: CityId
  /** 1..3 */
  level: number
  openedDay: number
}

export type CityLogKind = 'open' | 'branch' | 'upgrade' | 'tier' | 'counter' | 'handled' | 'takeover' | 'merge' | 'lobby' | 'coop'

export interface CityLogEntry {
  day: number
  cityId: CityId
  kind: CityLogKind
  producerId?: string
  rivalId?: string
  /** branch: yeni seviye; tier: yeni kademe; counter/handled/lobby/coop: payın yeni yüzdesi. */
  n?: number
}

export interface CityState {
  unlocked: CityId[]
  activeCity: CityId
  /** Eski alan (artık yalnız açılışta yazılır). */
  cityReputation: Record<CityId, number>
  /** v5 — oyuncunun şubeleri (eski kayıtta yok). */
  branches?: CityBranch[]
  /** v5 — şehir → rakip → varlık çarpanı (varsayılan 1; 0.7..1.3; günde %2,5 ile 1'e döner). */
  presence?: Record<string, Record<string, number>>
  /** v5 — şehir → yerel olarak devralınmış rakipler (varlık kalıcı 0). */
  taken?: Record<string, string[]>
  /** v5 — şehir → kazanılmış kademe (0..3; histerezisli). */
  tiers?: Record<string, number>
  /** v5 — son olaylar (en yeni sonda, en çok 60). */
  log?: CityLogEntry[]
  /** v5 — eski franchise kayıtları şubeye çevrildi mi. */
  migrated?: boolean
}

export function createCityState(): CityState {
  const rep = {} as Record<CityId, number>
  for (const c of EXPANSION_CITIES) rep[c.id] = c.id === 'istanbul' ? 50 : 0
  return { unlocked: ['istanbul'], activeCity: 'istanbul', cityReputation: rep, branches: [], presence: {}, taken: {}, tiers: {}, log: [], migrated: true }
}

export function cityDef(id: CityId): CityDef {
  return EXPANSION_CITIES.find((c) => c.id === id) ?? EXPANSION_CITIES[0]!
}

/** applyCountry (Countries.ts) çağırır: ev ülkesinin yuva adları cityLabel'a yansısın. */
let homeCountry: string = 'tr'
export function setHomeCountryForLabels(id: string): void { homeCountry = id }

const SLOT_OF: Record<string, 0 | 1 | 2> = { istanbul: 0, ankara: 1, izmir: 2 }

/**
 * Şehrin yerelleştirilmiş adı. Ev yuvaları (istanbul/ankara/izmir) seçili ülkenin şehir adını verir
 * (eskiden ABD'li oyuncu "İstanbul" görürdü); dünya şehirleri ve yabancı ülke şehirleri kendi anahtarından.
 */
export function cityLabel(id: CityId): string {
  const slot = SLOT_OF[id]
  if (slot !== undefined) return requiredDomainText(`country_${homeCountry}_city_${slot}`)
  if (id === 'london') return requiredDomainText('city_london_label')
  if (id === 'dubai') return requiredDomainText('city_dubai_label')
  const m = /^([a-z]{2})-([012])$/.exec(id)
  if (m) return requiredDomainText(`country_${m[1]}_city_${m[2]}`)
  return id
}

/** Eski imza (HUD/NBA uyumu): v5'te asıl kural GameState.cityUnlockStatus'tadır; bu yalnız para/itibar/IPO'yu denetler. */
export function canUnlockCity(
  id: CityId,
  state: CityState,
  money: number,
  reputation: number,
  ipoCount: number,
): { ok: boolean; reason?: string } {
  if (state.unlocked.includes(id)) return { ok: false, reason: requiredDomainText('city_unlock_already') }
  const def = cityDef(id)
  if (ipoCount < def.ipoReq) return { ok: false, reason: fmt('city_unlock_ipo_req', { n: def.ipoReq }) }
  if (reputation < def.repReq) return { ok: false, reason: fmt('city_unlock_rep_req', { n: def.repReq }) }
  if (money < def.unlockCost) return { ok: false, reason: requiredDomainText('city_unlock_no_money') }
  return { ok: true }
}

/** Şehir bonusu max %25 ile sınırlı (Aşama 8 — ekonomi dengesi) */
export const CITY_BONUS_CAP = 0.25

export function cityProducerBonus(cities: CityState, producerCategory: string | undefined): number {
  if (!producerCategory) return 0
  let bonus = 0
  for (const cityId of (cities.unlocked ?? [])) {
    const def = EXPANSION_CITIES.find(c => c.id === cityId)
    bonus += def?.categoryBonuses?.[producerCategory] ?? 0
  }
  return Math.min(bonus, CITY_BONUS_CAP)
}
