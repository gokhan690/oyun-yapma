#!/usr/bin/env node
// System inventory: for every module in src/game/ -> income share (from a sim result), live UI references, and how often
// the simulated human touched it.
//   node scripts/sim/run.mjs --matrix --json out.json
//   node scripts/sim/inventory.mjs out.json --config human/continuous/90m --at 90m
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { configKey } from './report.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '..', '..')

// module -> income-share ids (attribution.mjs) it feeds. Hand-maintained; a module without an entry has no direct income factor.
const MODULE_INCOME = {
  Economy: ['firms_base', 'upgrades', 'upgrades_global', 'tier_efficiency'], FirmLevels: ['firm_level', 'firm_maxed'], FirmUpgrades: ['firm_upgrades'],
  Managers: ['manager'], NamedManagers: ['manager'], Cities: ['branch', 'city'], ExpansionMap: ['branch', 'city'],
  Prestige: ['ipo_rounds', 'prestige_points'], IpoRounds: ['ipo_rounds'], PrestigeTree: ['prestige_points'], PrestigeShop: ['prestige_points'],
  Synergies: ['synergy', 'synergy_global'], Research: ['research'], EmpireDepartments: ['departments', 'departments_global', 'departments_research'],
  Lifestyle: ['lifestyle_vehicle', 'home_research'], Health: ['wellbeing'], Dynasty: ['dynasty', 'spouse'], CalendarEvents: ['calendar'], WeeklyEvent: ['weekly', 'weekly_event'],
  MarketNews: ['market_news'], Franchise: ['franchise'], UndergroundMarket: ['underground_market'], Underground: ['underground'], UndergroundTree: ['underground'],
  PlayerSkills: ['skills'], PlayerPersonality: ['personality'], Friendships: ['friendship'], MentorEnemy: ['mentor_enemy'], Education: ['education', 'edu_research'],
  Travel: ['travel', 'travel_research'], Hobby: ['hobby', 'hobby_research'], Career: ['background_research'], BoostInventory: ['boosts'], Events: ['boosts'],
  CrisisEvents: ['crisis'], Empire: ['empire_dark', 'empire_sport'], Reputation: ['wellbeing'],
}

function listModules() {
  return fs.readdirSync(path.join(repo, 'src/game')).filter((f) => f.endsWith('.ts')).map((f) => f.replace(/\.ts$/, '')).sort()
}

function uiFiles() {
  const out = []
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.ts$/.test(e.name)) out.push(p) } }
  walk(path.join(repo, 'src/ui/ref'))
  for (const f of ['src/main.ts', 'src/ui/components/OnboardingOverlay.ts']) if (fs.existsSync(path.join(repo, f))) out.push(path.join(repo, f))
  return out
}

/** module -> [UI files importing it] (live UI = src/ui/ref/** + main.ts + OnboardingOverlay) */
function uiRefs(modules) {
  const files = uiFiles().map((f) => [f, fs.readFileSync(f, 'utf8')])
  const refs = {}
  for (const m of modules) {
    const re = new RegExp(`from\\s+['"][./]*(?:[\\w./-]*/)?game/${m}['"]`)
    refs[m] = files.filter(([, s]) => re.test(s)).map(([f]) => path.relative(repo, f))
  }
  return refs
}

/** GameState method -> set of modules whose exported identifiers the method body uses directly (value positions only). */
function methodModules() {
  const file = path.join(repo, 'src/game/GameState.ts')
  const src = fs.readFileSync(file, 'utf8')
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true)
  const idToModule = new Map()
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !st.importClause || st.importClause.isTypeOnly) continue
    const spec = st.moduleSpecifier.text
    if (!spec.startsWith('./')) continue
    const mod = spec.slice(2)
    const nb = st.importClause.namedBindings
    if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) if (!el.isTypeOnly) idToModule.set(el.name.text, mod)
  }
  const out = {}
  const cls = sf.statements.find((s) => ts.isClassDeclaration(s) && s.name?.text === 'GameState')
  for (const mem of cls.members) {
    if (!ts.isMethodDeclaration(mem) || !mem.body || !ts.isIdentifier(mem.name)) continue
    const mods = new Set()
    const walk = (n) => {
      if (ts.isTypeNode(n)) return
      if (ts.isIdentifier(n) && idToModule.has(n.text)) mods.add(idToModule.get(n.text))
      ts.forEachChild(n, walk)
    }
    walk(mem.body)
    out[mem.name.text] = [...mods]
  }
  return out
}

function main() {
  const args = process.argv.slice(2)
  const file = args.find((a) => !a.startsWith('--'))
  const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d }
  const results = JSON.parse(fs.readFileSync(file, 'utf8'))
  const cfgKey = opt('config', 'human/continuous/90m')
  const at = opt('at', '90m')
  const runs = results.filter((r) => configKey(r.cfg) === cfgKey)
  if (!runs.length) { console.error(`no runs for ${cfgKey}; have: ${[...new Set(results.map((r) => configKey(r.cfg)))].join(', ')}`); process.exit(2) }

  const modules = listModules()
  const refs = uiRefs(modules)
  const mm = methodModules()
  const hours = (r) => Math.max(1 / 60, r.activeMinutes / 60)
  // interactions per hour per module = sum over player-called methods that directly reference the module
  const perMod = {}
  const methodsOf = {}
  for (const r of runs) {
    for (const [method, n] of Object.entries(r.interactions)) {
      for (const m of mm[method] ?? []) {
        perMod[m] = (perMod[m] ?? 0) + n / hours(r) / runs.length
        ;(methodsOf[m] ??= new Set()).add(method)
      }
    }
  }
  const share = (m) => {
    let s = 0
    for (const id of MODULE_INCOME[m] ?? []) for (const r of runs) s += (r.shares[at]?.[id] ?? 0) / runs.length
    return s
  }
  const gsImports = new Set(Object.values(mm).flat())
  const rows = modules.map((m) => ({
    module: m, incomeShare: MODULE_INCOME[m] ? share(m) : null, hasIncomeFactor: !!MODULE_INCOME[m],
    uiFiles: refs[m].length, importedByGameState: gsImports.has(m), interactionsPerHour: Math.round((perMod[m] ?? 0) * 10) / 10,
    playerMethods: [...(methodsOf[m] ?? [])].slice(0, 6),
  }))
  if (opt('json-out')) fs.writeFileSync(opt('json-out'), JSON.stringify({ config: cfgKey, at, rows }, null, 1))
  console.log(`module inventory - ${cfgKey}, income shares at ${at} (mean of ${runs.length} seeds)`)
  console.log('module'.padEnd(22) + 'income%'.padStart(9) + 'ui files'.padStart(10) + 'used by GS'.padStart(12) + 'taps/hour'.padStart(11) + '  player-called methods')
  for (const r of rows.sort((a, b) => (b.incomeShare ?? -1) - (a.incomeShare ?? -1) || b.interactionsPerHour - a.interactionsPerHour)) {
    console.log(r.module.padEnd(22) + (r.incomeShare == null ? '-' : (r.incomeShare * 100).toFixed(1) + '%').padStart(9) + String(r.uiFiles).padStart(10) + (r.importedByGameState ? 'yes' : 'no').padStart(12) + String(r.interactionsPerHour).padStart(11) + '  ' + r.playerMethods.join(', '))
  }
}
main()
