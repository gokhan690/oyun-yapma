#!/usr/bin/env node
// Balance simulator CLI. See docs/SIM.md.
//   node scripts/sim/run.mjs --model human --schedule continuous --minutes 30 --seed 1 --check
//   node scripts/sim/run.mjs --matrix                      (npm run sim)
//   node scripts/sim/run.mjs --quick                       (npm run sim:quick)
//   node scripts/sim/run.mjs --write-baseline              (re-record baseline.json + thresholds.json)
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { runSimulation } from './sim.mjs'
import { renderAll, configKey } from './report.mjs'
import { checkResults, flatten, bandsFor } from './check.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const THRESHOLDS = path.join(here, 'thresholds.json')
const BASELINE = path.join(here, 'baseline.json')

function parseArgs(argv) {
  const o = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) { o._.push(a); continue }
    const k = a.slice(2)
    const bool = ['matrix', 'quick', 'check', 'write-baseline', 'worker', 'detail', 'quiet', 'help'].includes(k)
    o[k] = bool ? true : argv[++i]
  }
  return o
}

const HELP = `usage: node scripts/sim/run.mjs [options]
  --model human|onetap|bot|idle[,..]   player model(s)               (default human)
  --schedule continuous|sessions       time model                    (default continuous)
  --minutes N                          continuous length             (default 90)
  --days N --sessions-per-day N --session-minutes N                  sessions (default 28 / 3 / 10)
  --seed N | --seeds 1,2,3             (default 1,2,3)
  --burst N --follow P --notice P --decide-p P --pause-p P           human tuning (default 1 / .82 / .3 / .5 / .11)
  --matrix        full matrix: human+onetap+bot continuous 90 min, human sessions 28 days, 3 seeds
  --quick         one seed, human, 30 min continuous, --check (CI)
  --check         compare with scripts/sim/thresholds.json, exit 1 on a violation
  --write-baseline  run the matrix + quick set and rewrite baseline.json and thresholds.json
  --json FILE     write full results as JSON       --detail  fine-grained income-share ids
  --jobs N        parallel worker processes (default: CPU count)      --quiet  no tables`

function configsFromArgs(o) {
  const models = String(o.model ?? 'human').split(',')
  const seeds = o.seed ? [Number(o.seed)] : String(o.seeds ?? '1,2,3').split(',').map(Number)
  const schedule = o.schedule ?? 'continuous'
  const modelOpts = {}
  for (const [flag, key] of [['burst', 'burst'], ['follow', 'follow'], ['notice', 'notice'], ['decide-p', 'decideP'], ['pause-p', 'pauseP']]) if (o[flag] != null) modelOpts[key] = Number(o[flag])
  const out = []
  for (const model of models) for (const seed of seeds) {
    out.push({
      model, schedule, seed, modelOpts,
      minutes: Number(o.minutes ?? 90), days: Number(o.days ?? 28),
      sessionsPerDay: Number(o['sessions-per-day'] ?? 3), sessionMinutes: Number(o['session-minutes'] ?? 10),
    })
  }
  return out
}

const matrixConfigs = (seeds = [1, 2, 3]) => [
  ...['human', 'onetap', 'bot'].flatMap((model) => seeds.map((seed) => ({ model, schedule: 'continuous', seed, minutes: 90, modelOpts: {} }))),
  ...seeds.map((seed) => ({ model: 'human', schedule: 'sessions', seed, days: 28, sessionsPerDay: 3, sessionMinutes: 10, modelOpts: {} })),
]
const quickConfigs = (seeds) => seeds.map((seed) => ({ model: 'human', schedule: 'continuous', seed, minutes: 30, modelOpts: {} }))

/** Each run is its own process: engine module state can never leak between runs. */
function runWorker(cfg) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '--worker', '--config', JSON.stringify(cfg)], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = ''
    child.stdout.on('data', (d) => { out += d })
    child.stderr.on('data', (d) => { err += d })
    child.on('close', (code) => {
      const line = out.split('\n').filter((l) => l.startsWith('{"cfg"')).pop()
      if (code !== 0 || !line) reject(new Error(`worker failed (${configKey(cfg)} seed ${cfg.seed}, exit ${code}): ${err.slice(-800)}`))
      else resolve(JSON.parse(line))
    })
  })
}

async function runAll(cfgs, jobs, quiet) {
  const results = new Array(cfgs.length)
  let next = 0
  const lane = async () => {
    for (;;) {
      const i = next++
      if (i >= cfgs.length) return
      results[i] = await runWorker(cfgs[i])
      if (!quiet) process.stderr.write(`  done ${configKey(cfgs[i])} seed ${cfgs[i].seed} (${results[i].wallSeconds}s)\n`)
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, cfgs.length)) }, lane))
  return results
}

async function main() {
  const o = parseArgs(process.argv.slice(2))
  if (o.help) { console.log(HELP); return 0 }

  if (o.worker) {
    const res = await runSimulation(JSON.parse(o.config))
    process.stdout.write(JSON.stringify(res) + '\n')
    process.exit(0)
  }

  const jobs = Number(o.jobs ?? Math.max(1, os.cpus().length))

  if (o['write-baseline']) {
    const t0 = Date.now()
    const full = await runAll([...matrixConfigs(), ...quickConfigs([1, 2, 3])], jobs, o.quiet)
    const by = new Map()
    for (const r of full) { const k = configKey(r.cfg); if (!by.has(k)) by.set(k, []); by.get(k).push(r) }
    const baseline = { generatedBy: 'node scripts/sim/run.mjs --write-baseline', note: 'Measured values of the CURRENT balance (R1). Per configuration: per-seed flattened metrics. Regenerate only when a balance change is intended.', configs: {} }
    const thresholds = { generatedBy: 'node scripts/sim/run.mjs --write-baseline', note: 'Tolerance bands around baseline.json (see docs/SIM.md). Hand edits are fine; keep them when re-recording by diffing.', configs: {} }
    for (const [k, runs] of by) {
      const flats = runs.map((r) => flatten(r))
      baseline.configs[k] = Object.fromEntries(runs.map((r, i) => [`seed${r.cfg.seed}`, flats[i]]))
      thresholds.configs[k] = bandsFor(flats)
    }
    fs.writeFileSync(BASELINE, JSON.stringify(baseline, null, 1) + '\n')
    fs.writeFileSync(THRESHOLDS, JSON.stringify(thresholds, null, 1) + '\n')
    if (o.json) fs.writeFileSync(o.json, JSON.stringify(full))
    if (!o.quiet) console.log(renderAll(full, { detail: o.detail }))
    console.log(`\nwrote ${path.relative(process.cwd(), BASELINE)} and ${path.relative(process.cwd(), THRESHOLDS)} (${((Date.now() - t0) / 1000).toFixed(0)} s)`)
    return 0
  }

  let cfgs, check = !!o.check
  if (o.quick) { cfgs = quickConfigs(o.seed ? [Number(o.seed)] : [1]); check = true }
  else if (o.matrix) cfgs = matrixConfigs(o.seed ? [Number(o.seed)] : o.seeds ? String(o.seeds).split(',').map(Number) : [1, 2, 3])
  else cfgs = configsFromArgs(o)

  const t0 = Date.now()
  const results = await runAll(cfgs, jobs, o.quiet)
  if (o.json) fs.writeFileSync(o.json, JSON.stringify(results))
  if (!o.quiet) console.log(renderAll(results, { detail: o.detail }))
  console.log(`\n${results.length} run(s) in ${((Date.now() - t0) / 1000).toFixed(0)} s`)

  if (check) {
    if (!fs.existsSync(THRESHOLDS)) { console.error('no thresholds.json - run --write-baseline'); return 2 }
    const { failed, lines } = checkResults(results, JSON.parse(fs.readFileSync(THRESHOLDS, 'utf8')))
    console.log('\nthreshold check:\n' + lines.join('\n'))
    if (failed) { console.log('\nSIM CHECK FAILED - if the balance change is intended, re-record: node scripts/sim/run.mjs --write-baseline'); return 1 }
    console.log('\nSIM CHECK OK')
  }
  return 0
}

main().then((code) => process.exit(code), (e) => { console.error(e); process.exit(2) })
