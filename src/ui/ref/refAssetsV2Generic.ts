// Premium Asset Pack v2 Generic Full
// Rule: assets are generic/category-based. Firm names must be rendered dynamically from GameState.

export const REF_ASSETS_V2_GENERIC = {

  businessIcons: {
    barber: '/assets/ref-v2/fallback-svg/business/retail_icon.svg',
    bakery: '/assets/ref-v2/fallback-svg/business/restaurant_icon.svg',
    coffee: '/assets/ref-v2/fallback-svg/business/restaurant_icon.svg',
    ecommerce: '/assets/ref-v2/fallback-svg/business/retail_icon.svg',
    software: '/assets/ref-v2/fallback-svg/business/media_icon.svg',
    logistics: '/assets/ref-v2/fallback-svg/business/factory_icon.svg',
    hotel: '/assets/ref-v2/fallback-svg/business/hotel_icon.svg',
    media: '/assets/ref-v2/fallback-svg/business/media_icon.svg',
    finance: '/assets/ref-v2/fallback-svg/business/finance_icon.svg',
    illegal: '/assets/ref-v2/fallback-svg/business/illegal_icon.svg',
    restaurant: '/assets/ref-v2/fallback-svg/business/restaurant_icon.svg',
    retail: '/assets/ref-v2/fallback-svg/business/retail_icon.svg',
    realEstate: '/assets/ref-v2/fallback-svg/business/real_estate_icon.svg',
    factory: '/assets/ref-v2/fallback-svg/business/factory_icon.svg',
    energy: '/assets/ref-v2/fallback-svg/business/energy_icon.svg',
    health: '/assets/ref-v2/fallback-svg/business/health_icon.svg',
  },

  businessHeroes: {
    bakery: '/assets/ref-v2/business/heroes/coffee_hero.svg',
    barber: '/assets/ref-v2/business/heroes/barber_hero.svg',
    coffee: '/assets/ref-v2/business/heroes/coffee_hero.svg',
    ecommerce: '/assets/ref-v2/business/heroes/ecommerce_hero.svg',
    software: '/assets/ref-v2/business/heroes/software_hero.svg',
    logistics: '/assets/ref-v2/business/heroes/logistics_hero.svg',
    hotel: '/assets/ref-v2/business/heroes/hotel_hero.svg',
    media: '/assets/ref-v2/business/heroes/media_hero.svg',
    finance: '/assets/ref-v2/business/heroes/finance_hero.svg',
    illegal: '/assets/ref-v2/business/heroes/illegal_hero.svg',
  },

  family: {
    crest: '/assets/ref-v2/family/crest.svg',
  },

  achievements: {
    cupBronze: '/assets/ref-v2/achievements/cup_bronze.svg',
    cupSilver: '/assets/ref-v2/achievements/cup_silver.svg',
    cupGold: '/assets/ref-v2/achievements/cup_gold.svg',
    cupBlue: '/assets/ref-v2/achievements/cup_blue.svg',
    cupLocked: '/assets/ref-v2/achievements/cup_locked.svg',
    badgeCompleted: '/assets/ref-v2/achievements/badge_completed.svg',
    badgeLocked: '/assets/ref-v2/achievements/badge_locked.svg',
  },

} as const;

export type RefBusinessCategory =
  | 'barber'
  | 'bakery'
  | 'coffee'
  | 'ecommerce'
  | 'software'
  | 'logistics'
  | 'hotel'
  | 'media'
  | 'finance'
  | 'illegal'
  | 'restaurant'
  | 'retail'
  | 'realEstate'
  | 'factory'
  | 'energy'
  | 'health';

export function getBusinessIcon(category: string): string {
  const normalized = category
    .toLowerCase()
    .replace('ı', 'i')
    .replace('ğ', 'g')
    .replace('ü', 'u')
    .replace('ş', 's')
    .replace('ö', 'o')
    .replace('ç', 'c')
    .replace(/[-\s]+/g, '_');

  const map: Record<string, string> = {
    berber: REF_ASSETS_V2_GENERIC.businessIcons.barber,
    barber: REF_ASSETS_V2_GENERIC.businessIcons.barber,
    firin: REF_ASSETS_V2_GENERIC.businessIcons.bakery,
    bakery: REF_ASSETS_V2_GENERIC.businessIcons.bakery,
    kahve: REF_ASSETS_V2_GENERIC.businessIcons.coffee,
    coffee: REF_ASSETS_V2_GENERIC.businessIcons.coffee,
    cafe: REF_ASSETS_V2_GENERIC.businessIcons.coffee,
    e_ticaret: REF_ASSETS_V2_GENERIC.businessIcons.ecommerce,
    ecommerce: REF_ASSETS_V2_GENERIC.businessIcons.ecommerce,
    eticaret: REF_ASSETS_V2_GENERIC.businessIcons.ecommerce,
    yazilim: REF_ASSETS_V2_GENERIC.businessIcons.software,
    software: REF_ASSETS_V2_GENERIC.businessIcons.software,
    teknoloji: REF_ASSETS_V2_GENERIC.businessIcons.software,
    lojistik: REF_ASSETS_V2_GENERIC.businessIcons.logistics,
    logistics: REF_ASSETS_V2_GENERIC.businessIcons.logistics,
    hotel: REF_ASSETS_V2_GENERIC.businessIcons.hotel,
    otel: REF_ASSETS_V2_GENERIC.businessIcons.hotel,
    media: REF_ASSETS_V2_GENERIC.businessIcons.media,
    medya: REF_ASSETS_V2_GENERIC.businessIcons.media,
    finance: REF_ASSETS_V2_GENERIC.businessIcons.finance,
    finans: REF_ASSETS_V2_GENERIC.businessIcons.finance,
    illegal: REF_ASSETS_V2_GENERIC.businessIcons.illegal,
    restaurant: REF_ASSETS_V2_GENERIC.businessIcons.restaurant,
    restoran: REF_ASSETS_V2_GENERIC.businessIcons.restaurant,
    retail: REF_ASSETS_V2_GENERIC.businessIcons.retail,
    gayrimenkul: REF_ASSETS_V2_GENERIC.businessIcons.realEstate,
    real_estate: REF_ASSETS_V2_GENERIC.businessIcons.realEstate,
    factory: REF_ASSETS_V2_GENERIC.businessIcons.factory,
    fabrika: REF_ASSETS_V2_GENERIC.businessIcons.factory,
    energy: REF_ASSETS_V2_GENERIC.businessIcons.energy,
    enerji: REF_ASSETS_V2_GENERIC.businessIcons.energy,
    health: REF_ASSETS_V2_GENERIC.businessIcons.health,
    saglik: REF_ASSETS_V2_GENERIC.businessIcons.health,
  };

  return map[normalized] ?? REF_ASSETS_V2_GENERIC.businessIcons.retail;
}

export function getBusinessHero(category: string): string {
  const normalized = category
    .toLowerCase()
    .replace('ı', 'i')
    .replace('ğ', 'g')
    .replace('ü', 'u')
    .replace('ş', 's')
    .replace('ö', 'o')
    .replace('ç', 'c')
    .replace(/[-\s]+/g, '_');

  const H = REF_ASSETS_V2_GENERIC.businessHeroes;
  // Her kategori tematik bir hero alır; dedike hero olmayanlar yakın temaya
  // eşlenir (asla yanlış bakery fallback'i değil).
  const map: Record<string, string> = {
    barber: H.barber, berber: H.barber,
    bakery: H.bakery, firin: H.bakery,
    coffee: H.coffee, kahve: H.coffee, cafe: H.coffee,
    restaurant: H.coffee, restoran: H.coffee,
    ecommerce: H.ecommerce, eticaret: H.ecommerce, e_ticaret: H.ecommerce,
    retail: H.ecommerce, perakende: H.ecommerce,
    software: H.software, yazilim: H.software, teknoloji: H.software,
    energy: H.software, enerji: H.software, health: H.software, saglik: H.software,
    science: H.software,
    logistics: H.logistics, lojistik: H.logistics, factory: H.logistics, fabrika: H.logistics,
    hotel: H.hotel, otel: H.hotel, real_estate: H.hotel, gayrimenkul: H.hotel, luxury: H.hotel,
    media: H.media, medya: H.media, sport: H.media, politics: H.media,
    finance: H.finance, finans: H.finance,
    illegal: H.illegal, dark: H.illegal,
  };

  return map[normalized] ?? H.ecommerce;
}
