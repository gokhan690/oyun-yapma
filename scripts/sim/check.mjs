// Thresholds: flatten a run to named metrics, derive tolerance bands from the recorded baseline seeds, evaluate a run.
//
// A band is { min?, max?, allowNull? }. The simulator is deterministic, so a run with the same code lands exactly on its
// baseline value; the bands exist so that harmless engine edits (an extra Math.random() call re-shuffles every seed)
// do not fail CI, while an accidental balance change (income x10, IPO twice as fast, a new 10-minute plateau) does.
import { groupShares } from './attribution.mjs'
import { configKey } from './report.mjs'

/** run result -> { metricName: number|null } */
export function flatten(r) {
  const m = {}
  for (const t of r.timeline) {
    m[`${t.label}.income`] = t.income
    m[`${t.label}.nw`] = t.nw
    m[`${t.label}.ipos`] = t.ipos
    m[`${t.label}.cities`] = t.cities
    m[`${t.label}.firms`] = t.firms
    m[`${t.label}.cityShare`] = t.cityShare
  }
  m.firstIpoMin = r.firstIpoMin
  m.ipoCount = r.final.ipos
  m.longestNothingAffordableSec = r.longestNothingAffordableSec
  m.plateauMaxSec = r.plateauMaxSec
  m.plateauUpTo45MinSec = r.plateauUpTo45MinSec
  m.maxMinuteJump = r.maxMinuteJump.ratio
  for (const id of ['economic', 'political', 'dynasty', 'shadow']) m[`victory.${id}.activeMin`] = r.victory.unlocked[id]?.activeMin ?? null
  m.errors = r.errors.length
  const last = r.timeline[r.timeline.length - 1]
  if (last) for (const [g, v] of Object.entries(groupShares(r.shares[last.label] ?? {}))) m[`share.${g}`] = v
  return m
}

const kindOf = (name) => {
  if (/\.(income|nw)$/.test(name)) return 'log'
  if (/\.(ipos|cities|firms)$/.test(name) || name === 'ipoCount') return 'count'
  if (/\.cityShare$/.test(name) || name.startsWith('share.')) return 'frac'
  if (name === 'errors') return 'zero'
  if (name === 'maxMinuteJump') return 'ratio'
  if (name.endsWith('Min')) return 'time'
  return 'upper'          // seconds-type stalls: only an upper bound
}

const round = (x) => (Math.abs(x) >= 1000 ? Number(x.toPrecision(4)) : Math.round(x * 1000) / 1000)

/** Bands from the baseline seeds of ONE configuration (array of flatten() results). */
export function bandsFor(flats, tol = {}) {
  const T = { log: 2, time: 0.3, ...tol }
  const names = new Set(flats.flatMap((f) => Object.keys(f)))
  const out = {}
  for (const name of names) {
    const vals = flats.map((f) => f[name]).filter((v) => v != null && Number.isFinite(v))
    const nulls = flats.length - vals.length
    if (vals.length === 0) { out[name] = { allowNull: true, onlyNull: true }; continue }
    const lo = Math.min(...vals), hi = Math.max(...vals)
    const kind = kindOf(name)
    let b
    if (kind === 'log') b = { min: lo > 0 ? lo / T.log : 0, max: hi * T.log }
    else if (kind === 'count') b = { min: Math.max(0, Math.floor(lo * 0.85) - 1), max: Math.ceil(hi * 1.15) + 1 }
    else if (kind === 'frac') b = { min: Math.max(-1, lo - 0.15), max: Math.min(2, hi + 0.15) }
    else if (kind === 'zero') b = { max: 0 }
    else if (kind === 'ratio') b = { max: Math.max(hi * 2, hi + 5) }
    else if (kind === 'time') b = { min: lo * (1 - T.time), max: hi * (1 + T.time) }
    else b = { max: Math.max(hi * 1.5, hi + 30) }
    if (nulls > 0) b.allowNull = true
    for (const k of ['min', 'max']) if (b[k] != null) b[k] = round(b[k])
    out[name] = b
  }
  return out
}

/** Evaluate one run against the bands of its configuration. Returns [{metric, value, band}] violations. */
export function evaluate(r, bands) {
  const flat = flatten(r)
  const bad = []
  for (const [name, b] of Object.entries(bands)) {
    if (!(name in flat)) continue           // metric not produced by this run (e.g. shorter run)
    const v = flat[name]
    if (v == null) { if (!b.allowNull) bad.push({ metric: name, value: null, band: b }); continue }
    if (b.onlyNull) { bad.push({ metric: name, value: v, band: b }); continue }
    if ((b.min != null && v < b.min) || (b.max != null && v > b.max)) bad.push({ metric: name, value: v, band: b })
  }
  return bad
}

export function checkResults(results, thresholds) {
  const lines = []
  let failed = false
  for (const r of results) {
    const key = configKey(r.cfg)
    const bands = thresholds.configs?.[key]
    if (!bands) { lines.push(`FAIL ${key} seed ${r.cfg.seed}: no thresholds recorded for this configuration (run --write-baseline)`); failed = true; continue }
    const bad = evaluate(r, bands)
    if (bad.length === 0) lines.push(`ok   ${key} seed ${r.cfg.seed}`)
    else {
      failed = true
      lines.push(`FAIL ${key} seed ${r.cfg.seed}: ${bad.length} metric(s) outside thresholds`)
      for (const b of bad) lines.push(`       ${b.metric} = ${b.value}  allowed ${b.band.min ?? '-inf'} .. ${b.band.max ?? '+inf'}${b.band.allowNull ? ' (or none)' : ''}`)
    }
  }
  return { failed, lines }
}
