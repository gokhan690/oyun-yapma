import { tRaw, i18n } from '../i18n'
import { PRODUCER_DESC_EN } from './ProducerDescEn'

export type ProducerCategory = 'sport' | 'politics' | 'dark' | 'luxury' | 'finance' | 'science'

export interface ProducerDef {
  id: string
  name: string
  emoji: string
  description: string
  tier: number
  unlockAt: number
  baseCost: number
  /** Birim başına baz gelir (/gün) — ekonomi ölçeği uygulanmış */
  baseIncome: number
  costMultiplier: number
  category?: ProducerCategory
  /** Yüksek gelir, baskın riski */
  illegal?: boolean
  riskChance?: number
  riskFinePct?: number
  /** Minimum IPO count required to unlock this producer */
  ipoRequirement?: number
  /** Firma başına azami birim (v4). Verilmezse tier'a göre varsayılan (defaultProducerMaxUnits). */
  maxUnits?: number
}

export interface UpgradeDef {
  id: string
  name: string
  description: string
  cost: number
  /** 'click_mult' kaldırıldı (dokunma geliri yok). Tip yalnız eski ölü UI kodunun derlenmesi için kalır; hiçbir tanım bunu kullanmaz. */
  /** 'raid_mult': illegal baskın riskini çarpar (gelire dokunmaz). */
  effect: 'click_mult' | 'global_mult' | 'producer_mult' | 'raid_mult'
  value: number
  producerId?: string
  requiresTotalEarned?: number
  requiresProducer?: string
  requiresUpgrade?: string
}

export const PRODUCERS: ProducerDef[] = [
  // Oyuncu kariyer kazancıyla yavaş yavaş büyür. Geri dönüş süresi kasıtlı uzun.
  // Tier 1: 12-15 gün geri dönüş (~2.5-3 dk real). Tier 2+: 20-35 gün.
  { id: 'stajyer', name: 'Limonata Tezgahı', emoji: '🍋', description: 'Küçük ama cesur bir girişim.', tier: 1, unlockAt: 0, baseCost: 100, baseIncome: 900, costMultiplier: 1.18 },
  { id: 'robot', name: 'E-ticaret Sitesi', emoji: '🛒', description: 'Online satışlar başladı.', tier: 2, unlockAt: 5_000, baseCost: 3_600, baseIncome: 11_705, costMultiplier: 1.22 },
  { id: 'kafe', name: 'Kahve Zinciri', emoji: '☕', description: 'Her köşede bir şube.', tier: 2, unlockAt: 25_000, baseCost: 9_000, baseIncome: 28_836, costMultiplier: 1.22 },
  { id: 'ofis', name: 'Restoran Zinciri', emoji: '🍽️', description: 'Lezzetli büyüme.', tier: 3, unlockAt: 110_000, baseCost: 35_000, baseIncome: 85_628, costMultiplier: 1.22 },
  { id: 'fabrika', name: 'Lojistik Merkezi', emoji: '🚚', description: 'Tedarik zinciri güçleniyor.', tier: 4, unlockAt: 480_000, baseCost: 140_000, baseIncome: 310_719, costMultiplier: 1.22 },
  { id: 'mobil_app', name: 'Mobil Uygulama', emoji: '📱', description: 'Abonelik geliri akıyor.', tier: 4, unlockAt: 480_000, baseCost: 160_000, baseIncome: 351_049, costMultiplier: 1.22 },
  { id: 'holding', name: 'Yazılım Şirketi', emoji: '💻', description: 'Teknoloji imparatorluğu.', tier: 5, unlockAt: 8_000_000, baseCost: 800_000, baseIncome: 1_564_103, costMultiplier: 1.22 },
  { id: 'uzay', name: 'Gayrimenkul Portföyü', emoji: '🏙️', description: 'Arsa ve bina yatırımları.', tier: 6, unlockAt: 8_000_000, baseCost: 2_400_000, baseIncome: 4_036_869, costMultiplier: 1.22 },
  { id: 'enerji', name: 'Güneş Enerjisi Santrali', emoji: '☀️', description: 'Temiz enerji, temiz kâr.', tier: 6, unlockAt: 8_000_000, baseCost: 2_200_000, baseIncome: 4_050_978, costMultiplier: 1.22 },
  { id: 'ai', name: 'Holding Birleşmesi', emoji: '🤝', description: 'Rakiplerle stratejik birleşme.', tier: 7, unlockAt: 40_000_000, baseCost: 12_000_000, baseIncome: 18_488_638, costMultiplier: 1.22 },
  { id: 'tuzaq', name: 'Borsa IPO', emoji: '📈', description: 'Halka arz — zirve noktası.', tier: 8, unlockAt: 180_000_000, baseCost: 60_000_000, baseIncome: 77_709_434, costMultiplier: 1.22 },
  { id: 'uydu', name: 'Uydu İnternet Ağı', emoji: '🛰️', description: 'Küresel bağlantı imparatorluğu.', tier: 9, unlockAt: 800_000_000, baseCost: 300_000_000, baseIncome: 360_676_009, costMultiplier: 1.22 },
  { id: 'merkezbankasi', name: 'Küresel Merkez Bankası', emoji: '🏦', description: 'Para basan makine.', tier: 10, unlockAt: 3_600_000_000, baseCost: 1_500_000_000, baseIncome: 1_761_867_821, costMultiplier: 1.22 },
  { id: 'galaksiyum', name: 'Galaktik Tekno-İmparatorluk', emoji: '🌌', description: 'Evreni avucunun içine aldın.', tier: 11, unlockAt: 16_000_000_000, baseCost: 8_000_000_000, baseIncome: 7_221_945_444, costMultiplier: 1.22 },
  { id: 'kripto', name: 'Kripto Borsası', emoji: '₿', description: 'Volatil ama kârlı dijital pazar.', tier: 5, unlockAt: 8_000_000, baseCost: 600_000, baseIncome: 1_187_352, costMultiplier: 1.19 },
  { id: 'nano', name: 'Nano Teknoloji Lab', emoji: '🔬', description: 'Atom ölçeğinde devrim.', tier: 10, unlockAt: 3_600_000_000, baseCost: 1_800_000_000, baseIncome: 1_836_664_310, costMultiplier: 1.22 },
  // Illegal: %50-100 fazla gelir ama heat ve baskın riski yüksek
  { id: 'bahis', name: 'Gizli Bahis Ağı', emoji: '🎲', description: 'Yüksek gelir, yüksek risk.', tier: 3, unlockAt: 110_000, baseCost: 40_000, baseIncome: 116_972, costMultiplier: 1.25, illegal: true, riskChance: 0.06, riskFinePct: 0.18 },
  { id: 'piramit', name: 'Piramit Şema', emoji: '🔺', description: 'Kısa vadede patlar, uzun vadede yakalanırsın.', tier: 5, unlockAt: 8_000_000, baseCost: 900_000, baseIncome: 1_891_130, costMultiplier: 1.25, illegal: true, riskChance: 0.05, riskFinePct: 0.22 },
  { id: 'offshore', name: 'Offshore Hesap', emoji: '🏝️', description: 'Vergiden kaç, radar altında kal.', tier: 7, unlockAt: 40_000_000, baseCost: 6_000_000, baseIncome: 9_511_275, costMultiplier: 1.25, illegal: true, riskChance: 0.04, riskFinePct: 0.15 },
  { id: 'data_center', name: 'Veri Merkezi', emoji: '🖥️', description: 'Bulut altyapısı kiraları.', tier: 4, unlockAt: 480_000, baseCost: 2_088, baseIncome: 7_429, costMultiplier: 1.22 },
  { id: 'drone', name: 'Drone Teslimat Filosu', emoji: '🚁', description: 'Havadan hızlı lojistik.', tier: 6, unlockAt: 8_000_000, baseCost: 7_740, baseIncome: 18_211, costMultiplier: 1.22 },
  { id: 'otel', name: 'Otel Zinciri', emoji: '🏨', description: 'Turizm ve konaklama geliri.', tier: 3, unlockAt: 110_000, baseCost: 1_105, baseIncome: 4_667, costMultiplier: 1.22 },
  { id: 'medya', name: 'Medya Holding', emoji: '📺', description: 'Haber, reklam ve içerik imparatorluğu.', tier: 4, unlockAt: 480_000, baseCost: 2_088, baseIncome: 7_729, costMultiplier: 1.22 },
  { id: 'streaming', name: 'Streaming Platformu', emoji: '🎬', description: 'Abonelik ve reklam geliri.', tier: 4, unlockAt: 480_000, baseCost: 2_088, baseIncome: 7_971, costMultiplier: 1.22 },
  { id: 'ilac', name: 'İlaç Laboratuvarı', emoji: '💊', description: 'Ar-Ge ve patent gelirleri.', tier: 5, unlockAt: 8_000_000, baseCost: 4_108, baseIncome: 14_848, costMultiplier: 1.22 },
  { id: 'sigorta', name: 'Sigorta Şirketi', emoji: '🛡️', description: 'Prim ve yatırım getirisi.', tier: 5, unlockAt: 8_000_000, baseCost: 4_108, baseIncome: 14_229, costMultiplier: 1.22 },
  { id: 'ev_araba', name: 'Elektrikli Araç Fabrikası', emoji: '⚡', description: 'Geleceğin otomobil devi.', tier: 6, unlockAt: 8_000_000, baseCost: 7_740, baseIncome: 20_488, costMultiplier: 1.22 },
  { id: 'futbol_amateur', name: 'Amatör Futbol Kulübü', emoji: '⚽', description: '3. Lig\'de küçük ama tutkulu bir kulüp.', tier: 3, unlockAt: 110_000, baseCost: 1_170, baseIncome: 5_004, costMultiplier: 1.22, category: 'sport' },
  { id: 'futbol_superlig', name: 'Süper Lig Kulübü', emoji: '🏟️', description: 'Stadyum, sponsorluk ve transfer geliri.', tier: 6, unlockAt: 8_000_000, baseCost: 8_342, baseIncome: 21_479, costMultiplier: 1.19, category: 'sport' },
  { id: 'futbol_avrupa', name: 'Avrupa Kupası Kulübü', emoji: '🏆', description: 'Kıtasal şampiyonluk yarışı.', tier: 8, unlockAt: 180_000_000, baseCost: 29_800, baseIncome: 65_114, costMultiplier: 1.20, category: 'sport' },
  { id: 'siyaset_belediye', name: 'Belediye Meclisi', emoji: '🏛️', description: 'Yerel siyasette ilk adım.', tier: 4, unlockAt: 480_000, baseCost: 2_160, baseIncome: 8_658, costMultiplier: 1.22, category: 'politics' },
  { id: 'siyaset_milletvekili', name: 'Milletvekili Ofisi', emoji: '🗳️', description: 'Mecliste lobi gücü.', tier: 6, unlockAt: 8_000_000, baseCost: 8_170, baseIncome: 22_210, costMultiplier: 1.19, category: 'politics' },
  { id: 'siyaset_bakan', name: 'Bakanlık Bütçesi', emoji: '👔', description: 'Bakanlık kaynakları ve düzenleme.', tier: 8, unlockAt: 180_000_000, baseCost: 29_000, baseIncome: 64_827, costMultiplier: 1.20, category: 'politics' },
  { id: 'siyaset_cumhurbaskanligi', name: 'Cumhurbaşkanlığı Kampanyası', emoji: '🎖️', description: 'Ülkenin zirvesine oyna.', tier: 10, unlockAt: 3_600_000_000, baseCost: 101_346, baseIncome: 182_380, costMultiplier: 1.21, category: 'politics' },
  { id: 'kacak_imalat', name: 'Kaçak İmalat Hattı', emoji: '🔧', description: 'Vergisiz üretim, yüksek risk.', tier: 4, unlockAt: 480_000, baseCost: 2_952, baseIncome: 10_761, costMultiplier: 1.25, illegal: true, category: 'dark', riskChance: 0.07, riskFinePct: 0.16 },
  { id: 'siyah_fabrika', name: 'Siyah Fabrika', emoji: '🏭', description: 'Radar altında yasadışı üretim.', tier: 5, unlockAt: 8_000_000, baseCost: 5_846, baseIncome: 18_085, costMultiplier: 1.25, illegal: true, category: 'dark', riskChance: 0.06, riskFinePct: 0.20 },
  { id: 'silah_ticareti', name: 'Silah Kaçakçılığı', emoji: '🔫', description: 'Tehlikeli ama çok kârlı ağ.', tier: 7, unlockAt: 40_000_000, baseCost: 21_204, baseIncome: 44_150, costMultiplier: 1.21, illegal: true, category: 'dark', riskChance: 0.05, riskFinePct: 0.25 },

  // —— Erken / orta oyun: geri dönüş 20-45 gün (~4-9 dk real) ——
  { id: 'berber', name: 'Berber & Kuaför', emoji: '💈', description: 'Mahallede güvenilir gelir.', tier: 1, unlockAt: 0, baseCost: 250, baseIncome: 2_700, costMultiplier: 1.16 },
  { id: 'firin', name: 'Fırın & Pastane', emoji: '🥐', description: 'Taze ekmek, sıcak kâr.', tier: 1, unlockAt: 0, baseCost: 420, baseIncome: 4_300, costMultiplier: 1.16 },
  { id: 'cicekci', name: 'Çiçekçi', emoji: '💐', description: 'Çiçek satar, mutluluk taşır.', tier: 1, unlockAt: 0, baseCost: 700, baseIncome: 6_000, costMultiplier: 1.16 },
  { id: 'giyim', name: 'Giyim Mağazası', emoji: '👔', description: 'Moda perakende zinciri.', tier: 2, unlockAt: 0, baseCost: 5_500, baseIncome: 16_733, costMultiplier: 1.16 },
  { id: 'gym', name: 'Spor Salonu Zinciri', emoji: '🏋️', description: 'Abonelik bazlı fitness.', tier: 2, unlockAt: 8_000, baseCost: 9_000, baseIncome: 25_916, costMultiplier: 1.17 },
  { id: 'kargo', name: 'Kargo & Kurye', emoji: '📦', description: 'Şehir içi hızlı teslimat.', tier: 3, unlockAt: 500, baseCost: 14_000, baseIncome: 38_487, costMultiplier: 1.22 },
  { id: 'reklam_ajansi', name: 'Reklam Ajansı', emoji: '📣', description: 'Markalar için kampanya yönetimi.', tier: 3, unlockAt: 22_000, baseCost: 20_000, baseIncome: 52_814, costMultiplier: 1.22 },
  { id: 'insaat', name: 'İnşaat Firması', emoji: '🏗️', description: 'Konut ve ticari projeler.', tier: 4, unlockAt: 360_000, baseCost: 130_000, baseIncome: 335_104, costMultiplier: 1.22 },
  { id: 'hukuk', name: 'Hukuk Bürosu', emoji: '⚖️', description: 'Kurumsal dava ve danışmanlık.', tier: 4, unlockAt: 400_000, baseCost: 150_000, baseIncome: 354_602, costMultiplier: 1.22 },
  { id: 'cikolata', name: 'Çikolata Fabrikası', emoji: '🍫', description: 'Tatlı bir imparatorluk.', tier: 3, unlockAt: 35_000, baseCost: 28_000, baseIncome: 74_174, costMultiplier: 1.22 },
  { id: 'pet_shop', name: 'Pet Shop Zinciri', emoji: '🐾', description: 'Evcil hayvan pazarı.', tier: 2, unlockAt: 10_000, baseCost: 11_000, baseIncome: 34_822, costMultiplier: 1.17 },
  { id: 'oyun_studio', name: 'Oyun Stüdyosu', emoji: '🎮', description: 'Indie oyunlar, büyük getiri.', tier: 4, unlockAt: 150_000, baseCost: 80_000, baseIncome: 196_025, costMultiplier: 1.22 },
  { id: 'temizlik', name: 'Temizlik & Facility', emoji: '🧹', description: 'AVM ve ofis sözleşmeleri.', tier: 3, unlockAt: 40_000, baseCost: 30_000, baseIncome: 78_156, costMultiplier: 1.22 },
  { id: 'emlak_ofis', name: 'Emlak Ofisi', emoji: '🏠', description: 'Komisyon ve kiralama geliri.', tier: 4, unlockAt: 180_000, baseCost: 90_000, baseIncome: 239_748, costMultiplier: 1.22 },
  { id: 'hastane', name: 'Özel Hastane', emoji: '🏥', description: 'Sağlık turizmi ve sigorta.', tier: 5, unlockAt: 450_000, baseCost: 350_000, baseIncome: 800_132, costMultiplier: 1.19 },
  { id: 'universite', name: 'Özel Üniversite', emoji: '🎓', description: 'Kampüs, araştırma, öğrenim.', tier: 5, unlockAt: 650_000, baseCost: 500_000, baseIncome: 1_055_121, costMultiplier: 1.19 },
  { id: 'havayolu', name: 'Havayolu Şirketi', emoji: '✈️', description: 'Yolcu ve kargo hatları.', tier: 6, unlockAt: 1_800_000, baseCost: 1_600_000, baseIncome: 2_482_385, costMultiplier: 1.19 },
  { id: 'liman', name: 'Liman İşletmesi', emoji: '⚓', description: 'Konteyner ve gemi trafiği.', tier: 6, unlockAt: 2_500_000, baseCost: 2_000_000, baseIncome: 3_031_963, costMultiplier: 1.19 },
  { id: 'ruzgar', name: 'Rüzgar Enerji Parkı', emoji: '🌬️', description: 'Offshore türbinler.', tier: 6, unlockAt: 2_200_000, baseCost: 1_800_000, baseIncome: 3_180_507, costMultiplier: 1.19 },
  { id: 'maden', name: 'Maden Ocağı', emoji: '⛏️', description: 'Ham madde ihracatı.', tier: 5, unlockAt: 800_000, baseCost: 600_000, baseIncome: 1_133_852, costMultiplier: 1.19 },
  { id: 'nukleer', name: 'Nükleer Santral', emoji: '☢️', description: 'Dev yatırım, dev güç.', tier: 7, unlockAt: 8_000_000, baseCost: 8_000_000, baseIncome: 13_452_905, costMultiplier: 1.20 },
  { id: 'tarim_tek', name: 'Tarım Teknoloji Kooperatifi', emoji: '🌾', description: 'Dikey tarım ve tohum patenti.', tier: 5, unlockAt: 550_000, baseCost: 420_000, baseIncome: 988_369, costMultiplier: 1.19 },

  // —— Lüks (milyoner+) — geri dönüş 4-12 saat real ——
  { id: 'yacht_filo', name: 'Süper Yat Filosu', emoji: '🛥️', description: 'Charter ve özel seyir.', tier: 8, unlockAt: 40_000_000, baseCost: 18_000_000, baseIncome: 20_469_155, costMultiplier: 1.21, category: 'luxury' },
  { id: 'formula1', name: 'Formula 1 Takımı', emoji: '🏎️', description: 'Podyum, sponsor, marka değeri.', tier: 9, unlockAt: 180_000_000, baseCost: 80_000_000, baseIncome: 82_417_181, costMultiplier: 1.22, category: 'luxury' },
  { id: 'casino_legal', name: 'Casino İmparatorluğu', emoji: '🎰', description: 'Las Vegas tarzı zincir.', tier: 8, unlockAt: 55_000_000, baseCost: 24_000_000, baseIncome: 25_649_181, costMultiplier: 1.21, category: 'luxury' },
  { id: 'adalar', name: 'Özel Ada Zinciri', emoji: '🏝️', description: 'Ultra lüks resort portföyü.', tier: 9, unlockAt: 250_000_000, baseCost: 120_000_000, baseIncome: 118_975_926, costMultiplier: 1.22, category: 'luxury' },
  { id: 'saat_marka', name: 'Lüks Saat Markası', emoji: '⌚', description: 'Swiss craftsmanship imajı.', tier: 7, unlockAt: 15_000_000, baseCost: 8_000_000, baseIncome: 11_085_676, costMultiplier: 1.20, category: 'luxury' },
  { id: 'jet_filo', name: 'Özel Jet Filosu', emoji: '🛩️', description: 'Business aviation kiralama.', tier: 8, unlockAt: 70_000_000, baseCost: 30_000_000, baseIncome: 37_961_142, costMultiplier: 1.21, category: 'luxury' },
  { id: 'sanat_galeri', name: 'Sanat Galerisi & Müzayede', emoji: '🖼️', description: 'Picasso\'dan NFT\'ye.', tier: 7, unlockAt: 12_000_000, baseCost: 6_000_000, baseIncome: 8_011_265, costMultiplier: 1.20, category: 'luxury' },
  { id: 'moda_evi', name: 'Haute Couture Moda Evi', emoji: '👗', description: 'Podyum ve parfüm imparatorluğu.', tier: 8, unlockAt: 48_000_000, baseCost: 20_000_000, baseIncome: 23_759_097, costMultiplier: 1.21, category: 'luxury' },

  // —— Finans (sermaye oyunu) ——
  { id: 'banka_ozel', name: 'Özel Yatırım Bankası', emoji: '🏛️', description: 'HNWI müşteri portföyü.', tier: 7, unlockAt: 11_000_000, baseCost: 7_000_000, baseIncome: 9_281_197, costMultiplier: 1.20, category: 'finance' },
  { id: 'hedge_fund', name: 'Hedge Fon', emoji: '📊', description: 'Agresif getiri stratejileri.', tier: 8, unlockAt: 38_000_000, baseCost: 18_000_000, baseIncome: 20_760_532, costMultiplier: 1.21, category: 'finance' },
  { id: 'private_equity', name: 'Private Equity Fonu', emoji: '💼', description: 'Şirket al, birleştir, sat.', tier: 8, unlockAt: 60_000_000, baseCost: 28_000_000, baseIncome: 36_700_358, costMultiplier: 1.22, category: 'finance' },
  { id: 'venture_capital', name: 'Venture Capital', emoji: '🚀', description: 'Unicorn avcısı.', tier: 7, unlockAt: 18_000_000, baseCost: 10_000_000, baseIncome: 12_994_572, costMultiplier: 1.20, category: 'finance' },
  { id: 'family_office', name: 'Family Office', emoji: '👨‍👩‍👧‍👦', description: 'Hanedan servet yönetimi.', tier: 9, unlockAt: 300_000_000, baseCost: 150_000_000, baseIncome: 141_078_173, costMultiplier: 1.22, category: 'finance' },
  { id: 'reasurans', name: 'Reasürans Şirketi', emoji: '📋', description: 'Sigortacıların sigortacısı.', tier: 6, unlockAt: 3_500_000, baseCost: 2_500_000, baseIncome: 3_928_997, costMultiplier: 1.19, category: 'finance' },
  { id: 'borsa_araci', name: 'Aracı Kurum', emoji: '📉', description: 'Komisyon ve margin geliri.', tier: 6, unlockAt: 4_000_000, baseCost: 3_000_000, baseIncome: 4_201_021, costMultiplier: 1.19, category: 'finance' },

  // —— Bilim & uzay ——
  { id: 'biyotek', name: 'Biyoteknoloji Lab', emoji: '🧬', description: 'Gen düzenleme ve ilaç.', tier: 7, unlockAt: 14_000_000, baseCost: 9_000_000, baseIncome: 13_084_549, costMultiplier: 1.20, category: 'science' },
  { id: 'uzay_istasyonu', name: 'Uzay İstasyonu Modülü', emoji: '🛸', description: 'Düşük yörünge laboratuvarı.', tier: 9, unlockAt: 220_000_000, baseCost: 100_000_000, baseIncome: 101_982_370, costMultiplier: 1.22, category: 'science' },
  { id: 'uydu_fab', name: 'Uydu Üretim Tesisi', emoji: '🏭', description: 'Yörüngeye seri üretim.', tier: 8, unlockAt: 85_000_000, baseCost: 40_000_000, baseIncome: 49_513_203, costMultiplier: 1.21, category: 'science' },
  { id: 'havacilik', name: 'Havacılık Ar-Ge Merkezi', emoji: '🔭', description: 'Hipersonik ve savunma.', tier: 8, unlockAt: 95_000_000, baseCost: 45_000_000, baseIncome: 56_500_995, costMultiplier: 1.21, category: 'science' },
  { id: 'gen_terapi', name: 'Gen Terapisi Kliniği', emoji: '💉', description: 'Yaşam süresi uzatma pazarı.', tier: 7, unlockAt: 20_000_000, baseCost: 12_000_000, baseIncome: 15_517_768, costMultiplier: 1.20, category: 'science' },
  { id: 'superbilgisayar', name: 'Süper Bilgisayar Merkezi', emoji: '💻', description: 'AI eğitim kapasitesi kirala.', tier: 8, unlockAt: 65_000_000, baseCost: 35_000_000, baseIncome: 42_766_191, costMultiplier: 1.21, category: 'science' },

  // —— Spor / siyaset / yeraltı genişlemesi ——
  { id: 'futbol_dunya', name: 'Dünya Kupası Organizasyonu', emoji: '🌍', description: 'Global futbol ekonomisi.', tier: 10, unlockAt: 1_200_000_000, baseCost: 700_000_000, baseIncome: 742_037_663, costMultiplier: 1.23, category: 'sport' },
  { id: 'basketbol', name: 'Profesyonel Basketbol Ligi', emoji: '🏀', description: 'Franchise ve yayın hakları.', tier: 7, unlockAt: 16_000_000, baseCost: 10_000_000, baseIncome: 14_232_597, costMultiplier: 1.20, category: 'sport' },
  { id: 'espor', name: 'eSpor Organizasyonu', emoji: '🎯', description: 'Turnuva, sponsor, skin.', tier: 5, unlockAt: 700_000, baseCost: 550_000, baseIncome: 1_046_384, costMultiplier: 1.19, category: 'sport' },
  { id: 'siyaset_dunya', name: 'BM Daimi Temsilciliği', emoji: '🌐', description: 'Küresel lobi ve diplomasi.', tier: 11, unlockAt: 3_500_000_000, baseCost: 2_000_000_000, baseIncome: 1_975_145_366, costMultiplier: 1.23, category: 'politics' },
  { id: 'siyaset_lobi', name: 'Uluslararası Lobi Ağı', emoji: '🤝', description: 'Devletler arası nüfuz.', tier: 9, unlockAt: 350_000_000, baseCost: 200_000_000, baseIncome: 215_556_612, costMultiplier: 1.22, category: 'politics' },
  // Illegal: %50-100 fazla gelir, yüksek risk
  { id: 'cyber_kara', name: 'Siber Suç Şebekesi', emoji: '💻', description: 'Veri ve fidye geliri.', tier: 6, unlockAt: 20_000_000, baseCost: 5_500_000, baseIncome: 7_986_821, costMultiplier: 1.22, illegal: true, category: 'dark', riskChance: 0.06, riskFinePct: 0.22 },
  { id: 'kripto_aklama', name: 'Kripto Aklama Hattı', emoji: '🪙', description: 'Mixer ve offshore zincir.', tier: 7, unlockAt: 100_000_000, baseCost: 30_000_000, baseIncome: 43_995_906, costMultiplier: 1.23, illegal: true, category: 'dark', riskChance: 0.05, riskFinePct: 0.20 },
  { id: 'veri_broker', name: 'Veri Brokerlığı', emoji: '📡', description: 'Gölge pazar istihbaratı.', tier: 8, unlockAt: 300_000_000, baseCost: 120_000_000, baseIncome: 168_203_371, costMultiplier: 1.22, illegal: true, category: 'dark', riskChance: 0.04, riskFinePct: 0.18 },
  { id: 'kacak_sigara', name: 'Kaçak Sigara Kaçakçılığı', emoji: '🚬', description: 'Gümrük kaçakçılığı, kolay para ama riskli.', tier: 2, unlockAt: 25_000, baseCost: 8_000, baseIncome: 24_711, costMultiplier: 1.19, illegal: true, riskChance: 0.05, riskFinePct: 0.12 },
  { id: 'sahte_evrak', name: 'Sahte Evrak Basımevi', emoji: '📄', description: 'Kimlik, pasaport, diploma — gizli baskı.', tier: 3, unlockAt: 150_000, baseCost: 55_000, baseIncome: 127_602, costMultiplier: 1.19, illegal: true, riskChance: 0.07, riskFinePct: 0.16 },
  { id: 'gizli_kumarhane', name: 'Yeraltı Kumarhane Ağı', emoji: '🎰', description: 'VIP salonlar, yüksek bahis, yüksek risk.', tier: 4, unlockAt: 580_000, baseCost: 200_000, baseIncome: 426_493, costMultiplier: 1.25, illegal: true, riskChance: 0.08, riskFinePct: 0.18 },
  { id: 'banka_dolandirici', name: 'Fintech Dolandırıcılığı', emoji: '🕵️', description: 'Sahte yatırım platformları, phishing.', tier: 4, unlockAt: 700_000, baseCost: 240_000, baseIncome: 513_728, costMultiplier: 1.25, illegal: true, category: 'dark', riskChance: 0.07, riskFinePct: 0.20 },
  { id: 'organize_suc', name: 'Organize Suç Sendikası', emoji: '🦅', description: 'Haraç, koruma, kara ekonomi koordinasyonu.', tier: 5, unlockAt: 3_400_000, baseCost: 1_200_000, baseIncome: 2_469_576, costMultiplier: 1.25, illegal: true, category: 'dark', riskChance: 0.06, riskFinePct: 0.25 },
  { id: 'paralel_banka', name: 'Gölge Bankacılık', emoji: '🏦', description: 'Kayıt dışı kredi ve sermaye.', tier: 6, unlockAt: 18_000_000, baseCost: 5_000_000, baseIncome: 7_439_271, costMultiplier: 1.21, illegal: true, category: 'dark', riskChance: 0.05, riskFinePct: 0.22 },

  // —— MEGA PROJELER (tier 12–20) — geri dönüş 1-3 hafta real ——
  { id: 'uzay_turizmi', name: 'Uzay Turizmi Şirketi', emoji: '🌠', description: 'Suborbital ve lunar excursion.', tier: 12, unlockAt: 15_000_000_000, baseCost: 12_000_000_000, baseIncome: 10_197_564_747, costMultiplier: 1.22 },
  { id: 'kuantum', name: 'Kuantum Bilgisayar Kampüsü', emoji: '⚛️', description: 'Qubit kapasitesi sat.', tier: 13, unlockAt: 35_000_000_000, baseCost: 30_000_000_000, baseIncome: 25_990_547_558, costMultiplier: 1.23 },
  { id: 'fuzyon', name: 'Füzyon Reaktörü', emoji: '🔥', description: 'Sonsuz enerji, trilyonluk yatırım.', tier: 14, unlockAt: 80_000_000_000, baseCost: 70_000_000_000, baseIncome: 110_281_028_929, costMultiplier: 1.23, ipoRequirement: 11 },
  { id: 'mars', name: 'Mars Kolonisi', emoji: '🔴', description: 'Kırmızı gezegende şehir kur.', tier: 15, unlockAt: 180_000_000_000, baseCost: 160_000_000_000, baseIncome: 272_633_991_481, costMultiplier: 1.24, ipoRequirement: 11 },
  { id: 'asteroid', name: 'Asteroit Madenciliği', emoji: '☄️', description: 'Platin ve nadir element.', tier: 16, unlockAt: 400_000_000_000, baseCost: 360_000_000_000, baseIncome: 894_733_557_126, costMultiplier: 1.24 },
  { id: 'sovereign_fund', name: 'Ulusal Varlık Fonu', emoji: '💰', description: 'Ülke bütçesinden pay al.', tier: 17, unlockAt: 900_000_000_000, baseCost: 800_000_000_000, baseIncome: 1_600_000_000_000, costMultiplier: 1.25, category: 'finance', ipoRequirement: 13 },
  { id: 'su_monopol', name: 'Küresel Su Hakları', emoji: '💧', description: 'Nehir ve aquifer lisansları.', tier: 18, unlockAt: 2_000_000_000_000, baseCost: 1_800_000_000_000, baseIncome: 6_729_351_536_910, costMultiplier: 1.25, ipoRequirement: 13 },
  { id: 'dunya_duzeni', name: 'Dünya Ekonomik Konseyi', emoji: '🌐', description: 'Küresel ticaret kurallarını yaz.', tier: 19, unlockAt: 4_500_000_000_000, baseCost: 4_000_000_000_000, baseIncome: 13_333_333_333_333, costMultiplier: 1.26, category: 'politics', ipoRequirement: 13 },
  { id: 'multiverse', name: 'Çoklu Evren Ticaret Ağı', emoji: '♾️', description: 'Son sınır — başka boyutlardan vergi.', tier: 20, unlockAt: 10_000_000_000_000, baseCost: 9_000_000_000_000, baseIncome: 30_000_000_000_000, costMultiplier: 1.26, ipoRequirement: 14 },

  // —— Ek işletmeler (düzeltilmiş geri dönüş oranları) ——
  { id: 'market_zincir', name: 'Market Zinciri', emoji: '🛍️', description: 'Mahalle marketlerinden zincire.', tier: 2, unlockAt: 4_000, baseCost: 7_000, baseIncome: 20_577, costMultiplier: 1.17 },
  { id: 'otopark', name: 'Otopark İşletmesi', emoji: '🅿️', description: 'Şehir merkezinde park geliri.', tier: 2, unlockAt: 8_000, baseCost: 10_000, baseIncome: 34_139, costMultiplier: 1.17 },
  { id: 'bahce_merkez', name: 'Bahçe & Peyzaj', emoji: '🌿', description: 'Villa ve site projeleri.', tier: 2, unlockAt: 10_000, baseCost: 12_000, baseIncome: 36_478, costMultiplier: 1.17 },
  { id: 'optik', name: 'Optik Zinciri', emoji: '👓', description: 'Gözlük ve lens satışı.', tier: 3, unlockAt: 25_000, baseCost: 22_000, baseIncome: 67_629, costMultiplier: 1.22 },
  { id: 'sinema', name: 'Sinema Zinciri', emoji: '🎬', description: 'Salon, patlamış mısır, IMAX.', tier: 3, unlockAt: 32_000, baseCost: 28_000, baseIncome: 81_279, costMultiplier: 1.22 },
  { id: 'veteriner', name: 'Veteriner Kliniği', emoji: '🐕', description: 'Evcil hayvan sağlığı.', tier: 3, unlockAt: 45_000, baseCost: 38_000, baseIncome: 99_563, costMultiplier: 1.22 },
  { id: 'catering', name: 'Catering Şirketi', emoji: '🍱', description: 'Kurumsal etkinlik yemekleri.', tier: 3, unlockAt: 50_000, baseCost: 42_000, baseIncome: 107_898, costMultiplier: 1.22 },
  { id: 'guvenlik', name: 'Güvenlik Şirketi', emoji: '🛡️', description: 'Özel koruma ve alarm.', tier: 3, unlockAt: 60_000, baseCost: 50_000, baseIncome: 137_043, costMultiplier: 1.22 },
  { id: 'egitim_app', name: 'Eğitim Uygulaması', emoji: '📚', description: 'Online kurs ve abonelik.', tier: 3, unlockAt: 75_000, baseCost: 65_000, baseIncome: 161_730, costMultiplier: 1.22 },
  { id: 'geri_donusum', name: 'Geri Dönüşüm Tesisi', emoji: '♻️', description: 'Atıktan hammadde.', tier: 4, unlockAt: 440_000, baseCost: 170_000, baseIncome: 371_078, costMultiplier: 1.22 },
  { id: 'coworking', name: 'Coworking Ağı', emoji: '🏢', description: 'Esnek ofis kiralama.', tier: 4, unlockAt: 140_000, baseCost: 95_000, baseIncome: 222_525, costMultiplier: 1.22 },
  { id: 'mobilya', name: 'Mobilya Fabrikası', emoji: '🪑', description: 'Perakende ve toptan üretim.', tier: 4, unlockAt: 170_000, baseCost: 110_000, baseIncome: 256_791, costMultiplier: 1.22 },
  { id: 'radyo', name: 'Radyo & Podcast Ağı', emoji: '🎙️', description: 'Yayın hakları ve reklam.', tier: 4, unlockAt: 200_000, baseCost: 125_000, baseIncome: 285_724, costMultiplier: 1.22 },
  { id: 'mikrokredi', name: 'Mikrokredi Kurumu', emoji: '💳', description: 'Küçük işletmelere kredi.', tier: 4, unlockAt: 250_000, baseCost: 155_000, baseIncome: 293_809, costMultiplier: 1.19, category: 'finance' },
  { id: 'su_aritma', name: 'Su Arıtma Tesisi', emoji: '💧', description: 'Endüstriyel ve belediye sözleşmeleri.', tier: 5, unlockAt: 480_000, baseCost: 370_000, baseIncome: 842_097, costMultiplier: 1.19 },
  { id: 'yazilim_outsource', name: 'Yazılım Outsource', emoji: '👨‍💻', description: 'Global yazılım projeleri.', tier: 5, unlockAt: 580_000, baseCost: 430_000, baseIncome: 849_542, costMultiplier: 1.19 },
  { id: 'kuyumcu', name: 'Kuyumcu Zinciri', emoji: '💍', description: 'Altın ve mücevher.', tier: 5, unlockAt: 750_000, baseCost: 600_000, baseIncome: 1_119_500, costMultiplier: 1.19, category: 'luxury' },
  { id: 'telekom', name: 'Telekom Operatörü', emoji: '📡', description: 'Mobil ve fiber altyapı.', tier: 6, unlockAt: 1_600_000, baseCost: 1_400_000, baseIncome: 2_436_419, costMultiplier: 1.19 },
  { id: 'nft_borsa', name: 'Dijital Varlık Borsası', emoji: '🖼️', description: 'NFT ve token ticareti.', tier: 6, unlockAt: 6_000_000, baseCost: 5_000_000, baseIncome: 7_375_473, costMultiplier: 1.20, category: 'finance' },
  { id: 'golf_kulup', name: 'Uluslararası Golf Kulübü', emoji: '⛳', description: 'Üyelik ve turnuva geliri.', tier: 7, unlockAt: 13_000_000, baseCost: 8_000_000, baseIncome: 10_619_321, costMultiplier: 1.20, category: 'luxury' },
  { id: 'arastirma_enst', name: 'Araştırma Enstitüsü', emoji: '🔭', description: 'Patent ve lisans gelirleri.', tier: 8, unlockAt: 100_000_000, baseCost: 55_000_000, baseIncome: 70_525_026, costMultiplier: 1.21, category: 'science' },
  { id: 'roket_fab', name: 'Roket Üretim Tesisi', emoji: '🚀', description: 'Ticari fırlatma ve uydu taşıma.', tier: 11, unlockAt: 5_000_000_000, baseCost: 3_500_000_000, baseIncome: 3_104_439_237, costMultiplier: 1.23, category: 'science' },
  { id: 'dunya_hava', name: 'Küresel Hava Trafik Ağı', emoji: '🌐', description: 'Hava sahası ve rota lisansları.', tier: 10, unlockAt: 1_500_000_000, baseCost: 900_000_000, baseIncome: 892_781_779, costMultiplier: 1.22 },
  { id: 'yapay_organ', name: 'Yapay Organ Fabrikası', emoji: '🫀', description: 'Biyobaskı ve transplant pazarı.', tier: 12, unlockAt: 12_000_000_000, baseCost: 9_000_000_000, baseIncome: 7_438_474_386, costMultiplier: 1.22, category: 'science' },
  { id: 'zaman_bank', name: 'Zaman Bankası', emoji: '⏳', description: 'Gelecek gelirini bugüne sat.', tier: 13, unlockAt: 28_000_000_000, baseCost: 25_000_000_000, baseIncome: 18_578_761_080, costMultiplier: 1.23, category: 'finance' },

  // —— Tier 3 boşluk doldurucu ——
  { id: 'guzellik', name: 'Güzellik Merkezi', emoji: '💅', description: 'Kuaför, nail art, spa zinciri.', tier: 3, unlockAt: 320_000, baseCost: 45_000, baseIncome: 108_358, costMultiplier: 1.22 },
  { id: 'spor_okulu', name: 'Spor Okulu', emoji: '🏅', description: 'Kurs ve turnuva gelirleri.', tier: 3, unlockAt: 120_000, baseCost: 40_000, baseIncome: 104_228, costMultiplier: 1.22, category: 'sport' },
  { id: 'akaryakit', name: 'Akaryakıt İstasyonu', emoji: '⛽', description: 'Benzin, market, oto yıkama.', tier: 3, unlockAt: 60_000, baseCost: 48_000, baseIncome: 129_326, costMultiplier: 1.22 },
  { id: 'fotograf_stud', name: 'Fotoğraf Stüdyosu', emoji: '📷', description: 'Düğün, ticari ve reklam çekimi.', tier: 3, unlockAt: 72_000, baseCost: 55_000, baseIncome: 149_372, costMultiplier: 1.22 },

  // —— Tier 4 işletmeler ——
  { id: 'ic_mimar', name: 'İç Mimar Ağı', emoji: '🛋️', description: 'Villa ve otel tasarım projeleri.', tier: 4, unlockAt: 320_000, baseCost: 120_000, baseIncome: 283_479, costMultiplier: 1.22 },
  { id: 'tatil_koyu', name: 'Tatil Köyü', emoji: '🏖️', description: 'All-inclusive resort zinciri.', tier: 4, unlockAt: 360_000, baseCost: 140_000, baseIncome: 249_460, costMultiplier: 1.22, category: 'luxury' },
  { id: 'fitness_app', name: 'Fitness Uygulaması', emoji: '🏃', description: 'Antrenman aboneliği ve PT.', tier: 4, unlockAt: 400_000, baseCost: 155_000, baseIncome: 369_157, costMultiplier: 1.22 },
  { id: 'fulfillment', name: 'Fulfillment Merkezi', emoji: '📦', description: 'E-ticaret depo ve lojistik.', tier: 4, unlockAt: 440_000, baseCost: 170_000, baseIncome: 374_646, costMultiplier: 1.22 },

  // —— Tier 5 işletmeler ——
  { id: 'online_egitim', name: 'Online Eğitim Platformu', emoji: '🎓', description: 'Kurs, sertifika ve bootcamp.', tier: 5, unlockAt: 1_600_000, baseCost: 1_200_000, baseIncome: 2_550_782, costMultiplier: 1.19 },
  { id: 'biyoteknoloji', name: 'Biyoteknoloji Firması', emoji: '🧬', description: 'CRISPR, ilaç geliştirme.', tier: 5, unlockAt: 2_400_000, baseCost: 1_900_000, baseIncome: 3_054_462, costMultiplier: 1.19, category: 'science' },
]

export const UPGRADES: UpgradeDef[] = [
  { id: 'global_x2', name: 'Kurumsal Büyüme', description: 'Tüm gelir x2', cost: 9_000, effect: 'global_mult', value: 2, requiresTotalEarned: 5_000 },
  { id: 'stajyer_x2', name: 'Franchise Sistemi', description: 'Limonata geliri x2', cost: 450, effect: 'producer_mult', value: 2, producerId: 'stajyer' },
  { id: 'robot_x2', name: 'SEO Optimizasyonu', description: 'E-ticaret geliri x2', cost: 3_750, effect: 'producer_mult', value: 2, producerId: 'robot' },
  { id: 'fabrika_x2', name: 'Depo Otomasyonu', description: 'Lojistik geliri x2', cost: 42_500, effect: 'producer_mult', value: 2, producerId: 'fabrika' },
  { id: 'holding_x2', name: 'Bulut Altyapısı', description: 'Yazılım geliri x2', cost: 175_000, effect: 'producer_mult', value: 2, producerId: 'holding' },
  { id: 'ofis_x2', name: 'Franchise Genişlemesi', description: 'Restoran geliri x2', cost: 21_000, effect: 'producer_mult', value: 2, producerId: 'ofis' },
  { id: 'uzay_x2', name: 'Portföy Yönetimi', description: 'Gayrimenkul geliri x2', cost: 600_000, effect: 'producer_mult', value: 2, producerId: 'uzay' },
  { id: 'ai_x2', name: 'Birleşme Sinergisi', description: 'Holding geliri x2', cost: 2_750_000, effect: 'producer_mult', value: 2, producerId: 'ai' },
  { id: 'tuzaq_x2', name: 'Halka Arz Boost', description: 'IPO geliri x2', cost: 12_500_000, effect: 'producer_mult', value: 2, producerId: 'tuzaq' },
  { id: 'global_x3', name: 'Global Expansion', description: 'Tüm gelir x1.5', cost: 225_000, effect: 'global_mult', value: 1.5, requiresTotalEarned: 240_000 },
  { id: 'uydu_x2', name: 'Orbital Verimlilik', description: 'Uydu ağı geliri x2', cost: 9_000_000, effect: 'producer_mult', value: 2, producerId: 'uydu' },
  { id: 'merkezbankasi_x2', name: 'Para Politikası', description: 'Merkez bankası geliri x2', cost: 42_500_000, effect: 'producer_mult', value: 2, producerId: 'merkezbankasi' },
  { id: 'global_mega', name: 'Süper Büyüme', description: 'Tüm gelir x2', cost: 22_500_000, effect: 'global_mult', value: 2, requiresTotalEarned: 12_000_000 },
  { id: 'kafe_x2', name: 'Franchise Kahve', description: 'Kahve zinciri geliri x2', cost: 11_000, effect: 'producer_mult', value: 2, producerId: 'kafe' },
  { id: 'mobil_app_x2', name: 'Premium Abonelik', description: 'Mobil uygulama geliri x2', cost: 90_000, effect: 'producer_mult', value: 2, producerId: 'mobil_app' },
  { id: 'enerji_x2', name: 'Panel Verimliliği', description: 'Güneş santrali geliri x2', cost: 900_000, effect: 'producer_mult', value: 2, producerId: 'enerji' },
  { id: 'offshore_laundry', name: 'Offshore Aklama', description: 'Illegal gelir −10%, heat −20%', cost: 4_250_000, effect: 'producer_mult', value: 0.9, producerId: 'offshore' },
  { id: 'otel_x2', name: 'Otel Franchise', description: 'Otel zinciri geliri x2', cost: 17_500, effect: 'producer_mult', value: 2, producerId: 'otel' },
  { id: 'medya_x2', name: 'Medya İmparatorluğu', description: 'Medya holding geliri x2', cost: 110_000, effect: 'producer_mult', value: 2, producerId: 'medya' },
  { id: 'futbol_x2', name: 'Transfer Sezonu', description: 'Futbol kulüpleri geliri x2', cost: 475_000, effect: 'producer_mult', value: 2, producerId: 'futbol_superlig' },
  { id: 'siyaset_x2', name: 'Etki Ağı', description: 'Tüm gelir x1.5', cost: 900_000, effect: 'global_mult', value: 1.5, requiresTotalEarned: 150_000_000 },
  { id: 'siyah_fabrika_x2', name: 'Gizli Üretim', description: 'Siyah fabrika geliri x2', cost: 210_000, effect: 'producer_mult', value: 2, producerId: 'siyah_fabrika' },
  // — Tier 1–3 erken oyun —
  { id: 'berber_x2', name: 'Randevu Sistemi', description: 'Berber geliri x2', cost: 475, effect: 'producer_mult', value: 2, producerId: 'berber' },
  { id: 'giyim_x2', name: 'Sezon Koleksiyonu', description: 'Giyim mağazası geliri x2', cost: 3_400, effect: 'producer_mult', value: 2, producerId: 'giyim' },
  { id: 'gym_x2', name: 'Premium Üyelik', description: 'Spor salonu geliri x2', cost: 4_100, effect: 'producer_mult', value: 2, producerId: 'gym' },
  { id: 'kargo_x2', name: 'Ekspres Teslimat', description: 'Kargo geliri x2', cost: 14_000, effect: 'producer_mult', value: 2, producerId: 'kargo' },
  { id: 'reklam_ajansi_x2', name: 'Medya Planlama', description: 'Reklam ajansı geliri x2', cost: 16_000, effect: 'producer_mult', value: 2, producerId: 'reklam_ajansi' },
  { id: 'cikolata_x2', name: 'Export Hattı', description: 'Çikolata fabrikası geliri x2', cost: 19_000, effect: 'producer_mult', value: 2, producerId: 'cikolata' },
  { id: 'early_global_15', name: 'Erken Büyüme', description: 'Tüm gelir x1.5', cost: 42_500, effect: 'global_mult', value: 1.5, requiresTotalEarned: 15_000 },
  // — Tier 4–6 kategori —
  { id: 'insaat_x2', name: 'Mega Proje', description: 'İnşaat geliri x2', cost: 60_000, effect: 'producer_mult', value: 2, producerId: 'insaat', requiresTotalEarned: 80_000 },
  { id: 'hukuk_x2', name: 'Uluslararası Dava', description: 'Hukuk bürosu geliri x2', cost: 70_000, effect: 'producer_mult', value: 2, producerId: 'hukuk', requiresTotalEarned: 90_000 },
  { id: 'oyun_studio_x2', name: 'AAA Stüdyo', description: 'Oyun stüdyosu geliri x2', cost: 80_000, effect: 'producer_mult', value: 2, producerId: 'oyun_studio', requiresTotalEarned: 100_000 },
  { id: 'streaming_x2', name: 'Global Yayın', description: 'Streaming geliri x2', cost: 100_000, effect: 'producer_mult', value: 2, producerId: 'streaming', requiresTotalEarned: 110_000 },
  { id: 'ilac_x2', name: 'Patent Portföyü', description: 'İlaç lab geliri x2', cost: 140_000, effect: 'producer_mult', value: 2, producerId: 'ilac', requiresTotalEarned: 200_000 },
  { id: 'sigorta_x2', name: 'Reasürans Anlaşması', description: 'Sigorta geliri x2', cost: 160_000, effect: 'producer_mult', value: 2, producerId: 'sigorta', requiresTotalEarned: 250_000 },
  { id: 'havayolu_x2', name: 'Yeni Rotalar', description: 'Havayolu geliri x2', cost: 275_000, effect: 'producer_mult', value: 2, producerId: 'havayolu', requiresTotalEarned: 800_000 },
  { id: 'legal_bundle', name: 'Portföy Çeşitlendirme', description: 'Tüm gelir x1.25', cost: 225_000, effect: 'global_mult', value: 1.25, requiresTotalEarned: 150_000 },
  { id: 'finance_bundle', name: 'Finans Sinergisi', description: 'Finans kategorisi geliri x2 (banka, fon, VC)', cost: 1_100_000, effect: 'producer_mult', value: 2, producerId: 'banka_ozel', requiresTotalEarned: 5_000_000 },
  { id: 'hedge_fund_x2', name: 'Alpha Strateji', description: 'Hedge fon geliri x2', cost: 1_900_000, effect: 'producer_mult', value: 2, producerId: 'hedge_fund', requiresTotalEarned: 12_000_000 },
  { id: 'venture_capital_x2', name: 'Unicorn Avı', description: 'VC geliri x2', cost: 825_000, effect: 'producer_mult', value: 2, producerId: 'venture_capital', requiresTotalEarned: 8_000_000 },
  { id: 'luxury_bundle', name: 'İmparatorluk Çarpanı', description: 'Tüm gelir x1.5', cost: 2_600_000, effect: 'global_mult', value: 1.5, requiresTotalEarned: 20_000_000, requiresProducer: 'yacht_filo' },
  { id: 'formula1_x2', name: 'Podyum Bonusu', description: 'F1 takımı geliri x2', cost: 6_000_000, effect: 'producer_mult', value: 2, producerId: 'formula1', requiresTotalEarned: 80_000_000 },
  { id: 'casino_legal_x2', name: 'VIP Salon', description: 'Casino geliri x2', cost: 3_400_000, effect: 'producer_mult', value: 2, producerId: 'casino_legal', requiresTotalEarned: 30_000_000 },
  { id: 'sport_bundle', name: 'Holding Çarpanı', description: 'Tüm gelir x1.5', cost: 625_000, effect: 'global_mult', value: 1.5, requiresTotalEarned: 3_000_000, requiresProducer: 'futbol_amateur' },
  { id: 'futbol_amateur_x2', name: 'Altyapı Akademisi', description: 'Amatör kulüp geliri x2', cost: 90_000, effect: 'producer_mult', value: 2, producerId: 'futbol_amateur', requiresProducer: 'futbol_amateur' },
  { id: 'futbol_avrupa_x2', name: 'Şampiyonlar Ligi', description: 'Avrupa kulübü geliri x2', cost: 14_000_000, effect: 'producer_mult', value: 2, producerId: 'futbol_avrupa', requiresProducer: 'futbol_avrupa' },
  { id: 'politics_bundle', name: 'Teşvik Paketi', description: 'Tüm gelir x1.35', cost: 475_000, effect: 'global_mult', value: 1.35, requiresTotalEarned: 30_000_000, requiresProducer: 'siyaset_belediye' },
  { id: 'siyaset_bakan_x2', name: 'Bakanlık Reformu', description: 'Bakanlık geliri x2', cost: 2_100_000, effect: 'producer_mult', value: 2, producerId: 'siyaset_bakan', requiresProducer: 'siyaset_bakan' },
  // — Tier 7+ global & illegal —
  { id: 'global_x4', name: 'Mega Holding', description: 'Tüm gelir x1.5', cost: 11_000_000, effect: 'global_mult', value: 1.5, requiresTotalEarned: 1_000_000_000, requiresUpgrade: 'global_mega' },
  { id: 'global_x5', name: 'Galaktik Expansion', description: 'Tüm gelir x2', cost: 60_000_000, effect: 'global_mult', value: 2, requiresTotalEarned: 200_000_000_000, requiresUpgrade: 'global_x4' },
  { id: 'kripto_x2', name: 'Listing Boost', description: 'Kripto borsası geliri x2', cost: 190_000, effect: 'producer_mult', value: 2, producerId: 'kripto', requiresTotalEarned: 400_000 },
  { id: 'bahis_x2', name: 'Underground Ağ', description: 'Bahis ağı geliri x2', cost: 27_500, effect: 'producer_mult', value: 2, producerId: 'bahis', requiresProducer: 'bahis' },
  { id: 'piramit_x2', name: 'Ponzi Optimizasyonu', description: 'Piramit geliri x2', cost: 240_000, effect: 'producer_mult', value: 2, producerId: 'piramit', requiresProducer: 'piramit' },
  { id: 'kacak_imalat_x2', name: 'Gizli Hat', description: 'Kaçak imalat geliri x2', cost: 75_000, effect: 'producer_mult', value: 2, producerId: 'kacak_imalat', requiresProducer: 'kacak_imalat' },
  { id: 'silah_x2', name: 'Karaborsa Ağı', description: 'Silah ticareti geliri x2', cost: 1_400_000, effect: 'producer_mult', value: 2, producerId: 'silah_ticareti', requiresProducer: 'silah_ticareti' },
  { id: 'illegal_risk_down', name: 'Avukat Ağı', description: 'Illegal baskın riski −15%', cost: 600_000, effect: 'raid_mult', value: 0.85, requiresTotalEarned: 500_000 },
  { id: 'nano_x2', name: 'Nano Patent', description: 'Nano lab geliri x2', cost: 17_500_000, effect: 'producer_mult', value: 2, producerId: 'nano', requiresTotalEarned: 400_000_000 },
  { id: 'nukleer_x2', name: 'Reaktör Upgrade', description: 'Nükleer santral geliri x2', cost: 4_450_000, effect: 'producer_mult', value: 2, producerId: 'nukleer', requiresTotalEarned: 25_000_000 },
  { id: 'data_center_x2', name: 'Cloud Scale', description: 'Veri merkezi geliri x2', cost: 95_000, effect: 'producer_mult', value: 2, producerId: 'data_center', requiresTotalEarned: 100_000 },
  { id: 'private_equity_x2', name: 'Buyout Modu', description: 'PE fonu geliri x2', cost: 2_250_000, effect: 'producer_mult', value: 2, producerId: 'private_equity', requiresTotalEarned: 18_000_000 },
  { id: 'family_office_x2', name: 'Dynasty Trust', description: 'Family office geliri x2', cost: 21_000_000, effect: 'producer_mult', value: 2, producerId: 'family_office', requiresTotalEarned: 150_000_000 },
  // —— YENİ işletme upgradeleri ——
  { id: 'guzellik_x2', name: 'Premium Bakım', description: 'Güzellik merkezi geliri x2', cost: 19_000, effect: 'producer_mult', value: 2, producerId: 'guzellik', requiresProducer: 'guzellik' },
  { id: 'spor_okulu_x2', name: 'Şampiyonluk Ligi', description: 'Spor okulu geliri x2', cost: 22_500, effect: 'producer_mult', value: 2, producerId: 'spor_okulu', requiresProducer: 'spor_okulu' },
  { id: 'akaryakit_x2', name: 'Market Zinciri', description: 'Akaryakıt istasyonu geliri x2', cost: 16_000, effect: 'producer_mult', value: 2, producerId: 'akaryakit', requiresProducer: 'akaryakit' },
  { id: 'fotograf_x2', name: 'Kurumsal Sözleşmeler', description: 'Fotoğraf stüdyosu geliri x2', cost: 17_500, effect: 'producer_mult', value: 2, producerId: 'fotograf_stud', requiresProducer: 'fotograf_stud' },
  { id: 'ic_mimar_x2', name: 'Mimari Ödüller', description: 'İç mimar ağı geliri x2', cost: 60_000, effect: 'producer_mult', value: 2, producerId: 'ic_mimar', requiresProducer: 'ic_mimar' },
  { id: 'tatil_koyu_x2', name: 'All-Inclusive Paketi', description: 'Tatil köyü geliri x2', cost: 70_000, effect: 'producer_mult', value: 2, producerId: 'tatil_koyu', requiresProducer: 'tatil_koyu' },
  { id: 'fitness_app_x2', name: 'AI Antrenör', description: 'Fitness uygulaması geliri x2', cost: 75_000, effect: 'producer_mult', value: 2, producerId: 'fitness_app', requiresProducer: 'fitness_app' },
  { id: 'fulfillment_x2', name: 'Drone Teslimat', description: 'Fulfillment merkezi geliri x2', cost: 80_000, effect: 'producer_mult', value: 2, producerId: 'fulfillment', requiresProducer: 'fulfillment' },
  { id: 'online_egitim_x2', name: 'Sertifika Programı', description: 'Online eğitim geliri x2', cost: 140_000, effect: 'producer_mult', value: 2, producerId: 'online_egitim', requiresProducer: 'online_egitim' },
  { id: 'biyoteknoloji_x2', name: 'Gen Patent', description: 'Biyoteknoloji geliri x2', cost: 200_000, effect: 'producer_mult', value: 2, producerId: 'biyoteknoloji', requiresProducer: 'biyoteknoloji' },
  { id: 'kacak_sigara_up', name: 'Özel Ağ', description: '×2 kaçakçılık geliri', cost: 60_000, effect: 'producer_mult', value: 2, producerId: 'kacak_sigara', requiresTotalEarned: 6_000 },
  { id: 'sahte_evrak_up', name: 'İleri Baskı Teknolojisi', description: '×2 evrak geliri', cost: 225_000, effect: 'producer_mult', value: 2, producerId: 'sahte_evrak', requiresTotalEarned: 38_000 },
  { id: 'gizli_kumarhane_up', name: 'VIP Salon Açılışı', description: '×2 kumarhane geliri', cost: 900_000, effect: 'producer_mult', value: 2, producerId: 'gizli_kumarhane', requiresTotalEarned: 145_000 },
  { id: 'banka_dolandirici_up', name: 'Gelişmiş Phishing Kit', description: '×2 dolandırıcılık geliri', cost: 1_100_000, effect: 'producer_mult', value: 2, producerId: 'banka_dolandirici', requiresTotalEarned: 175_000 },
  { id: 'organize_suc_up', name: 'Kıta Genişlemesi', description: '×2 sendika geliri', cost: 6_000_000, effect: 'producer_mult', value: 2, producerId: 'organize_suc', requiresTotalEarned: 850_000 },
  { id: 'paralel_banka_up', name: 'Offshore İştirak', description: '×2 gölge banka geliri', cost: 32_500_000, effect: 'producer_mult', value: 2, producerId: 'paralel_banka', requiresTotalEarned: 4_500_000 },
]

/** BitLife uyumlu ekonomi — baseIncome = günlük gelir ($), 12 sn = 1 oyun günü */
/** Tüm işletme maliyetlerine uygulanan global çarpan */
export const ECONOMY_COST_SCALE = 4.5
/** baseCost katmanı */
export const ECONOMY_BASE_COST_MULT = 2.5
export const ECONOMY_UNLOCK_SCALE = 1.0
export const ECONOMY_COST_GROWTH_BONUS = 0.028
export const ECONOMY_TIER_COST_BONUS = 0.075
/** Gelir maliyetle aynı ölçekte — ROI korunur */
export const ECONOMY_INCOME_SCALE = ECONOMY_COST_SCALE
export const ECONOMY_BASE_INCOME_MULT = ECONOMY_BASE_COST_MULT * 1.35
/** Gelir/maliyet oranı — 0.06: erken tier basan değer sorununu çözer, geri ödeme 0.13'ten hâlâ 2x uzun */
export const ECONOMY_INCOME_RATIO = 0.01
export const ECONOMY_UPGRADE_COST_SCALE = 1.45
export const EARLY_UNLOCK_COST_SCALE = 1.65

function tierEconomyBand(tier: number): number {
  if (tier >= 16) return 180
  if (tier >= 12) return 95
  if (tier >= 9) return 18
  if (tier >= 6) return 5
  return 1
}

function tierLateExponent(tier: number): number {
  if (tier <= 5) return 1
  return Math.pow(1.22, tier - 5)
}

/** Maliyet ve gelir için ortak tier / mega / kilit eğrisi */
export function producerEconomyMult(def: ProducerDef): number {
  const tierMult = 1 + Math.max(0, def.tier - 1) * ECONOMY_TIER_COST_BONUS
  const megaMult = def.tier >= 12 ? 1.35 : def.tier >= 8 ? 1.12 : 1
  const unlockSpread = def.unlockAt > 0 ? 1 + Math.log10(Math.max(10, def.unlockAt)) * 0.012 : 1
  const lateExp = tierLateExponent(def.tier)
  const band = tierEconomyBand(def.tier)
  return ECONOMY_COST_SCALE * ECONOMY_BASE_COST_MULT * tierMult * megaMult * unlockSpread * lateExp * band
}

export function scaledUnlockAt(def: ProducerDef): number {
  if (def.unlockAt <= 0) return 0
  let scale = ECONOMY_UNLOCK_SCALE
  if (def.tier >= 16) scale *= 2.8
  else if (def.tier >= 12) scale *= 1.65
  else if (def.tier >= 9) scale *= 1.35
  else if (def.tier >= 6) scale *= 1.12
  return Math.floor(def.unlockAt * scale)
}

export function scaledBaseIncome(baseIncome: number, def?: ProducerDef): number {
  const mult = def
    ? producerEconomyMult(def) * ECONOMY_INCOME_RATIO
    : ECONOMY_INCOME_SCALE * ECONOMY_BASE_INCOME_MULT * ECONOMY_INCOME_RATIO
  return Math.max(1, Math.floor(baseIncome * mult))
}

/**
 * v4: tier'a göre firma başına azami birim. Erken firmalar ilk oturumda makul sürede dolar,
 * geç firmalar çok uzun sürer. Franchise açılışı 10 birim ister (en düşük cap 24 > 10).
 * Ölçüm: tümü-satın-al oyuncu simülasyonu (60 dk, IPO yok): ilk tier'lar ~30. dakikada dolar,
 * son satın alım 60. dakikada da sürer — duvar (hiç alınacak şey kalmaması) yok.
 */
export function defaultProducerMaxUnits(tier: number): number {
  if (tier <= 1) return 50
  if (tier === 2) return 40
  if (tier === 3) return 30
  if (tier === 4) return 25
  if (tier <= 7) return 32
  return 30
}

/** Firma azami birim sayısı (ProducerDef.maxUnits öncelikli). */
export function maxUnitsFor(def: ProducerDef): number {
  return def.maxUnits ?? defaultProducerMaxUnits(def.tier)
}

/** Maksimuma ulaşan firmanın kalıcı gelir bonusu (firma başına, tüm birimlere). */
export const FIRM_MAXED_INCOME_BONUS = 0.1

/**
 * ENG3-03: nötr çarpanda (gelir çarpanı 1) geri ödeme tabanı, oyun günü. Tier arttıkça artar ve
 * azalmaz: geç tier firmaları orta tier'lardan daha hızlı geri ödemesin. Yalnız MALİYET yükseltilir
 * (gelir değişmez, mevcut oyuncunun geliri düşmez). Tier 1 (8–10 gün) etkilenmez. Taban 400 günde
 * sabitlenir (tier 11+ aynı taban; ulaşılamaz maliyet olmasın). Firma seviyesi, yükseltme ve modernizasyon
 * maliyetleri de bu çarpanı kullanır: onlar da yalnız maliyettir.
 */
export const PAYBACK_FLOOR_BASE_DAYS = 30
export const PAYBACK_FLOOR_GROWTH = 1.3
export const PAYBACK_FLOOR_CAP_DAYS = 400
export function paybackFloorDays(tier: number): number {
  if (tier < 2) return 0
  return Math.min(PAYBACK_FLOOR_CAP_DAYS, PAYBACK_FLOOR_BASE_DAYS * Math.pow(PAYBACK_FLOOR_GROWTH, tier - 1))
}

export function producerCostExtraMult(def: ProducerDef): number {
  let extra = 1
  if (def.tier >= 18) extra = 5
  else if (def.tier >= 16) extra = 3
  else if (def.tier >= 14) extra = 2
  const floor = paybackFloorDays(def.tier)
  if (floor > 0) {
    // nötr geri ödeme (gün) = 100 × baseCost × extra / baseIncome  (maliyet ve gelir aynı ekonomi çarpanını taşır)
    const needed = (floor * def.baseIncome) / (100 * def.baseCost)
    if (needed > extra) extra = needed
  }
  return extra
}

export function producerCost(def: ProducerDef, owned: number, count = 1): number {
  const growth = def.costMultiplier + ECONOMY_COST_GROWTH_BONUS
  let total = 0
  for (let i = 0; i < count; i++) {
    total += Math.floor(def.baseCost * Math.pow(growth, owned + i))
  }
  return Math.ceil(total * producerEconomyMult(def) * producerCostExtraMult(def))
}

export function maxAffordable(def: ProducerDef, owned: number, money: number, costMultiplier = 1): number {
  let count = 0
  let spent = 0
  while (count < 1000) {
    const next = Math.floor(producerCost(def, owned + count, 1) * costMultiplier)
    if (spent + next > money) break
    spent += next
    count++
  }
  return count
}

export function isProducerUnlocked(
  def: ProducerDef,
  totalEarned: number,
  forcedUnlocks?: ReadonlySet<string>,
  ipoCount?: number,
): boolean {
  // IPO2: halka arz turu şartı; eski kayıtta o şarta zaten sahip olanlar `ipo:<id>` işaretiyle muaf (GameState.migrateIpo2).
  if ((def.ipoRequirement ?? 0) > (ipoCount ?? 0) && forcedUnlocks?.has('ipo:' + def.id) !== true) return false
  return totalEarned >= scaledUnlockAt(def) || forcedUnlocks?.has(def.id) === true
}

export function earlyUnlockCost(def: ProducerDef): number {
  const unlock = scaledUnlockAt(def)
  const firstUnit = producerCost(def, 0, 1)
  const raw = Math.max(firstUnit * 0.35, Math.floor(unlock * 0.2), def.baseCost * 8)
  return Math.ceil(raw * EARLY_UNLOCK_COST_SCALE * 0.85)
}

export function producerIconPath(id: string): string {
  const base = import.meta.env.BASE_URL
  return `${base}icons/businesses/${id}.svg`
}

export function producerCategory(def: ProducerDef): 'legal' | 'illegal' | ProducerCategory {
  if (def.category) return def.category
  if (def.illegal) return 'illegal'
  return 'legal'
}

export function producersByCategory(category: 'legal' | 'illegal' | ProducerCategory | 'all'): ProducerDef[] {
  if (category === 'all') return PRODUCERS
  return PRODUCERS.filter((p) => producerCategory(p) === category)
}

export function formatMoney(value: number): string {
  const v = Math.max(0, value)
  if (v < 1000) {
    if (v < 10) return v.toFixed(1)
    return Math.floor(v).toLocaleString('tr-TR')
  }
  if (v < 1_000_000) return `${(v / 1000).toFixed(v < 10_000 ? 1 : 0)}K`
  if (v < 1_000_000_000) return `${(v / 1_000_000).toFixed(v < 10_000_000 ? 1 : 0)}M`
  if (v < 1_000_000_000_000) return `${(v / 1_000_000_000).toFixed(1)}B`
  return `${(v / 1_000_000_000_000).toFixed(1)}T`
}

/** HUD ana para — büyük, kısa format */
export function formatMoneyHero(value: number): string {
  const v = Math.max(0, value)
  if (v < 10_000) return `${Math.floor(v).toLocaleString('tr-TR')}₺`
  if (v < 1_000_000) return `${(v / 1000).toFixed(2)}K₺`
  if (v < 1_000_000_000) return `${(v / 1_000_000).toFixed(2)}M₺`
  return `${(v / 1_000_000_000).toFixed(2)}B₺`
}

export function moneyHeroTier(value: number): 'green' | 'gold' | 'platinum' {
  if (value >= 100_000_000) return 'platinum'
  if (value >= 1_000_000) return 'gold'
  return 'green'
}

/** Pasif gelir hızı — oyun günü bazlı (12 gerçek sn = 1 gün) */
export function formatIncomeRate(value: number): string {
  const v = Math.max(0, value)
  if (v <= 0) return '0/gün'
  return `${formatMoney(v)}/gün`
}

/** Açıklamalı gelir satırı (finans paneli) */
export function formatIncomeRateHint(value: number): string {
  if (value <= 0) return 'Pasif gelir yok'
  return `${formatIncomeRate(value)} pasif · 12 sn = 1 oyun günü`
}

/**
 * Kaldırılan tıklama yükseltmeleri (v4). Bu kimlikler artık satılmaz; daha önce satın alınmışsa
 * GameState.load sırasında ödenen tutar iade edilir (assetPaid yoksa bu tablodaki taban fiyat).
 */
export const REMOVED_CLICK_UPGRADE_REFUNDS: Readonly<Record<string, number>> = {
  click_x2: 900,
  click_x5: 11_000,
  click_x3: 11_000,
  click_x10: 175_000,
  click_ultimate: 42_500_000,
}

export function producerName(p: ProducerDef): string {
  return tRaw('biz_' + p.id) ?? p.name
}

export function producerDesc(p: ProducerDef): string {
  const loc = tRaw('biz_' + p.id + '_desc')
  if (loc) return loc
  // Çeviri anahtarı yoksa: Türkçe dilinde tanım metni; diğer dillerde İngilizce yedek (Türkçe metin hiçbir yabancı dilde görünmez).
  return i18n.getLang() === 'tr' ? p.description : (PRODUCER_DESC_EN[p.id] ?? '')
}

/**
 * Tüm geliri çarpan paketleri: etkileri (global_mult) HER gelire uygulanır; adları bir kategori ima etmesin diye
 * `bal_upg_*` anahtarları kullanılır (eski `upg_*` adları "Spor Holding", "Yasal Portföy" gibi kategori çağrıştırıyordu).
 */
const ALL_INCOME_BUNDLE_IDS: ReadonlySet<string> = new Set(['legal_bundle', 'luxury_bundle', 'sport_bundle', 'politics_bundle', 'siyaset_x2'])

export function upgradeName(u: UpgradeDef): string {
  return (ALL_INCOME_BUNDLE_IDS.has(u.id) ? tRaw('bal_upg_' + u.id) : undefined) ?? tRaw('upg_' + u.id) ?? u.name
}

export function upgradeDesc(u: UpgradeDef): string {
  return tRaw('upg_' + u.id + '_desc') ?? u.description
}
