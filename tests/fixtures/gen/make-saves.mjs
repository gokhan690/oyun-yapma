// Eski canlı yapılardan GERÇEK kayıt üretir (tests/fixtures/saves/*.json için).
//
//   ROOT=<eski yapının git worktree'si> OUT=tests/fixtures/saves node tests/fixtures/gen/make-saves.mjs <02147e6|dbf5ecf>
//
// Yöntem: eski yapının KENDİ motoru (src/game/**) ve KENDİ SaveManager'ı Vite SSR ile Node'da yüklenir; senaryo
// gerçek motor çağrılarıyla (satın alma, menajer, şube, IPO, kredi, gün ilerletme) kurulur; ardından o yapının
// SaveManager.save() çıktısı (ham localStorage dizesi) dosyaya yazılır. Tarayıcı yoktur (başsız); kayıt biçimi ve
// göç davranışı tarayıcıdakiyle aynı koddan çıkar. Yanına, KAYIT ANINDAKİ beklenen gerçekler (para, gelir/gün, adetler,
// menajerler, turlar...) eski motorun kendi hesabıyla yazılır.
import { createServer } from 'vite'
import fs from 'node:fs'
import path from 'node:path'

const root = process.env.ROOT
const out = process.env.OUT ?? 'tests/fixtures/saves'
const label = process.argv[2]
if (!root || !label) throw new Error('ROOT ve etiket (02147e6|dbf5ecf) gerekli')

// ── sahte tarayıcı ortamı ───────────────────────────────────────────────────
const store = new Map()
const ls = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => void store.set(k, String(v)), removeItem: (k) => void store.delete(k), key: (i) => [...store.keys()][i] ?? null, get length() { return store.size }, clear: () => store.clear() }
let vt = 0
const T0 = Date.UTC(2026, 9, 14, 12, 0, 0)
let wall = T0
Date.now = () => wall
Object.defineProperty(globalThis, 'performance', { value: { now: () => vt }, configurable: true, writable: true })
let rafCb = null
globalThis.requestAnimationFrame = (cb) => { rafCb = cb; return 1 }
globalThis.cancelAnimationFrame = () => {}
const noop = () => {}
globalThis.window = { localStorage: ls, setTimeout: () => 1, clearTimeout: noop, setInterval: () => 1, clearInterval: noop, addEventListener: noop, removeEventListener: noop, matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }), location: { search: '', hash: '' } }
globalThis.localStorage = ls
globalThis.document = { documentElement: { setAttribute: noop, lang: 'tr', style: { setProperty: noop } }, addEventListener: noop, removeEventListener: noop, querySelector: () => null, visibilityState: 'visible' }
Object.defineProperty(globalThis, 'navigator', { value: { language: 'tr-TR' }, configurable: true, writable: true })

function seeded(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

const vite = await createServer({ root, configFile: path.join(root, 'vite.config.ts'), server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' })
const GS = await vite.ssrLoadModule('/src/game/GameState.ts')
const Econ = await vite.ssrLoadModule('/src/game/Economy.ts')
const NM = await vite.ssrLoadModule('/src/game/NamedManagers.ts')
const Prestige = await vite.ssrLoadModule('/src/game/Prestige.ts')
const SM = await vite.ssrLoadModule('/src/security/SaveManager.ts')
const FU = await vite.ssrLoadModule('/src/game/FirmUpgrades.ts').catch(() => null)
const { GameState } = GS
const { PRODUCERS } = Econ
const NAMED = NM.NAMED_MANAGERS

// ── yardımcılar ─────────────────────────────────────────────────────────────
function newGame(seed) {
  store.clear(); wall = T0; vt = 0
  Math.random = seeded(seed * 7919 + 13)
  const g = new GameState()
  g.onboardingComplete = true
  g.career.isEntrepreneur = true
  g.lastSaveTime = wall
  rafCb = null
  g.startTick()
  return g
}
function days(g, n) {
  for (let i = 0; i < Math.round(n * 12); i++) {
    vt += 1000; wall += 1000
    const f = rafCb; rafCb = null
    f?.(vt)
  }
}
const cheapLegal = () => PRODUCERS.filter((p) => !p.illegal).sort((a, b) => a.baseCost - b.baseCost)
function buy(g, id, n) {
  const m = g.money
  g.money = 1e15
  const ok = g.buyProducer(id, n)
  g.money = m
  return ok
}
const hasBranches = (g) => typeof g.openBranch === 'function'
const income = (g) => Math.round(typeof g.baselineIncomePerDay === 'function' ? g.baselineIncomePerDay() : g.incomePerDay())

function hireManagers(g, want) {
  let n = 0
  const m0 = g.money
  g.money = 1e15
  const ids = Object.keys(g.producers).filter((id) => (g.producers[id] ?? 0) > 0)
  for (const mgr of NAMED) {
    if (n >= want) break
    if (mgr.role && mgr.role !== 'economic') continue
    for (const firm of ids) {
      if (g.firmManagerAssignments[firm]) continue
      for (let lvl = 0; lvl < 8; lvl++) {
        const r = g.assignFirmManager(firm, mgr.id)
        if (r.ok) { n++; break }
        if (r.reason !== 'firm_level_required') break
        g.money = 1e15
        if (!g.levelUpFirm(firm)) break
      }
      if (g.namedManagerAssignedFirm(mgr.id)) break
    }
  }
  g.money = m0
  return n
}

function buyUpgrades(g, max) {
  let n = 0
  const m0 = g.money
  g.money = 1e15
  for (const u of g.availableUpgrades()) { if (n >= max) break; if (g.buyUpgrade(u.id)) n++ }
  g.money = m0
  return n
}

function buyFirmUpgrades(g, FU, perFirm) {
  if (!FU) return 0
  const m0 = g.money
  g.money = 1e15
  let n = 0
  for (const id of Object.keys(g.producers)) {
    if ((g.producers[id] ?? 0) <= 0) continue
    const def = PRODUCERS.find((p) => p.id === id)
    for (const u of FU.firmUpgradesForProducer(def).slice(0, perFirm)) if (g.buyFirmUpgrade(id, u.id)) n++
  }
  g.money = m0
  return n
}

function ipoTo(g, rounds) {
  for (let i = 0; i < rounds; i++) {
    g.totalEarned = Math.max(g.totalEarned, Prestige.ipoThreshold(g.ipoCount) * 1.05)
    if (g.doPrestige() <= 0) throw new Error('IPO yapılamadı: tur ' + (g.ipoCount + 1))
  }
}

function expandCities(g, n) {
  g.money = 1e15
  if (hasBranches(g)) {
    for (let guard = 0; guard < 600 && g.cities.unlocked.length < n; guard++) {
      const next = g.nextCityToUnlock()
      if (!next) break
      const st = g.cityUnlockStatus(next.id)
      if (st.ok) { if (!g.unlockCity(next.id, st.cost)) break; continue }
      const share = st.reqs.find((r) => r.kind === 'share' && !r.ok)
      if (!share?.cityId) break
      let moved = false
      for (const pid of Object.keys(g.producers)) {
        const pv = g.branchPreview(pid, share.cityId)
        if (pv.status === 'open' || pv.status === 'upgrade') { moved = pv.status === 'open' ? g.openBranch(pid, share.cityId, pv.cost) : g.upgradeBranch(pid, share.cityId, pv.cost); if (moved) break }
      }
      if (!moved) break
    }
  } else {
    for (const c of ['ankara', 'izmir', 'dubai', 'london']) g.unlockCity(c)
  }
}

function openBranches(g, wantPerFirm) {
  g.money = 1e15
  let n = 0
  if (hasBranches(g)) {
    for (const city of g.cities.unlocked) {
      for (const pid of Object.keys(g.producers)) {
        for (let k = 0; k < wantPerFirm; k++) {
          const pv = g.branchPreview(pid, city)
          if (pv.status === 'open') { if (g.openBranch(pid, city, pv.cost)) n++ } else if (pv.status === 'upgrade') { if (g.upgradeBranch(pid, city, pv.cost)) n++ } else break
        }
      }
    }
  }
  return n
}

function openFranchises(g, want) {
  g.money = 1e15
  let n = 0
  for (const id of Object.keys(g.producers)) {
    if (n >= want) break
    if (!g.canOpenFranchise(id)) continue
    g.reputation = Math.max(g.reputation, 80)
    if (g.openFranchise(id, 'istanbul')) n++
  }
  return n
}

function facts(g, extra = {}) {
  const units = {}
  for (const [id, n] of Object.entries(g.producers)) if (n > 0) units[id] = n
  const f = {
    label,
    money: Math.floor(g.money),
    incomePerDay: income(g),
    units,
    totalUnits: Object.values(units).reduce((a, b) => a + b, 0),
    namedManagers: g.namedManagers.map((m) => m.id).sort(),
    assignments: { ...g.firmManagerAssignments },
    upgrades: [...g.purchasedUpgrades].sort(),
    firmUpgrades: JSON.parse(JSON.stringify(g.producerUpgrades ?? {})),
    firmLevels: JSON.parse(JSON.stringify(g.producerLevels ?? {})),
    ipoCount: g.ipoCount,
    prestigePoints: g.prestigePoints,
    lifetimePrestige: g.lifetimePrestige,
    cities: [...(g.cities?.unlocked ?? [])],
    branches: (g.cities?.branches ?? []).map((b) => `${b.cityId}:${b.producerId}:${b.level}`).sort(),
    franchises: (g.franchises ?? []).map((b) => `${b.city}:${b.producerId}`).sort(),
    kids: g.dynasty?.children?.length ?? 0,
    spouse: g.dynasty?.spouseName ?? null,
    enemy: g.mentorEnemy?.enemyId ?? null,
    loan: Math.floor(g.bank?.loan ?? 0),
    deposit: Math.floor(g.bank?.deposit ?? 0),
    totalEarned: Math.floor(g.totalEarned),
    ...extra,
  }
  return f
}

function emit(name, g, extra) {
  const sm = new SM.SaveManager()
  store.delete('ii_save_stamp')
  g.lastSaveTime = wall
  sm.save(g)
  const raw = store.get('is_imparatorlugu_save_v10')
  if (!raw) throw new Error('kayıt yazılmadı: ' + name)
  const rec = { name, build: label, savedAtWall: wall, saveKey: 'is_imparatorlugu_save_v10', raw, facts: facts(g, extra) }
  fs.mkdirSync(out, { recursive: true })
  const file = path.join(out, `${label}-${name}.json`)
  fs.writeFileSync(file, JSON.stringify(rec, null, 1) + '\n')
  console.log(file, 'bytes', raw.length, 'income', rec.facts.incomePerDay, 'units', rec.facts.totalUnits, 'mgr', rec.facts.namedManagers.length, 'ipo', rec.facts.ipoCount, 'cities', rec.facts.cities.length, 'br', rec.facts.branches.length, 'fr', rec.facts.franchises.length, 'kids', rec.facts.kids, 'enemy', rec.facts.enemy, 'loan', rec.facts.loan)
}

// ── senaryolar ──────────────────────────────────────────────────────────────
function scenarioEarly() {
  const g = newGame(1)
  g.money = 4_000
  g.totalEarned = 30_000
  const [a, b, c] = cheapLegal()
  buy(g, a.id, 3); buy(g, b.id, 2); buy(g, c.id, 1)
  g.money = 1_730
  days(g, 2)
  emit('early', g)
}

function scenarioMid() {
  const g = newGame(2)
  g.money = 1e6
  g.totalEarned = 8e6
  const f = cheapLegal().slice(0, 6)
  f.forEach((p, i) => buy(g, p.id, 14 - i * 2))
  g.money = 1e12
  buyUpgrades(g, 6)
  buyFirmUpgrades(g, FU, 1)
  for (const p of f.slice(0, 3)) { g.money = 1e12; g.levelUpFirm(p.id); g.levelUpFirm(p.id) }
  hireManagers(g, 3)
  g.bankTakeLoan(Math.min(50_000, g.maxAvailableLoan ? g.maxAvailableLoan() : 50_000))
  g.money = 2_500_000
  days(g, 4)
  emit('mid', g)
}

function buildRich(g, { ipos }) {
  if (ipos > 0) { g.money = 1e6; g.totalEarned = 1; ipoTo(g, ipos) }
  g.totalEarned = Math.max(g.totalEarned, 5e12)
  g.money = 1e15
  const legal = cheapLegal().filter((p) => g.unlockedProducers ? g.unlockedProducers().some((u) => u.id === p.id) : true)
  const firms = legal.slice(0, 12)
  firms.forEach((p, i) => buy(g, p.id, Math.max(4, 40 - i * 3)))
  g.money = 1e15
  buyUpgrades(g, 25)
  buyFirmUpgrades(g, FU, 2)
  for (const p of firms.slice(0, 6)) for (let k = 0; k < 3; k++) { g.money = 1e15; g.levelUpFirm(p.id) }
  const nm = hireManagers(g, 8)
  expandCities(g, hasBranches(g) ? 10 : 5)
  const br = openBranches(g, 2)
  const fr = hasBranches(g) ? 0 : openFranchises(g, 3)
  return { nm, br, fr }
}

function addFamily(g) {
  g.money = 1e15
  g.reputation = Math.max(g.reputation, 90)
  // eş: motorun kendi seçenekleri
  return vite.ssrLoadModule('/src/game/Dynasty.ts').then((D) => {
    const opts = D.SPOUSE_OPTIONS ?? D.SPOUSES ?? []
    const gender = g.playerGender === 'male' ? 'female' : 'male'
    const s = opts.find((o) => o.gender === gender) ?? opts[0]
    if (s) g.marrySpouse(s.id)
    for (let i = 0; i < 40 && (g.dynasty.children?.length ?? 0) < 2; i++) { g.money = 1e15; days(g, 30) }
  })
}

async function scenarioRich() {
  const g = newGame(3)
  const r = buildRich(g, { ipos: 3 })
  g.money = 1e15
  if (label === '02147e6') {
    // Sıfırlamalı-IPO yapısına özgü içerik: sonradan emekli edilen dükkân kalemleri ve modernizasyon (güncel yapı bunları
    // yüklemede BİR KEZ iade eder: nakit + prestij puanı).
    g.prestigePoints += 40
    for (const id of ['start_stajyer_10', 'auto_tier4', 'start_cash_2x']) g.buyPrestigeShopItem(id)
    let m = 0
    for (const id of Object.keys(g.producers)) if ((g.producers[id] ?? 0) > 0 && m < 4 && g.modernizeProducer(id)) m++
    r.modernized = m
    r.shop = [...g.prestigeShopPurchased]
  }
  await addFamily(g)
  for (let i = 0; i < 40 && !g.mentorEnemy.enemyId; i++) days(g, 20)
  g.money = 1e15
  g.bankTakeLoan(Math.min(2_000_000, g.maxAvailableLoan ? g.maxAvailableLoan() : 2_000_000))
  g.money = 3e9
  emit('rich', g, { built: r })
}

async function scenarioRounds() {
  for (const rounds of [1, 3, 8]) {
    const g = newGame(10 + rounds)
    const r = buildRich(g, { ipos: rounds })
    g.money = 5e9
    days(g, 2)
    emit(`ipo${rounds}`, g, { built: r })
  }
}

scenarioEarly()
scenarioMid()
await scenarioRich()
if (label === 'dbf5ecf') await scenarioRounds()
await vite.close()
process.exit(0)
