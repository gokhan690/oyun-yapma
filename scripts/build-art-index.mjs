#!/usr/bin/env node
/**
 * İş İmparatorluğu görsel paketi (V3) → oyun indeksi.
 *
 *   node scripts/build-art-index.mjs <paket-klasörü> [--copy]
 *
 * <paket-klasörü>: zip'ten çıkan klasör (GORSEL_ESLESTIRMELERI.json + public/assets/is-imparatorlugu/**).
 * - scripts/art-rules.json kurallarıyla her kaydı A / B / C olarak sınıflar (C = kullanılmaz).
 * - src/ui/ref/refArtIndex.ts dosyasını üretir (grup → kimlik → [kalite, yol, ikonYolu?]).
 * - --copy: A/B dosyalarını public/assets/is-imparatorlugu/ altına paketteki göreli yollarıyla kopyalar.
 * Sonuç deterministiktir; paket güncellenirse yeniden çalıştırılır.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '..')
const pack = process.argv[2]
const doCopy = process.argv.includes('--copy')
if (!pack) {
  console.error('kullanım: node scripts/build-art-index.mjs <paket-klasörü> [--copy]')
  process.exit(1)
}

const PREFIX = 'public/assets/is-imparatorlugu/'
const rules = JSON.parse(fs.readFileSync(path.join(HERE, 'art-rules.json'), 'utf8'))
const data = JSON.parse(fs.readFileSync(path.join(pack, 'GORSEL_ESLESTIRMELERI.json'), 'utf8'))

const orphans = new Set(rules.orphans)
const filler = new Set(rules.filler)
const gradeA = new Set(rules.gradeAStyles)
const gradeBIds = new Set(rules.gradeBIds)
const paintedIcons = new Set(rules.paintedFirmIcons)
const excludeGS = new Set(rules.excludeGroupStyle.map(([g, s]) => `${g}|${s}`))
const excludeStyle = new Set(rules.excludeStyles)
const excludeGroups = new Set(rules.excludeGroups ?? [])

const rel = (p) => {
  if (!p.startsWith(PREFIX)) throw new Error('beklenmeyen yol: ' + p)
  return p.slice(PREFIX.length)
}

/** @type {Record<string, Record<string, string[]>>} */
const index = {}
const files = new Set()
const stats = { A: 0, B: 0, C: 0 }
const skipped = []

for (const it of data.items) {
  const key = `${it.group}/${it.id}`
  let q
  if (orphans.has(key)) q = 'C'
  else if (excludeGroups.has(it.group)) q = 'C'
  else if (excludeStyle.has(it.style)) q = 'C'
  else if (excludeGS.has(`${it.group}|${it.style}`)) q = 'C'
  else if (filler.has(key)) q = 'C'
  else if (gradeBIds.has(key)) q = 'B'
  else if (gradeA.has(it.style)) q = 'A'
  else q = 'B'
  stats[q]++
  if (q === 'C') {
    skipped.push(key)
    continue
  }
  const main = rel(it.path)
  const entry = [q, main]
  if (it.iconPath) entry.push(rel(it.iconPath))
  // firma ikonu: boyalı olanlar A, izometrik B. Ana kalite kapağın kalitesidir.
  ;(index[it.group] ??= {})[it.id] = entry
  files.add(main)
  if (it.iconPath) files.add(rel(it.iconPath))
}

// Üretilen dosya
const groups = Object.keys(index).sort()
let out = `// OTOMATİK ÜRETİLDİ — elle düzenleme. Kaynak: scripts/build-art-index.mjs + scripts/art-rules.json\n`
out += `// Kayıt: [kalite 'A'|'B', ana yol, ikon yolu?]  — yollar assets/is-imparatorlugu/ köküne göredir.\n`
out += `// A = öne çıkarılabilir, B = küçük boyutta uygun. C kayıtlar (kötü/yanlış) indekste yoktur.\n`
out += `export type ArtEntry = readonly [quality: 'A' | 'B', path: string, iconPath?: string]\n\n`
out += `export const ART_INDEX: Readonly<Record<string, Readonly<Record<string, ArtEntry>>>> = {\n`
for (const g of groups) {
  out += `  ${JSON.stringify(g)}: {\n`
  for (const id of Object.keys(index[g]).sort()) {
    const e = index[g][id]
    out += `    ${JSON.stringify(id)}: [${e.map((x) => JSON.stringify(x)).join(',')}],\n`
  }
  out += `  },\n`
}
out += `}\n\n`
out += `/** Boyalı (A) firma ikonları; diğer firma ikonları izometrik (B). */\n`
out += `export const ART_PAINTED_FIRM_ICONS: ReadonlySet<string> = new Set(${JSON.stringify([...paintedIcons])})\n`
fs.writeFileSync(path.join(REPO, 'src/ui/ref/refArtIndex.ts'), out)

const total = [...files].reduce((n, f) => n + fs.statSync(path.join(pack, PREFIX, f)).size, 0)
console.log(`kayıt A=${stats.A} B=${stats.B} C=${stats.C}; dosya=${files.size}; ${(total / 1e6).toFixed(2)} MB`)

if (doCopy) {
  const dest = path.join(REPO, PREFIX)
  for (const f of files) {
    const to = path.join(dest, f)
    fs.mkdirSync(path.dirname(to), { recursive: true })
    fs.copyFileSync(path.join(pack, PREFIX, f), to)
  }
  console.log('kopyalandı →', dest)
}
