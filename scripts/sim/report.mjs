// Readable tables for one or more runs (seeds of the same configuration are shown side by side).
import { groupShares, groupOf } from './attribution.mjs'

export function fmtNum(n) {
  if (n == null || !Number.isFinite(n)) return '-'
  const a = Math.abs(n)
  if (a >= 1e15) return n.toExponential(2).replace('e+', 'e')
  if (a >= 1e12) return (n / 1e12).toFixed(1) + 'T'
  if (a >= 1e9) return (n / 1e9).toFixed(1) + 'B'
  if (a >= 1e6) return (n / 1e6).toFixed(1) + 'M'
  if (a >= 1e3) return (n / 1e3).toFixed(1) + 'K'
  return String(Math.round(n))
}
const pct = (x) => (x == null ? '-' : `${(x * 100).toFixed(0)}%`)
const pad = (s, n) => String(s).padStart(n)

export const configKey = (cfg) => `${cfg.model}/${cfg.schedule}/${cfg.schedule === 'sessions' ? `${cfg.days}d` : `${cfg.minutes}m`}`

/** Group the runs of a matrix by configuration (seeds side by side). */
export function groupRuns(results) {
  const by = new Map()
  for (const r of results) { const k = configKey(r.cfg); if (!by.has(k)) by.set(k, []); by.get(k).push(r) }
  return by
}

export function renderConfig(key, runs, { detail = false } = {}) {
  const out = []
  const c0 = runs[0].cfg
  out.push(`== ${key}  (seeds ${runs.map((r) => r.cfg.seed).join(',')}; ${c0.schedule === 'sessions' ? `${c0.sessionsPerDay} sessions x ${c0.sessionMinutes} min / day` : 'continuous'}) ==`)
  const labels = runs[0].timeline.map((t) => t.label)
  out.push('timeline (3 seeds: a / b / c)')
  out.push(`${pad('at', 5)} | ${'income/day'.padEnd(34)} | ${'net worth'.padEnd(34)} | ipos | cities | firms | city income %`)
  for (const lab of labels) {
    const rs = runs.map((r) => r.timeline.find((t) => t.label === lab)).filter(Boolean)
    out.push(`${pad(lab, 5)} | ${rs.map((x) => fmtNum(x.income)).join(' / ').padEnd(34)} | ${rs.map((x) => fmtNum(x.nw)).join(' / ').padEnd(34)} | ${rs.map((x) => x.ipos).join('/')} | ${rs.map((x) => x.cities).join('/')} | ${rs.map((x) => x.firms).join('/')} | ${rs.map((x) => (x.cityShare * 100).toFixed(0)).join('/')}`)
  }
  const line = (name, f) => out.push(`${name.padEnd(34)} ${runs.map(f).join('  |  ')}`)
  out.push('')
  line('first IPO (active min)', (r) => String(r.firstIpoMin ?? '-'))
  line('IPO rounds at end', (r) => String(r.final.ipos))
  line('longest nothing-affordable (s)', (r) => `${r.longestNothingAffordableSec}@${r.longestNothingAffordableAtMin}m`)
  line('longest plateau <3% (s)', (r) => `${r.plateauMaxSec}@${r.plateauAtMin}m`)
  line('  ... within first 45 min (s)', (r) => String(r.plateauUpTo45MinSec))
  line('largest 1-min income jump >8m', (r) => `x${r.maxMinuteJump.ratio}@${r.maxMinuteJump.atMin}m`)
  if (c0.schedule === 'continuous') line('coach not ready, longest (s)', (r) => `${r.coachNotReadyMaxSec}@${r.coachNotReadyAtMin}m`)
  for (const id of ['economic', 'political', 'dynasty', 'shadow']) {
    line(`victory ${id} (active min / day)`, (r) => { const v = r.victory.unlocked[id]; return v ? `${v.activeMin}m (d${v.day})` : `not reached (progress ${r.victory.progress[id]})` })
  }
  line('decisions answered / golden taps', (r) => `${r.stats.decisions} / ${r.stats.golden}`)
  line('errors caught', (r) => String(r.errors.length))
  line('wall time (s)', (r) => String(r.wallSeconds))

  // income share per system
  const shareLabels = c0.schedule === 'sessions' ? ['d7', 'd28'] : ['30m', '90m']
  const have = shareLabels.filter((l) => runs[0].shares[l])
  const labs2 = have.length ? have : [labels[labels.length - 1]]
  out.push('')
  out.push(`income share per system (mean of seeds; negative = penalty)  at ${labs2.join(' / ')}`)
  const groupRows = new Map()
  for (const lab of labs2) {
    for (const r of runs) {
      const gs = groupShares(r.shares[lab] ?? {})
      for (const [k, v] of Object.entries(gs)) { if (!groupRows.has(k)) groupRows.set(k, {}); const e = groupRows.get(k); e[lab] = (e[lab] ?? 0) + v / runs.length }
    }
  }
  const sortedGroups = [...groupRows.entries()].sort((a, b) => Math.abs(b[1][labs2[labs2.length - 1]] ?? 0) - Math.abs(a[1][labs2[labs2.length - 1]] ?? 0))
  out.push(`${'system'.padEnd(24)} ${labs2.map((l) => pad(l, 8)).join(' ')}`)
  for (const [k, e] of sortedGroups) out.push(`${k.padEnd(24)} ${labs2.map((l) => pad(pct(e[l]), 8)).join(' ')}`)
  if (detail) {
    out.push('  fine-grained ids')
    const fine = new Map()
    for (const lab of labs2) for (const r of runs) for (const [k, v] of Object.entries(r.shares[lab] ?? {})) { if (!fine.has(k)) fine.set(k, {}); const e = fine.get(k); e[lab] = (e[lab] ?? 0) + v / runs.length }
    for (const [k, e] of [...fine.entries()].sort((a, b) => Math.abs(b[1][labs2[labs2.length - 1]] ?? 0) - Math.abs(a[1][labs2[labs2.length - 1]] ?? 0))) out.push(`  ${k.padEnd(22)} ${labs2.map((l) => pad(pct(e[l]), 8)).join(' ')}   [${groupOf(k)}]`)
  }
  const un = runs.map((r) => Math.max(...Object.values(r.shareUnattributed).map((x) => Math.abs(Math.log(x)))))
  if (Math.max(...un) > 1e-6) out.push(`  !! factor table drifted from the engine: unattributed income multiplier present (ln = ${Math.max(...un).toFixed(3)}) - update attribution.mjs`)
  return out.join('\n')
}

export function renderAll(results, opts) {
  const by = groupRuns(results)
  return [...by.entries()].map(([k, runs]) => renderConfig(k, runs, opts)).join('\n\n')
}
