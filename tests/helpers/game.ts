/**
 * Motor test koşum yardımcıları: taze GameState + sahte saat + tohumlu RNG + hızlı ileri sarma.
 * Motoru GERÇEK tick döngüsüyle sürer (rAF geri çağrısı elle çağrılır) — taklit yok.
 */
import { GameState } from '../../src/game/GameState'
import { PRODUCERS } from '../../src/game/Economy'
import type { ProducerDef } from '../../src/game/Economy'
import { getClockFloor } from '../../src/game/dateUtils'
import { SaveManager } from '../../src/security/SaveManager'
import type { MemoryStorage } from './env'

export const PRODUCER_BY_ID: ReadonlyMap<string, ProducerDef> = new Map(PRODUCERS.map((p) => [p.id, p]))
export { GameState, PRODUCERS }
export type { ProducerDef }

/** mulberry32 — tohumlu, belirlenimli. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6D2B79F5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Sabit başlangıç anı: 2026-10-14 (Çarşamba) 12:00 UTC — takvim olayı yok (Pazartesi indirimi, bayram, yaz/kış vb. kapalı). */
export const T0 = Date.UTC(2026, 9, 14, 12, 0, 0)
export const MS_DAY = 12_000
export const HOUR = 3_600_000

interface Clock { wall: number; perf: number }
const clock: Clock = { wall: T0, perf: 0 }
const realNow = Date.now.bind(Date)
void realNow
Date.now = () => clock.wall

export function wallNow(): number { return clock.wall }
export function setWall(ms: number): void { clock.wall = ms }
export function advanceWall(ms: number): void { clock.wall += ms }

export const storage = (): MemoryStorage => globalThis.localStorage as unknown as MemoryStorage

export interface Game {
  g: GameState
  /** Oyun gününü (12 sn) `days` kez, 1 sn adımlarla gerçek tick döngüsüyle ilerlet. */
  days(n: number): void
  /** Gerçek saniye ilerlet (tick döngüsüyle). */
  seconds(n: number): void
}

export interface MakeOpts {
  seed?: number
  money?: number
  /** totalEarned: tüm firmaların kilidini açacak kadar büyük varsayılan. */
  totalEarned?: number
  /** Girişimci: firma satın alma kilidini atlar. */
  entrepreneur?: boolean
}

/**
 * Taze oyun. Sahte saat T0'a, RNG tohuma, localStorage boşa sıfırlanır.
 * Tick döngüsü açık (startTick) ama zamanlayıcılar (rastgele olaylar) kapalı.
 */
export function makeGame(opts: MakeOpts = {}): Game {
  const seed = opts.seed ?? 1
  Math.random = seeded(seed * 7919 + 13)
  // Motorun "görülen en büyük duvar saati" işareti (dateUtils.clockFloor) geri alınamaz; bu yüzden her taze oyun
  // bir öncekinden SONRAKİ ilk "T0 ile aynı hafta günü" noktasında başlar (7 günün katı) → deterministik, hep Çarşamba 12:00.
  const WEEK = 7 * 86_400_000
  const seen = Math.max(clock.wall, getClockFloor(), T0 - 1)
  clock.wall = T0 + WEEK * Math.ceil((seen - T0 + 1) / WEEK)
  clock.perf = 0
  storage().clear()
  const g = new GameState()
  g.onboardingComplete = true
  g.money = opts.money ?? 1_000
  g.totalEarned = opts.totalEarned ?? 1e15
  if (opts.entrepreneur !== false) g.career.isEntrepreneur = true
  g.lastSaveTime = clock.wall

  let cb: ((now: number) => void) | null = null
  const rafPrev = globalThis.requestAnimationFrame
  const perfNow = performance.now.bind(performance)
  globalThis.requestAnimationFrame = ((f: (now: number) => void) => { cb = f; return 1 }) as typeof requestAnimationFrame
  performance.now = () => clock.perf
  try { g.startTick() } finally {
    performance.now = perfNow
    globalThis.requestAnimationFrame = rafPrev
  }
  const seconds = (n: number): void => {
    for (let i = 0; i < n; i++) {
      clock.perf += 1000
      clock.wall += 1000
      const f = cb
      cb = null
      // rAF her çağrıda kendini yeniden kaydeder; yakalamak için geçici rAF
      const prev = globalThis.requestAnimationFrame
      globalThis.requestAnimationFrame = ((nf: (now: number) => void) => { cb = nf; return 1 }) as typeof requestAnimationFrame
      try { f?.(clock.perf) } finally { globalThis.requestAnimationFrame = prev }
    }
  }
  return { g, seconds, days: (n) => seconds(Math.round(n * 12)) }
}

/** Ucuz → pahalı sırayla kilitsiz firma kimlikleri (yasal olanlar). */
export function cheapFirms(n = 5): ProducerDef[] {
  return [...PRODUCERS].filter((p) => !p.illegal).sort((a, b) => a.baseCost - b.baseCost).slice(0, n)
}

/** Birden çok firma sahibi sağlam bir orta oyun durumu kur (gerçek satın alma yoluyla). */
export function giveFirms(g: GameState, plan: Record<string, number>): void {
  const before = g.money
  g.money = 1e13
  for (const [id, n] of Object.entries(plan)) {
    if (!g.buyProducer(id, n)) throw new Error(`giveFirms: ${id}×${n} alınamadı`)
  }
  g.money = before
}

/** Kaydet → yeni oyuna yükle (gerçek SaveManager). Dönüş: yeni GameState. */
export function saveAndReload(g: GameState): GameState {
  const sm = new SaveManager()
  sm.save(g)
  const g2 = new GameState()
  const r = sm.load(g2)
  if (!r.ok) throw new Error('reload failed: ' + (r.reason ?? ''))
  return g2
}

/**
 * Bir eylemin GERÇEK net harcamasını ölçer: kasa farkı + eylemin tetiklediği başarı ödemeleri
 * (başarı nakdi talep içinde kredilenir; arayüz de bunu `measureClaim` ile ayırır).
 */
export function measure<T>(g: GameState, fn: () => T): { result: T; spent: number; credited: number; incomeDelta: number; incomeBefore: number; incomeAfter: number } {
  const m0 = g.money
  const a0 = g.achievementPaidTotal
  const i0 = g.baselineIncomePerDay()
  const result = fn()
  const ach = g.achievementPaidTotal - a0
  const i1 = g.baselineIncomePerDay()
  return { result, spent: m0 - g.money + ach, credited: g.money - m0 - ach, incomeDelta: i1 - i0, incomeBefore: i0, incomeAfter: i1 }
}

/**
 * Şehirleri açar: gerçek motor yolu (şube aç/yükselt → pay kapısı → şehir kilidi). `n` şehir açılana kadar
 * (ya da ilerlenemeyene kadar) sürer. Arayüzdeki "sıradaki adım" ile aynı çağrılar.
 */
export function expandCities(g: GameState, n: number): void {
  for (let guard = 0; guard < 400 && g.cities.unlocked.length < n; guard++) {
    const next = g.nextCityToUnlock()
    if (!next) return
    const st = g.cityUnlockStatus(next.id)
    if (st.ok) { if (!g.unlockCity(next.id, st.cost)) return; continue }
    const share = st.reqs.find((r) => r.kind === 'share' && !r.ok)
    const prevId = share?.cityId
    if (!prevId) return
    let moved = false
    for (const pid of Object.keys(g.producers)) {
      const pv = g.branchPreview(pid, prevId)
      if ((pv.status === 'open' || pv.status === 'upgrade') && pv.afford) {
        moved = pv.status === 'open' ? g.openBranch(pid, prevId, pv.cost) : g.upgradeBranch(pid, prevId, pv.cost)
        if (moved) break
      }
    }
    if (!moved) return
  }
}

/** Yuvarlama toleranslı eşitlik (float birikimi için). */
export function near(a: number, b: number, rel = 1e-9, abs = 1e-6): boolean {
  return Math.abs(a - b) <= Math.max(abs, rel * Math.max(Math.abs(a), Math.abs(b)))
}
