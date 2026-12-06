export type ThemeId = 'default' | 'light' | 'dark' | 'gold' | 'neon' | 'galactic' | 'night' | 'beach' | 'red'

export interface ThemeDef {
  id: ThemeId
  name: string
  unlockTier: number
  ipoRequired?: number
  cssClass: string
  emoji: string
  hint: string
  colors?: [string, string, string]
}

/** Seçicide listelenen temalar. 'default' kimliği eski kayıtlar için ThemeId'de durur ama 'light' ile aynı
 *  görünümdür; ayrı bir düğme olarak listelenmez (themeDef('default') → ilk girdi = light). */
export const THEMES: ThemeDef[] = [
  { id: 'light', name: 'Açık Beyaz', unlockTier: 0, cssClass: 'theme-light', emoji: '☀️', hint: 'Açık tema', colors: ['#f0f4f8', '#ffffff', '#d08800'] },
  { id: 'dark', name: 'Koyu Klasik', unlockTier: 0, cssClass: 'theme-dark', emoji: '🌑', hint: 'Koyu tema', colors: ['#121417', '#1b2227', '#f8b84e'] },
  { id: 'gold', name: 'Altın Çağ', unlockTier: 10, cssClass: 'theme-gold', emoji: '✨', hint: 'Sezon 10\'da açılır', colors: ['#1a1400', '#2a2000', '#f8b84e'] },
  { id: 'night', name: 'Gece Efendisi', unlockTier: 15, cssClass: 'theme-night', emoji: '🌙', hint: 'Sezon 15\'de açılır', colors: ['#0a0a1a', '#12122a', '#a78bfa'] },
  { id: 'neon', name: 'Neon Kent', unlockTier: 20, cssClass: 'theme-neon', emoji: '💜', hint: 'Sezon 20\'de açılır', colors: ['#07001a', '#0e0026', '#e879f9'] },
  { id: 'beach', name: 'Tatil Cenneti', unlockTier: 0, ipoRequired: 3, cssClass: 'theme-beach', emoji: '🏖️', hint: '3 IPO yapınca açılır', colors: ['#fff8e8', '#fffdf6', '#f59e0b'] },
  { id: 'red', name: 'Kırmızı Baron', unlockTier: 0, ipoRequired: 5, cssClass: 'theme-red', emoji: '🔴', hint: '5 IPO yapınca açılır', colors: ['#1a0000', '#2a0505', '#ef4444'] },
  { id: 'galactic', name: 'Galaktik', unlockTier: 30, cssClass: 'theme-galactic', emoji: '🌌', hint: 'Sezon 30\'da açılır', colors: ['#000310', '#060020', '#67e8f9'] },
]

export function themeForTier(tier: number): ThemeId | null {
  if (tier === 30) return 'galactic'
  if (tier === 20) return 'neon'
  if (tier === 15) return 'night'
  if (tier === 10) return 'gold'
  return null
}

export function themeForIpoCount(ipoCount: number): ThemeId | null {
  if (ipoCount >= 5) return 'red'
  if (ipoCount >= 3) return 'beach'
  return null
}

export function themeDef(id: ThemeId): ThemeDef {
  return THEMES.find((t) => t.id === id) ?? THEMES[0]!
}
