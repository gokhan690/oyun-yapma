export interface PrestigeShopItem {
  id: string
  name: string
  description: string
  emoji: string
  cost: number  // in prestige points
  repeatable?: boolean
}

/**
 * Canlı oyunda hiçbir etkisi olmayan prestij kalemleri. v4 sonrası boş: dokunma geliri kaldırıldı, tıklama
 * kalemleri pasif gelir bonusuna çevrildi, etkisiz 'stock_free' ağaçtan kaldırıldı (bkz. PRESTIGE_REMOVED_IDS).
 */
export const PRESTIGE_INERT_IDS: readonly string[] = []

/**
 * v4'te kaldırılan prestij kimlikleri → yerine geçen kimlik (varsa) ve kayıt geri ödemesi.
 * GameState.load bunu kullanarak eski kayıtları taşır (aynı kimlik → yeni kimlik; yoksa prestij puanı iadesi).
 */
/**
 * ENG3-02: passive_bonus_15 (kimlik kayıtlarda korunur) çarpanı. v4 tıklama→pasif dönüşümünde ×1.15'ti;
 * dönüşüm kazancı en çok ~%5 olacak biçimde küçültüldü (zengin/erken/karar kayıtları için toplam).
 */
export const PASSIVE_BONUS_SHOP_MULT = 1.01

export const PRESTIGE_REMOVED_IDS: Readonly<Record<string, { replacedBy?: string; refundPoints?: number }>> = {
  click_bonus_50: { replacedBy: 'passive_bonus_15' },
  click_10: { replacedBy: 'passive_10' },
  stock_free: { refundPoints: 3 },
}

export const PRESTIGE_SHOP_ITEMS: PrestigeShopItem[] = [
  { id: 'start_stajyer_10', name: '10 Tezgah Başlangıcı', description: 'Her IPO başında 10 adet Limonata Tezgahı otomatik açılır.', emoji: '🍋', cost: 5 },
  { id: 'passive_bonus_15', name: 'Kalıcı Pasif Gelir', description: 'Pasif gelir kalıcı olarak +%1 artar.', emoji: '📈', cost: 8 },
  { id: 'start_cash_2x', name: 'Miras Serveti', description: 'IPO başlangıç parası her seferinde ×2 olur.', emoji: '💰', cost: 6 },
  { id: 'auto_tier4', name: 'Hızlı Başlangıç', description: 'Her koşuda ilk tier 4 işletme otomatik açık gelir.', emoji: '🚀', cost: 12 },
  { id: 'manager_discount', name: 'İnsan Kaynakları', description: 'Tüm yönetici ücretleri daima -%15 indirimli.', emoji: '🤝', cost: 10 },
  { id: 'dynasty_income_boost', name: 'Hanedan Güçlendirme', description: 'Hanedan pasif geliri %50 daha fazla birikir (%1 yerine %1.5).', emoji: '👑', cost: 15, repeatable: false },
]
