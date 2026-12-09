// Simulation harness: loads the REAL engine (src/game/**) through Vite SSR in plain node (no browser) and gives it
//   - a fake clock: performance.now(), Date.now() and `new Date()` all follow `clock.vt` (virtual ms since start)
//   - seeded randomness: Math.random is a seeded PRNG (the game's), `rng` is a second independent PRNG (the player's)
//   - a manual animation-frame loop: the engine's own `startTick()` loop is driven with `frame()`
//   - stubs for window / document / localStorage / navigator
// No vite.config.ts is read (configFile:false), so the harness does not depend on build settings.
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const repoRoot = path.resolve(here, '..', '..')

/** mulberry32: small, fast, deterministic. */
export function mulberry(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6D2B79F5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Fixed wall-clock origin: Monday 2026-03-02 09:00 UTC (TZ is forced to UTC so local-day logic is reproducible). */
export const START_WALL_MS = Date.UTC(2026, 2, 2, 9, 0, 0)

const RealDate = Date

export async function createHarness({ seed = 1, modules = [] } = {}) {
  process.env.TZ = 'UTC'
  const clock = { vt: 0, wall0: START_WALL_MS, now: () => clock.wall0 + clock.vt }

  // ---- seeded randomness (game) + independent player rng ----
  Math.random = mulberry(seed * 7919 + 13)
  const rng = mulberry(seed * 104729 + 7)

  // ---- fake Date ----
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(clock.now()); else super(...a) }
    static now() { return clock.now() }
  }
  globalThis.Date = FakeDate

  // ---- fake performance / rAF / window / document / localStorage ----
  Object.defineProperty(globalThis, 'performance', { value: { now: () => clock.vt }, configurable: true, writable: true })
  let pending = null
  globalThis.requestAnimationFrame = (cb) => { pending = cb; return 1 }
  globalThis.cancelAnimationFrame = () => { pending = null }
  globalThis.window = globalThis
  const store = new Map()
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)) },
    removeItem: (k) => { store.delete(k) }, key: (i) => [...store.keys()][i] ?? null, get length() { return store.size },
  }
  globalThis.sessionStorage = globalThis.localStorage
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'tr-TR', userAgent: 'sim' }, configurable: true, writable: true })
  const noop = () => {}
  globalThis.document = {
    documentElement: { setAttribute: noop, lang: 'tr', style: {}, classList: { add: noop, remove: noop } },
    addEventListener: noop, removeEventListener: noop, visibilityState: 'visible', hidden: false,
    querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, body: { classList: { add: noop, remove: noop } },
  }
  globalThis.matchMedia = () => ({ matches: false, addEventListener: noop, removeEventListener: noop })
  globalThis.addEventListener = noop
  globalThis.removeEventListener = noop

  // ---- real engine via Vite SSR ----
  const { createServer } = await import('vite')
  const vite = await createServer({
    root: repoRoot, configFile: false, logLevel: 'silent', appType: 'custom',
    define: { __APP_VERSION__: JSON.stringify('sim') },
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  const load = (p) => vite.ssrLoadModule(p)
  const GS = await load('/src/game/GameState.ts')
  const Econ = await load('/src/game/Economy.ts')
  const NBA = await load('/src/game/NextBestAction.ts')
  const mods = {}
  for (const m of modules) mods[m] = await load(`/src/game/${m}.ts`)

  // ---- virtual timers (the engine's golden-event scheduling uses window.setTimeout); installed AFTER loading so
  //      Vite's own timers stay real ----
  const realTimers = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout }
  let timerId = 1
  const timers = new Map()   // id -> { due, fn }
  globalThis.setTimeout = (fn, ms = 0) => { const id = timerId++; timers.set(id, { due: clock.vt + Math.max(0, Number(ms) || 0), fn }); return id }
  globalThis.clearTimeout = (id) => { timers.delete(id) }
  const runDueTimers = () => {
    for (let guard = 0; guard < 1000; guard++) {
      let nextId = null, nextDue = Infinity
      for (const [id, t] of timers) if (t.due <= clock.vt && t.due < nextDue) { nextId = id; nextDue = t.due }
      if (nextId === null) return
      const t = timers.get(nextId); timers.delete(nextId)
      t.fn()
    }
  }

  return {
    vite, GS, Econ, NBA, mods, load, clock, rng, seed, store,
    /** Run one animation frame at the current virtual time: fire due timers, then the engine's tick loop. */
    frame() { runDueTimers(); const cb = pending; pending = null; if (cb) cb(clock.vt) },
    hasPendingFrame: () => pending !== null,
    dropFrame() { pending = null },
    /** Forget every pending timer/frame (a closed app: the old GameState must not fire anything any more). */
    dropAll() { pending = null; timers.clear() },
    async close() { globalThis.setTimeout = realTimers.setTimeout; globalThis.clearTimeout = realTimers.clearTimeout; await vite.close() },
  }
}
