import { tRaw } from '../i18n'
import { PRODUCERS } from './Economy'

/** Kararlı kimlik (kayıt dosyasında saklanır). Havuz büyüdükçe yeni kimlikler eklenir; eskiler asla silinmez/yeniden adlandırılmaz. */
export type NamedManagerId = string

/** Havuzdaki kademe: junior (erken oyun, ucuz) → mid → senior → elite (geç oyun, pahalı). */
export type ManagerTier = 'junior' | 'mid' | 'senior' | 'elite'

/**
 * Bir menajerin AÇILMA koşulları (hepsi sağlanmalı). Koşul yoksa baştan açıktır.
 * İşe alınmış menajer koşullar sonradan sağlanmasa da (ör. itibar düştü) açık kalır.
 */
export interface ManagerUnlock {
  totalEarned?: number
  /** Sahip olunan FARKLI firma türü sayısı. */
  firmTypes?: number
  ipoCount?: number
  reputation?: number
}

/** Kapsam: bonusun uygulandığı firmalar (producerMult'a alternatif). id listesi VEYA kategori eşleşir; kademe/yasal filtreleri VE ile uygulanır. */
export interface ManagerScope {
  ids?: string[]
  categories?: string[]
  minTier?: number
  maxTier?: number
  legalOnly?: boolean
  bonus: number
  /** 'general': kademe bandındaki her firmaya (genelci); 'specific': uzmanlık. */
  kind: 'general' | 'specific'
}

export interface NamedManagerDef {
  id: NamedManagerId
  name: string
  emoji: string
  specialty: string
  dailySalary: number
  hireCost: number
  /**
   * TUR15-B — Maaş modeli: 'economic' menajerde günlük maaş türetilmiştir:
   * round(max(0, marjinal günlük brüt katkı) × salaryShare). 'utility' menajer
   * (yalnız risk/heat faydası) sabit dailySalary alır; gelir ROI'si hesaplanmaz.
   */
  role: 'economic' | 'utility'
  salaryShare?: number
  /** Sahne kademesi (liste sırası/rozet için). */
  tier?: ManagerTier
  unlock?: ManagerUnlock
  scope?: ManagerScope
  requiredFirmLevel?: number
  requiredFirmLevelByProducer?: Record<string, number>
  passiveMult?: number
  producerMult?: Record<string, number>
  illegalHeatReduce?: number
  globalPassiveMult?: number
}

export const NAMED_MANAGERS: NamedManagerDef[] = [
  {
    id: 'fatma',
    name: 'Fatma Hanım',
    emoji: '👩‍💼',
    specialty: 'Lojistik +%30',
    dailySalary: 750,
    hireCost: 1_500,
    tier: 'junior',
    unlock: { totalEarned: 20_000 },
    role: 'economic',
    salaryShare: 0.22,
    producerMult: { stajyer: 0.12, fabrika: 0.3, liman: 0.25, kargo: 0.18, drone: 0.18, fulfillment: 0.18 },
    requiredFirmLevelByProducer: { stajyer: 2 },
  },
  {
    id: 'mehmet',
    name: 'Mehmet Bey',
    emoji: '👨‍💻',
    specialty: 'Yazılım +%25',
    dailySalary: 1250,
    hireCost: 21_000,
    tier: 'mid',
    unlock: { totalEarned: 150_000 },
    role: 'economic',
    salaryShare: 0.27,
    producerMult: { robot: 0.16, mobil_app: 0.20, holding: 0.25, ai: 0.2, oyun_studio: 0.22, data_center: 0.20, streaming: 0.18, fitness_app: 0.16, online_egitim: 0.16 },
  },
  {
    id: 'ahmet',
    name: 'Ahmet Bey',
    emoji: '🧑‍💼',
    specialty: 'Tüm işletmeler +%5',
    dailySalary: 2500,
    hireCost: 46_000,
    tier: 'senior',
    unlock: { totalEarned: 2_500_000 },
    role: 'economic',
    salaryShare: 0.30,
    globalPassiveMult: 0.05,
  },
  {
    id: 'zara',
    name: 'Zara Demir',
    emoji: '🕶️',
    specialty: 'Illegal risk azaltır',
    dailySalary: 1500,
    hireCost: 150_000,
    tier: 'mid',
    unlock: { totalEarned: 100_000 },
    role: 'utility',
    illegalHeatReduce: 0.15,
  },
  {
    id: 'ayse',
    name: 'Ayşe Çelik',
    emoji: '👩‍⚕️',
    specialty: 'Sağlık & İlaç +%35',
    dailySalary: 1200,
    hireCost: 38_000,
    tier: 'mid',
    unlock: { totalEarned: 320_000 },
    role: 'economic',
    salaryShare: 0.28,
    producerMult: { berber: 0.16, guzellik: 0.18, gym: 0.12, hastane: 0.35, ilac: 0.25, gen_terapi: 0.20 },
  },
  {
    id: 'kemal',
    name: 'Kemal Arslan',
    emoji: '👨‍🌾',
    specialty: 'Tarım & Gıda +%30',
    dailySalary: 750,
    hireCost: 7_300,
    tier: 'junior',
    unlock: { totalEarned: 50_000 },
    role: 'economic',
    salaryShare: 0.22,
    producerMult: { stajyer: 0.16, firin: 0.18, kafe: 0.18, ofis: 0.18, cikolata: 0.20, catering: 0.15, tarim_tek: 0.30 },
  },
  {
    id: 'leyla',
    name: 'Leyla Şahin',
    emoji: '👩‍💻',
    specialty: 'Fintech +%30',
    dailySalary: 1500,
    hireCost: 28_000_000,
    tier: 'senior',
    unlock: { totalEarned: 4_500_000 },
    role: 'economic',
    salaryShare: 0.32,
    producerMult: { kripto: 0.30, nft_borsa: 0.25, borsa_araci: 0.20 },
  },
  {
    id: 'orhan',
    name: 'Orhan Doğan',
    emoji: '🤵',
    specialty: 'Lüks İmparatorluk +%25',
    dailySalary: 1500,
    hireCost: 27_000,
    tier: 'mid',
    unlock: { totalEarned: 360_000 },
    role: 'economic',
    salaryShare: 0.32,
    producerMult: { berber: 0.12, kuyumcu: 0.25, tatil_koyu: 0.20, yacht_filo: 0.25, saat_marka: 0.20, moda_evi: 0.20, sanat_galeri: 0.18 },
    requiredFirmLevelByProducer: { berber: 2 },
  },
  // ── v4: genişletilmiş havuz (id'ler kararlı; asla silinmez) ──────────────────
  {
    id: 'selin', name: 'Selin Aksoy', emoji: '🧑‍🎓', specialty: 'Küçük işletmeler +%10',
    dailySalary: 0, hireCost: 1_600,
    tier: 'junior',
    unlock: { totalEarned: 5_000, firmTypes: 2 }, role: 'economic', salaryShare: 0.2,
    scope: { kind: 'general', maxTier: 2, legalOnly: true, bonus: 0.10 },
  },
  {
    id: 'burak', name: 'Burak Yıldırım', emoji: '🧑‍🔧', specialty: 'Orta işletmeler +%8',
    dailySalary: 0, hireCost: 2_500,
    tier: 'junior',
    unlock: { totalEarned: 40_000 }, role: 'economic', salaryShare: 0.2,
    scope: { kind: 'general', minTier: 3, maxTier: 4, legalOnly: true, bonus: 0.08 },
  },
  {
    id: 'deniz', name: 'Deniz Karaca', emoji: '👩‍🎨', specialty: 'Perakende & Hizmet +%26',
    dailySalary: 0, hireCost: 3_900,
    tier: 'mid',
    unlock: { totalEarned: 45_000, firmTypes: 4 }, role: 'economic', salaryShare: 0.24,
    scope: { kind: 'specific', bonus: 0.26, ids: ['giyim', 'market_zincir', 'optik', 'otopark', 'pet_shop', 'veteriner', 'guzellik', 'sinema', 'fotograf_stud', 'ic_mimar', 'mobilya', 'coworking', 'bahce_merkez', 'cicekci'] },
  },
  {
    id: 'gamze', name: 'Gamze Tunç', emoji: '👩‍🏫', specialty: 'Eğitim & Medya +%30',
    dailySalary: 0, hireCost: 1_000_000,
    tier: 'mid',
    unlock: { totalEarned: 300_000 }, role: 'economic', salaryShare: 0.26,
    scope: { kind: 'specific', bonus: 0.30, ids: ['universite', 'egitim_app', 'online_egitim', 'radyo', 'medya', 'reklam_ajansi', 'spor_okulu', 'streaming'] },
  },
  {
    id: 'tolga', name: 'Tolga Erdem', emoji: '👷', specialty: 'İnşaat & Enerji +%28',
    dailySalary: 0, hireCost: 750_000,
    tier: 'mid',
    unlock: { totalEarned: 1_200_000, firmTypes: 6 }, role: 'economic', salaryShare: 0.26,
    scope: { kind: 'specific', bonus: 0.28, ids: ['insaat', 'geri_donusum', 'maden', 'su_aritma', 'ruzgar', 'enerji', 'akaryakit', 'nukleer', 'telekom'] },
  },
  {
    id: 'volkan', name: 'Volkan Tekin', emoji: '🧢', specialty: 'Spor Kulüpleri +%30',
    dailySalary: 0, hireCost: 1_500_000,
    tier: 'senior',
    unlock: { totalEarned: 4_000_000 }, role: 'economic', salaryShare: 0.28,
    scope: { kind: 'specific', bonus: 0.30, categories: ['sport'], maxTier: 8 },
  },
  {
    id: 'cem', name: 'Cem Özkan', emoji: '🧑‍⚖️', specialty: 'Hukuk & Siyaset +%28',
    dailySalary: 0, hireCost: 720_000,
    tier: 'mid',
    unlock: { totalEarned: 1_000_000, reputation: 55 }, role: 'economic', salaryShare: 0.28,
    scope: { kind: 'specific', bonus: 0.28, ids: ['hukuk', 'guvenlik'], categories: ['politics'], maxTier: 8 },
  },
  {
    id: 'sevgi', name: 'Sevgi Kaya', emoji: '👩‍🔬', specialty: 'Bilim & Araştırma +%30',
    dailySalary: 0, hireCost: 4_000_000,
    tier: 'senior',
    unlock: { totalEarned: 2_500_000, firmTypes: 8 }, role: 'economic', salaryShare: 0.3,
    scope: { kind: 'specific', bonus: 0.30, categories: ['science'], maxTier: 9 },
  },
  {
    id: 'nilufer', name: 'Nilüfer Başaran', emoji: '💼', specialty: 'Finans & Bankacılık +%28',
    dailySalary: 0, hireCost: 60_000_000,
    tier: 'senior',
    unlock: { totalEarned: 12_000_000, reputation: 60 }, role: 'economic', salaryShare: 0.3,
    scope: { kind: 'specific', bonus: 0.28, categories: ['finance'], minTier: 4, maxTier: 9 },
  },
  {
    id: 'emre', name: 'Emre Sönmez', emoji: '🧑‍🚀', specialty: 'Büyük işletmeler (T7-9) +%7',
    dailySalary: 0, hireCost: 770_000_000,
    tier: 'senior',
    unlock: { totalEarned: 25_000_000, firmTypes: 12 }, role: 'economic', salaryShare: 0.3,
    scope: { kind: 'general', minTier: 7, maxTier: 9, legalOnly: true, bonus: 0.07 },
  },
  {
    id: 'hakan', name: 'Hakan Vural', emoji: '🧔', specialty: 'Dev işletmeler (T10-13) +%6',
    dailySalary: 0, hireCost: 1_800_000_000_000,
    tier: 'elite',
    unlock: { totalEarned: 2_000_000_000, ipoCount: 1 }, role: 'economic', salaryShare: 0.32,
    scope: { kind: 'general', minTier: 10, maxTier: 13, legalOnly: true, bonus: 0.06 },
  },
  {
    id: 'melek', name: 'Melek Duran', emoji: '👵', specialty: 'Efsane işletmeler (T14+) +%6',
    dailySalary: 0, hireCost: 150_000_000_000_000_000,
    tier: 'elite',
    unlock: { totalEarned: 150_000_000_000, ipoCount: 2, reputation: 65 }, role: 'economic', salaryShare: 0.32,
    scope: { kind: 'general', minTier: 14, legalOnly: true, bonus: 0.06 },
  },
]

export interface HiredNamedManager {
  id: NamedManagerId
  hiredGameDay: number
}

export function namedManagerDef(id: NamedManagerId): NamedManagerDef | undefined {
  return NAMED_MANAGERS.find((m) => m.id === id)
}

export function managerDisplayName(m: NamedManagerDef): string {
  return tRaw('mgr_' + m.id) ?? m.name
}

/** Menajerin tek bir firmada verebileceği EN YÜKSEK gelir bonusu (oran). */
export function managerMaxBonus(m: NamedManagerDef): number {
  const vals: number[] = []
  if (m.producerMult) vals.push(...Object.values(m.producerMult))
  if (m.scope) vals.push(m.scope.bonus)
  if (m.globalPassiveMult) vals.push(m.globalPassiveMult)
  return vals.length ? Math.max(...vals) : 0
}

/**
 * H2-05 — Uzmanlık metni menajerin GERÇEK yaptığını söyler: yalnız atandığı TEK firmada çalışır.
 * Alan adı yerelleştirilmiş `mgr_<id>_spec` metninin sonundaki "+%N" kısmı atılarak elde edilir; yüzde
 * `managerMaxBonus` (o firmanın gelirine en çok eklenen oran) olarak motor verisinden gelir.
 */
export function managerSpecialty(m: NamedManagerDef): string {
  const raw = tRaw('mgr_' + m.id + '_spec') ?? m.specialty
  const pct = Math.round(managerMaxBonus(m) * 100)
  if (pct <= 0) return raw
  const isAny = !!m.globalPassiveMult && !m.producerMult && !m.scope
  if (isAny) return (tRaw('mgr_spec_any_fmt') ?? 'In the firm he runs: +{pct}%').replace('{pct}', String(pct))
  const area = raw.replace(/\s*\(?[+＋]\s*%?\s*\d+(?:[.,]\d+)?\s*%?\)?\s*$/, '').trim()
  return (tRaw('mgr_spec_one_fmt') ?? '{area}: up to +{pct}% in the one firm he runs').replace('{area}', area).replace('{pct}', String(pct))
}

/**
 * TUR14 P5 — Bir isimli menajerin BELİRLİ bir firmaya atandığında sağladığı
 * günlük gelir bonusu oranı (tek kaynak). Firmaya özel `producerMult` varsa onu,
 * yoksa global `globalPassiveMult`'ı (ör. Ahmet Bey +%5) kullanır; ikisi de yoksa
 * 0 (bu firmaya özel gelir bonusu yok — UI bunu açıkça gösterir).
 */
export function namedManagerFirmBonus(def: NamedManagerDef, producerId: string): number {
  if (def.producerMult?.[producerId] != null) return def.producerMult[producerId]
  if (scopeMatches(def, producerId)) return def.scope!.bonus
  return def.globalPassiveMult ?? 0
}

const PRODUCER_META: ReadonlyMap<string, { tier: number; category?: string; illegal: boolean }> =
  new Map(PRODUCERS.map((p) => [p.id, { tier: p.tier, category: p.category, illegal: !!p.illegal }]))

/** Kapsamlı (scope) menajerin bu firmaya uygulanıp uygulanmadığı. */
export function scopeMatches(def: NamedManagerDef, producerId: string): boolean {
  const sc = def.scope
  const meta = PRODUCER_META.get(producerId)
  if (!sc || !meta) return false
  if (sc.legalOnly && meta.illegal) return false
  if (sc.minTier != null && meta.tier < sc.minTier) return false
  if (sc.maxTier != null && meta.tier > sc.maxTier) return false
  const hasSel = !!sc.ids || !!sc.categories
  if (!hasSel) return true
  return (sc.ids?.includes(producerId) ?? false) || (!!meta.category && (sc.categories?.includes(meta.category) ?? false))
}

export function managerRequiredFirmLevel(def: NamedManagerDef, producerId: string): number {
  return Math.max(1, Math.floor(def.requiredFirmLevelByProducer?.[producerId] ?? def.requiredFirmLevel ?? 1))
}

export type ManagerApplicability = 'specific' | 'general' | null

/**
 * TUR14 (kalan iş) — Bir menajerin bir firmada ANLAMLI olup olmadığını gerçek
 * bonus tanımlarından türetir (sabit isim listesi YOK):
 *  - 'specific': bu firmaya doğrudan etki — producer'a özel gelir bonusu (producerMult[id])
 *    veya illegal firmaya özel risk/heat azaltımı (illegalHeatReduce && isIllegal).
 *  - 'general' : tüm işletmelere gerçek bonus veren menajer (globalPassiveMult > 0).
 *  - null      : bu firmaya hiçbir etkisi yok → panelde GÖSTERİLMEZ.
 */
export function managerApplicability(def: NamedManagerDef, producerId: string, isIllegal: boolean): ManagerApplicability {
  if (def.producerMult?.[producerId] != null) return 'specific'
  if (scopeMatches(def, producerId)) return def.scope!.kind
  if (isIllegal && (def.illegalHeatReduce ?? 0) > 0) return 'specific'
  if ((def.globalPassiveMult ?? 0) > 0) return 'general'
  return null
}
