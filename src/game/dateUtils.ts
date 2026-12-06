/**
 * Cihaz saati koruması (ENG-04): görülen en büyük duvar saati. Saat geri alınırsa tarih
 * anahtarları geriye gitmez (günlük ödül/görev/sezon/hafta anahtarları aynı kalır), böylece
 * tarih oynayarak aynı günü tekrar tekrar talep etmek mümkün olmaz. İleri sarma bir sunucu
 * saati olmadan tespit edilemez; offline gelir ayrıca `offlineRewardCountsAsEarned` ile sınırlıdır.
 */
let clockFloor = 0
export function setClockFloor(ms: number): void {
  if (Number.isFinite(ms) && ms > clockFloor) clockFloor = ms
}
export function getClockFloor(): number {
  return clockFloor
}
/** Güvenilir "şimdi": cihaz saati, ama görülen en büyük değerin gerisine inmez. */
export function trustedNow(): Date {
  // Okuma anında yüksek-su işaretini de ilerlet: oturum içinde ileri sarılan saat hemen hatırlanır.
  clockFloor = Math.max(clockFloor, Date.now())
  return new Date(clockFloor)
}

/** Pazartesi başlangıçlı takvim haftası (yyyy-mm-dd) */
export function calendarWeekKey(): string {
  const d = trustedNow()
  const day = d.getDay()
  const diff = day === 0 ? 6 : day - 1
  d.setDate(d.getDate() - diff)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${dd}`
}

/** Takvim ayı (yyyy-mm) — sezon geçişi */
export function calendarMonthKey(): string {
  const d = trustedNow()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** Bir sonraki Pazartesi'ye kalan gün (bugün dahil değil) */
export function daysUntilWeekReset(): number {
  const dow = trustedNow().getDay()
  if (dow === 0) return 1
  return 8 - dow
}

/** Yerel tarih anahtarı (UTC yerine) */
export function localDayKey(): string {
  const d = trustedNow()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function yesterdayLocalKey(): string {
  const d = trustedNow()
  d.setDate(d.getDate() - 1)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function isNightHour(hour: number): boolean {
  return hour >= 20 || hour < 6
}
