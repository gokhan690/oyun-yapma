/**
 * v5 — Şehir haritası, şubeler ve pazar payı (saf modül; durum GameState'te tutulur).
 *
 * Harita: ev ülkesinin 3 şehri → diğer ülkelerin şehirleri → dünya şehirleri (Dubai, Londra). Sıra sabittir.
 * Şube: sahip olunan bir firmanın bir şehirdeki kolu; firmanın kendi gelirinin bir payını ekler ve şehirdeki
 * pazar payına ağırlık katar. Pay = oyuncunun şube ağırlığı / (oyuncu + rakipler + yerel esnaf).
 * Ayrıntı ve sayılar: scratchpad/cities/SPEC.md.
 */
import { PRODUCERS, type ProducerDef } from './Economy'
import { producerSector, type BusinessSector, type RivalFamilyState, type RivalRelation } from './Rivals'
import type { CountryId } from './Countries'
import type { CityId, CityState } from './ExpansionMap'

export type CityRegion = 'home' | 'abroad' | 'world'

export interface CityMeta {
  id: CityId
  /** Yoldaki sıra (0 = başlangıç şehri). */
  index: number
  region: CityRegion
  /** Şehrin ülkesi (ev yuvaları için ev ülkesi). */
  country: CountryId
  slot: 0 | 1 | 2 | null
  /** Açılış bedeli TABANI (₺); gerçek bedel = max(taban, costDays × günlük gelir) — bkz. GameState.cityUnlockCost. */
  unlockCost: number
  /** Günlük gelirin kaç günü kadar (0 = yalnız sabit taban: eski 3 ev şehri). */
  costDays: number
  repReq: number
  ipoReq: number
  /** Gelir çarpanı (büyük şehir = şube daha çok kazanır, daha pahalıdır). */
  size: number
  /** Oyuncu dışı toplam pazar ağırlığı (yerel esnaf %35 + rakipler %65). */
  rivalMass: number
  sectors: BusinessSector[]
  rivals: { id: string; w: number }[]
  /** Yolda bir önceki şehir (null = ilk). */
  prev: CityId | null
  /** Önceki şehirde gereken kazanılmış kademe: 1 = %25, 2 = %50 (lider). */
  gateTier: 0 | 1 | 2
  /** Kapak görseli için paket grubu/kimliği. */
  art: { group: 'sehirler' | 'ulke-sehirleri'; id: string }
  emoji: string
}

/* ───────────────────────── sabitler ───────────────────────── */

/**
 * Şube açma koşulu: firmadan en az bu kadar birim. Eski franchise kuralı 10'du; ölçüm (60 dk simülasyon): 10 birimli
 * firmalar toplam gelirin dk 15-30'da yalnız %3-13'ünü üretiyor (gelir yüksek tier'lardaki az birimden geliyor) → şube
 * hiçbir zaman anlamlı olamazdı. 5 birimde %50-97'si kapsanır.
 */
export const BRANCH_MIN_UNITS = 3
export const BRANCH_MAX_LEVEL = 3
/** Seviye 1, 1 boyutlu şehirde, sektör bonusuz: firma gelirinin bu oranı. */
export const BRANCH_BASE_SHARE = 0.03
export const BRANCH_LEVEL_MULT: readonly number[] = [1, 1.7, 2.4]
/** Pazar ağırlığı (seviye başına). */
export const BRANCH_LEVEL_WEIGHT: readonly number[] = [10, 16, 22]
export const BRANCH_SECTOR_MULT = 1.5
/**
 * Bir firmanın şubelerinden gelen ek gelir yumuşak sınırlıdır: ek = CAP × (1 − e^(−Σpay / CAP)). Az şubede ≈ doğrusal;
 * çok şubede firmanın kendi gelirinin en çok %CAP'ı kadar ek getirir (şube hiçbir zaman ana motor olamaz).
 */
export const BRANCH_FIRM_CAP = 0.75
export function branchExtra(sumShares: number): number {
  return sumShares <= 0 ? 0 : BRANCH_FIRM_CAP * (1 - Math.exp(-sumShares / BRANCH_FIRM_CAP))
}
/** Yükseltme bedeli = açılış bedeli × bu (1→2, 2→3). */
export const BRANCH_UPGRADE_COST_FACTOR: readonly number[] = [0.8, 1.0]
/** Gösterilen bedel ile canlı bedel arasında bu orana kadar fark kabul edilir (gösterilen tutar tahsil edilir). */
export const BRANCH_QUOTE_TOLERANCE = 0.05

/** Kademe eşikleri (yüzde) ve bonusları (şehrin şube gelirine). */
export const TIER_PCT: readonly number[] = [25, 50, 75]
export const TIER_BONUS: readonly number[] = [0.08, 0.20, 0.35]
/** Kazanılmış kademe, pay eşiğin bu kadar puan altına inene dek korunur. */
export const TIER_HYSTERESIS = 8
/** Rakip varlık çarpanı sınırları ve günlük gevşeme. */
export const PRESENCE_MIN = 0.7
export const PRESENCE_MAX = 1.5
export const PRESENCE_RELAX_PER_DAY = 0.025
export const COUNTER_BUMP = 0.3
export const LOBBY_PRESENCE_DROP = 0.15
/** İşbirliği: rakip o şehirlerde bir süre geri çekilir (müttefik olunca ayrıca kalıcı ×0,75). */
export const COOP_PRESENCE_DROP = 0.1
export const TAKEOVER_COST_FACTOR = 0.3
export const LOCAL_SHARE_OF_MASS = 0.35
export const CITY_LOG_MAX = 60

/** Şube açılabilir firma mı? (yasadışı/kara firmalar şube açmaz.) */
export function branchEligible(def: ProducerDef): boolean {
  return !def.illegal && def.category !== 'dark'
}

/**
 * Şube geri ödeme hedefi (gün): firma tier'ına göre. Koç artık firma alımı, yükseltme ve şubeyi AYNI geri ödeme ölçüsüyle
 * karşılaştırır. İnsan hızında oynayan bir koç takipçisinin ölçümü (3 tohum, 90 dk): firma alımının en iyi geri ödemesi
 * dk 10'da ~6 gün, dk 30'dan sonra ~2,5 gün (gelir çarpanları büyür, birim bedeli büyümez); şube bedeli ise gelirden
 * türetildiği için ~5,3 gün'de kalıyordu → dk 20'den sonra hiç şube önerilmiyor, şehir payı %0-1'e düşüyordu.
 * Eski değerin (tier 1: 6 gün, tier başına +0,5, üst sınır 30) yarısı: şehir payı dk 20-90 arası %10-16'da kalır, dk 0-15 aynı.
 * Sektör uyumlu şube /1,5 ile daha çabuk öder. Şubenin etkisi (BRANCH_BASE_SHARE) değişmedi: mevcut şubeler aynı geliri verir.
 */
export const BRANCH_PAYBACK_BASE_DAYS = 3
export const BRANCH_PAYBACK_PER_TIER_DAYS = 0.25
export const BRANCH_PAYBACK_MAX_DAYS = 15
export function branchPaybackDays(tier: number): number {
  return Math.min(BRANCH_PAYBACK_MAX_DAYS, BRANCH_PAYBACK_BASE_DAYS + BRANCH_PAYBACK_PER_TIER_DAYS * (tier - 1))
}

const SECTOR_CACHE = new Map<string, BusinessSector>()
export function firmSector(def: ProducerDef): BusinessSector {
  let s = SECTOR_CACHE.get(def.id)
  if (!s) { s = producerSector(def); SECTOR_CACHE.set(def.id, s) }
  return s
}

/* ───────────────────────── harita verisi ───────────────────────── */

type SectorSet = BusinessSector[]
/** Gerçek şehir başına 2–3 güçlü sektör. */
const CITY_SECTORS: Record<string, SectorSet> = {
  'tr-0': ['finance', 'media', 'retail'], 'tr-1': ['politics', 'industry', 'tech'], 'tr-2': ['luxury', 'retail', 'industry'],
  'us-0': ['finance', 'media', 'tech'], 'us-1': ['media', 'luxury', 'tech'], 'us-2': ['industry', 'finance', 'retail'],
  'gb-0': ['finance', 'media', 'science'], 'gb-1': ['sport', 'industry', 'media'], 'gb-2': ['industry', 'retail', 'science'],
  'de-0': ['tech', 'industry', 'science'], 'de-1': ['industry', 'luxury', 'tech'], 'de-2': ['industry', 'finance', 'retail'],
  'fr-0': ['luxury', 'media', 'finance'], 'fr-1': ['retail', 'industry', 'politics'], 'fr-2': ['science', 'industry', 'luxury'],
  'es-0': ['finance', 'politics', 'retail'], 'es-1': ['luxury', 'media', 'tech'], 'es-2': ['retail', 'industry', 'sport'],
  'jp-0': ['tech', 'finance', 'science'], 'jp-1': ['retail', 'industry', 'media'], 'jp-2': ['industry', 'tech', 'sport'],
  'br-0': ['politics', 'finance', 'retail'], 'br-1': ['finance', 'industry', 'media'], 'br-2': ['sport', 'luxury', 'media'],
  dubai: ['luxury', 'finance', 'retail'],
}

const CITY_EMOJI: Record<string, string> = {
  'tr-0': '🌉', 'tr-1': '🏛️', 'tr-2': '🌊', 'us-0': '🗽', 'us-1': '🌴', 'us-2': '🌆', 'gb-0': '🎡', 'gb-1': '⚽', 'gb-2': '🏭',
  'de-0': '🐻', 'de-1': '🍺', 'de-2': '⚓', 'fr-0': '🗼', 'fr-1': '⛵', 'fr-2': '🦁', 'es-0': '🐂', 'es-1': '🏖️', 'es-2': '🍊',
  'jp-0': '🗼', 'jp-1': '🏯', 'jp-2': '🌃', 'br-0': '🏛️', 'br-1': '🌆', 'br-2': '🏖️', dubai: '🏜️',
}

/** Yabancı ülke sırası (yakından uzağa); ev ülkesi çıkarılır. */
const ABROAD_ORDER: CountryId[] = ['de', 'fr', 'es', 'gb', 'us', 'jp', 'br', 'tr']
const HOME_SLOT_IDS: CityId[] = ['istanbul', 'ankara', 'izmir']

const HOME_PARAMS = [
  { cost: 0, rep: 0, size: 1.0, mass: 24, rivals: [{ id: 'demirhan', w: 12 }, { id: 'kocak', w: 14 }, { id: 'aksoy', w: 10 }] },
  { cost: 80_000, rep: 25, size: 1.1, mass: 30, rivals: [{ id: 'sabanolu', w: 16 }, { id: 'yildiz', w: 10 }] },
  { cost: 300_000, rep: 35, size: 1.2, mass: 36, rivals: [{ id: 'kocak', w: 12 }, { id: 'aksoy', w: 12 }, { id: 'yildiz', w: 6 }] },
]

function niceRound(x: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(x)) - 1)
  return Math.round(x / p) * p
}

function abroadRivals(j: number): { id: string; w: number }[] {
  if (j < 5) return [{ id: 'tek', w: 14 }, { id: 'sabanolu', w: 10 }]
  if (j < 10) return [{ id: 'tek', w: 12 }, { id: 'ozdemir', w: 14 }]
  if (j < 15) return [{ id: 'ozdemir', w: 14 }, { id: 'karaca', w: 12 }]
  return [{ id: 'karaca', w: 12 }, { id: 'altin', w: 14 }]
}

const pathCache = new Map<string, CityMeta[]>()

/** Ev ülkesine göre sıralı şehir yolu (25 şehir; ev İngiltere ise 24). */
export function buildCityPath(home: CountryId): CityMeta[] {
  const hit = pathCache.get(home)
  if (hit) return hit
  const out: CityMeta[] = []
  const push = (m: Omit<CityMeta, 'index' | 'prev'>): void => {
    out.push({ ...m, index: out.length, prev: out.length ? out[out.length - 1]!.id : null })
  }
  for (let slot = 0; slot < 3; slot++) {
    const p = HOME_PARAMS[slot]!
    push({
      id: HOME_SLOT_IDS[slot]!, region: 'home', country: home, slot: slot as 0 | 1 | 2,
      unlockCost: p.cost, costDays: 0, repReq: p.rep, ipoReq: 0, size: p.size, rivalMass: p.mass,
      sectors: CITY_SECTORS[`${home}-${slot}`] ?? ['retail', 'industry'], rivals: p.rivals,
      gateTier: slot === 0 ? 0 : 1, art: { group: 'ulke-sehirleri', id: `${home}-${slot}` }, emoji: CITY_EMOJI[`${home}-${slot}`] ?? '🏙️',
    })
  }
  let j = 0
  for (const cc of ABROAD_ORDER) {
    if (cc === home) continue
    let firstOfCountry = true
    for (let slot = 0; slot < 3; slot++) {
      if (cc === 'gb' && slot === 0) continue // Londra dünya şehri
      const key = `${cc}-${slot}`
      push({
        id: key as CityId, region: 'abroad', country: cc, slot: slot as 0 | 1 | 2,
        unlockCost: niceRound(500_000 * Math.pow(1.5, j)), costDays: 0.3 + 0.05 * j, repReq: 35 + Math.floor(0.8 * j), ipoReq: 0,
        size: Math.round((1.3 + 0.08 * j) * 100) / 100, rivalMass: 40 + 7 * j,
        sectors: CITY_SECTORS[key] ?? ['retail', 'industry'], rivals: abroadRivals(j),
        gateTier: firstOfCountry ? 2 : 1, art: { group: 'ulke-sehirleri', id: key }, emoji: CITY_EMOJI[key] ?? '🏙️',
      })
      firstOfCountry = false
      j++
    }
  }
  push({
    id: 'dubai', region: 'world', country: 'tr', slot: null, unlockCost: 25_000_000, costDays: 1.5, repReq: 60, ipoReq: 1,
    size: 3.0, rivalMass: 200, sectors: CITY_SECTORS.dubai!, rivals: [{ id: 'ozdemir', w: 12 }, { id: 'altin', w: 14 }, { id: 'karaca', w: 8 }],
    gateTier: 1, art: { group: 'sehirler', id: 'dubai' }, emoji: '🏜️',
  })
  if (home !== 'gb') {
    push({
      id: 'london', region: 'world', country: 'gb', slot: null, unlockCost: 100_000_000, costDays: 2, repReq: 70, ipoReq: 3,
      size: 3.3, rivalMass: 240, sectors: CITY_SECTORS['gb-0']!, rivals: [{ id: 'altin', w: 14 }, { id: 'ozdemir', w: 14 }, { id: 'tek', w: 10 }],
      gateTier: 1, art: { group: 'sehirler', id: 'london' }, emoji: '🇬🇧',
    })
  }
  pathCache.set(home, out)
  return out
}

/**
 * Yolda olmayan ama kayıtta açık olabilen şehir (ör. İngiltere'li oyuncuda eski `london`, ülke değişince
 * artık ev olan bir şehir) için yedek tanım: dünya şehri parametreleri.
 */
const metaMapCache = new Map<string, Map<string, CityMeta>>()
export function cityMeta(id: CityId, home: CountryId): CityMeta {
  let mm = metaMapCache.get(home)
  if (!mm) { mm = new Map(buildCityPath(home).map((c) => [c.id, c])); metaMapCache.set(home, mm) }
  const hit = mm.get(id)
  if (hit) return hit
  const isLondon = id === 'london'
  const m = /^([a-z]{2})-([012])$/.exec(id)
  const slot = m ? (Number(m[2]) as 0 | 1 | 2) : null
  return {
    id, index: 99, region: 'world', country: isLondon ? 'gb' : ((m?.[1] ?? 'tr') as CountryId), slot, unlockCost: 100_000_000, costDays: 2, repReq: 70, ipoReq: 0,
    size: 3.3, rivalMass: 240, sectors: CITY_SECTORS[isLondon ? 'gb-0' : (m ? `${m[1]}-${m[2]}` : 'dubai')] ?? ['finance', 'media'],
    rivals: [{ id: 'altin', w: 14 }, { id: 'ozdemir', w: 14 }], prev: null, gateTier: 0,
    art: isLondon ? { group: 'sehirler', id: 'london' } : { group: 'ulke-sehirleri', id: m ? `${m[1]}-${m[2]}` : 'tr-0' },
    emoji: isLondon ? '🇬🇧' : (CITY_EMOJI[m ? `${m[1]}-${m[2]}` : 'dubai'] ?? '🏙️'),
  }
}

/* ───────────────────────── pazar payı ───────────────────────── */

export interface CityRuntime {
  cities: CityState
  country: CountryId
  rivals: RivalFamilyState[]
  /** Firma birim sayıları: 0 birimli firmanın şubeleri UYKUDA sayılır (pazar payı/kademe tutmaz). Verilmezse hepsi sayılır. */
  owned?: Readonly<Record<string, number>>
}

export interface ShareOptions {
  /** Hipotetik ek şube ağırlığı (şube aç/yükselt önizlemesi). */
  extraWeight?: number
  /** Rakip → hipotetik varlık çarpanı. */
  mods?: Record<string, number>
  /** Rakip → hipotetik ilişki. */
  relations?: Record<string, RivalRelation>
  /** Hipotetik devralma. */
  takeover?: string
}

export interface ShareRow {
  /** 'player' | 'others' | rakip kimliği */
  id: string
  weight: number
  pct: number
}

export interface ShareInfo {
  W: number
  R: number
  /** Oyuncunun yüzdesi (tamsayı, aşağı yuvarlanır): eşikler ve gösterim bunu kullanır. */
  pct: number
  rows: ShareRow[]
}

export function rivalRelationFactor(rel: RivalRelation): number {
  if (rel === 'merged') return 0
  if (rel === 'bankrupt') return 0.3
  if (rel === 'allied') return 0.75
  return 1
}

/** Şube uykuda mı: firmanın hiç birimi kalmadı (satıldı/haczedildi). Şube silinmez; firma yeniden alınınca devreye girer. */
export function branchDormant(owned: Readonly<Record<string, number>> | undefined, producerId: string): boolean {
  return !!owned && (owned[producerId] ?? 0) <= 0
}

export function cityBranchWeight(cities: CityState, cityId: CityId, owned?: Readonly<Record<string, number>>): number {
  let w = 0
  for (const b of cities.branches ?? []) if (b.cityId === cityId && !branchDormant(owned, b.producerId)) w += BRANCH_LEVEL_WEIGHT[Math.min(BRANCH_MAX_LEVEL, Math.max(1, b.level)) - 1]!
  return w
}

export function presenceMod(cities: CityState, cityId: CityId, rivalId: string): number {
  return cities.presence?.[cityId]?.[rivalId] ?? 1
}

export function computeShare(rt: CityRuntime, meta: CityMeta, opt: ShareOptions = {}): ShareInfo {
  const taken = rt.cities.taken?.[meta.id] ?? []
  const mass = meta.rivalMass * (1 - LOCAL_SHARE_OF_MASS)
  const totalW = meta.rivals.reduce((s, r) => s + r.w, 0) || 1
  const rows: ShareRow[] = []
  let R = meta.rivalMass * LOCAL_SHARE_OF_MASS
  const rivalRows: ShareRow[] = []
  for (const rv of meta.rivals) {
    const st = rt.rivals.find((x) => x.id === rv.id)
    const rel = opt.relations?.[rv.id] ?? st?.relation ?? 'neutral'
    const m = Math.min(PRESENCE_MAX, Math.max(PRESENCE_MIN, opt.mods?.[rv.id] ?? presenceMod(rt.cities, meta.id, rv.id)))
    const gone = taken.includes(rv.id) || opt.takeover === rv.id
    const w = gone ? 0 : (mass * rv.w / totalW) * m * rivalRelationFactor(rel)
    R += w
    rivalRows.push({ id: rv.id, weight: w, pct: 0 })
  }
  const W = cityBranchWeight(rt.cities, meta.id, rt.owned) + (opt.extraWeight ?? 0)
  const total = W + R
  const playerPct = total > 0 ? Math.floor((W / total) * 100 + 1e-9) : 0
  rows.push({ id: 'player', weight: W, pct: playerPct })
  // Kalan yüzdeler en büyük kalan yöntemiyle dağıtılır (toplam 100; oyuncunun yüzdesi sabit kalır).
  const rest = [...rivalRows, { id: 'others', weight: meta.rivalMass * LOCAL_SHARE_OF_MASS, pct: 0 }]
  const restW = rest.reduce((s, r) => s + r.weight, 0)
  const budget = 100 - playerPct
  if (restW > 0 && budget > 0) {
    const raw = rest.map((r) => (r.weight / restW) * budget)
    rest.forEach((r, i) => { r.pct = Math.floor(raw[i]!) })
    let left = budget - rest.reduce((s, r) => s + r.pct, 0)
    const order = raw.map((v, i) => ({ i, f: v - Math.floor(v) })).sort((a, b) => b.f - a.f)
    for (let k = 0; left > 0 && k < order.length; k++, left--) rest[order[k]!.i]!.pct++
  }
  rows.push(...rest)
  return { W, R, pct: playerPct, rows }
}

export function tierOfPct(pct: number): number {
  let t = 0
  for (let i = 0; i < TIER_PCT.length; i++) if (pct >= TIER_PCT[i]!) t = i + 1
  return t
}

/** Kademe: canlı pay ya da (histerezisle) önceden kazanılmış kademe — hangisi yüksekse. */
export function effectiveTier(pct: number, earned: number): number {
  const live = tierOfPct(pct)
  if (earned > live && pct >= TIER_PCT[earned - 1]! - TIER_HYSTERESIS) return earned
  return live
}

export function tierBonus(tier: number): number {
  return tier > 0 ? TIER_BONUS[Math.min(tier, TIER_BONUS.length) - 1]! : 0
}

/* ───────────────────────── şube ekonomisi ───────────────────────── */

export function branchSectorMatch(meta: CityMeta, def: ProducerDef): boolean {
  return meta.sectors.includes(firmSector(def))
}

/** Bir şubenin firmanın şubesiz gelirine eklediği oran (şehir kademe bonusu dahil). */
export function branchShareOf(meta: CityMeta, def: ProducerDef, level: number, bonus: number): number {
  const lv = Math.min(BRANCH_MAX_LEVEL, Math.max(1, level))
  return BRANCH_BASE_SHARE * meta.size * (branchSectorMatch(meta, def) ? BRANCH_SECTOR_MULT : 1) * BRANCH_LEVEL_MULT[lv - 1]! * (1 + bonus)
}

/** Açılış bedeli: geri ödeme günü × seviye-1 payı (sektör bonusu ve kademe bonusu maliyete girmez). */
export function branchOpenCost(def: ProducerDef, meta: CityMeta, firmIncomeNoBranch: number): number {
  const s0 = BRANCH_BASE_SHARE * meta.size * BRANCH_LEVEL_MULT[0]!
  return Math.max(1, Math.ceil(branchPaybackDays(def.tier) * s0 * firmIncomeNoBranch))
}

/** Yükseltme bedeli (level → level+1); null = zaten en üst seviye. */
export function branchUpgradeCost(def: ProducerDef, meta: CityMeta, firmIncomeNoBranch: number, level: number): number | null {
  if (level >= BRANCH_MAX_LEVEL) return null
  return Math.max(1, Math.ceil(branchOpenCost(def, meta, firmIncomeNoBranch) * BRANCH_UPGRADE_COST_FACTOR[level - 1]!))
}

/** Sıralı yoldaki şehirlerden hangisi `id`'dir (yoksa -1). */
export function pathIndex(home: CountryId, id: CityId): number {
  return buildCityPath(home).findIndex((c) => c.id === id)
}

export const ALL_BRANCH_FIRMS: readonly ProducerDef[] = PRODUCERS.filter(branchEligible)

/* ───────────────────────── paylaşılan tipler ───────────────────────── */

export type BranchStatus = 'open' | 'upgrade' | 'max' | 'need_units' | 'city_locked' | 'ineligible'

export interface BranchPreview {
  status: BranchStatus
  /** Mevcut seviye (0 = şube yok) ve işlem sonrası seviye. */
  level: number
  toLevel: number
  /** Bu işlemin bedeli (₺). */
  cost: number
  /** Bu işlemin toplam günlük gelire katkısı (₺/gün; kademe bonusu değişimi dahil). */
  gain: number
  pctFrom: number
  pctTo: number
  tierFrom: number
  tierTo: number
  /** cost / gain (gün); kazanç yoksa Infinity. */
  payback: number
  owned: number
  needUnits: number
  sector: boolean
  afford: boolean
}

export interface CityReq {
  kind: 'money' | 'rep' | 'ipo' | 'share' | 'order'
  have: number
  need: number
  ok: boolean
  /** share/order: önceki şehir. */
  cityId?: CityId
}

export interface CityUnlockStatus {
  unlocked: boolean
  ok: boolean
  cost: number
  reqs: CityReq[]
}

export type CityStep =
  | { kind: 'unlock'; cityId: CityId; cost: number }
  | { kind: 'save'; cityId: CityId; missing: number }
  | { kind: 'branches'; cityId: CityId; n: number; targetPct: number; pct: number }
  | { kind: 'firms'; cityId: CityId; more: number; targetPct: number; pct: number }
  | { kind: 'order'; cityId: CityId; prevId: CityId }
  | { kind: 'rep'; cityId: CityId; need: number; have: number }
  | { kind: 'ipo'; cityId: CityId; need: number; have: number }
  | { kind: 'done' }

/** Dikkat/koç şube önerisi: azami geri ödeme (gün) ve toplam gelirin asgari payı. */
export const ATTENTION_BRANCH_MAX_PAYBACK_DAYS = 45
export const ATTENTION_BRANCH_MIN_INCOME_GAIN = 0.002
