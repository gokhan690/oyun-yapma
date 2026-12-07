#!/usr/bin/env node
/**
 * İş İmparatorluğu görsel paketi: liste kullanımı için küçük ikon/portre varyantları.
 *
 *   node scripts/build-art-small.mjs [--force]
 *
 * public/assets/is-imparatorlugu/ altındaki her PNG ikon ve kare (portre) WebP için yanına
 * `<ad>.s.webp` yazar: 128×128, kayıplı WebP + alfa (≈2–6 KB; 256 px PNG ≈ 20–70 KB).
 * refArt.ts ≤ 64 px gösterimlerde bunu seçer; yüklenemezse büyük dosyaya düşer.
 * Araç: ImageMagick (`magick` ya da `convert`, WebP destekli). Yoksa kısa hata verip çıkar.
 * Ayrıca indekste hiçbir kayıtla anılmayan dosyaları listeler (`--prune` ile siler).
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '..')
const ROOT = path.join(REPO, 'public/assets/is-imparatorlugu')
const force = process.argv.includes('--force')
const prune = process.argv.includes('--prune')
const SIZE = 128
const QUALITY = 82

function tool() {
  for (const bin of ['magick', 'convert']) {
    try {
      const out = execFileSync(bin, ['-list', 'format'], { encoding: 'utf8' })
      if (/WEBP\*?\s+WEBP\s+rw/.test(out)) return bin
    } catch { /* sonraki */ }
  }
  return null
}
const im = tool()
if (!im) {
  console.error('ImageMagick (WebP destekli magick/convert) bulunamadı: küçük varyant üretilmedi.')
  process.exit(1)
}

function walk(dir, out = []) {
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n)
    if (fs.statSync(p).isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

// İndeksteki yollar (ana + ikon): kullanılmayan dosyaları bulmak için.
const indexSrc = fs.readFileSync(path.join(REPO, 'src/ui/ref/refArtIndex.ts'), 'utf8')
const referenced = new Set([...indexSrc.matchAll(/"((?:[^"\\]|\\.)*\.(?:png|webp))"/g)].map((m) => m[1]))

const all = walk(ROOT).map((p) => path.relative(ROOT, p).split(path.sep).join('/'))
const bases = all.filter((f) => !f.endsWith('.s.webp'))
const unused = bases.filter((f) => !referenced.has(f))
const baseSet = new Set(bases.filter((f) => referenced.has(f)))
// Büyük dosyası olmayan (ya da silinecek) küçük varyantlar da artıktır.
const staleSmall = all.filter((f) => f.endsWith('.s.webp') && ![f.replace(/\.s\.webp$/, '.png'), f.replace(/\.s\.webp$/, '.webp')].some((b) => baseSet.has(b)))
if (unused.length || staleSmall.length) {
  console.log(`indekste anılmayan ${unused.length} dosya, artık küçük varyant ${staleSmall.length}${prune ? ' — siliniyor' : ' (silmek için --prune)'}`)
  if (prune) for (const f of [...unused, ...staleSmall]) fs.unlinkSync(path.join(ROOT, f))
}

let made = 0
let bytes = 0
let skipped = 0
for (const f of bases) {
  if (!referenced.has(f)) continue
  const abs = path.join(ROOT, f)
  const isPng = f.endsWith('.png')
  if (!isPng) {
    // WebP: yalnız kare olanlar (portre); 744×324 kapaklar atlanır.
    const idArgs = ['-format', '%w %h', abs + '[0]']
    const dims = (im === 'magick' ? execFileSync('magick', ['identify', ...idArgs], { encoding: 'utf8' }) : execFileSync('identify', idArgs, { encoding: 'utf8' })).trim()
    const [w, h] = dims.split(' ').map(Number)
    if (w !== h) { skipped++; continue }
  }
  const out = abs.replace(/\.(png|webp)$/, '.s.webp')
  if (!force && fs.existsSync(out)) { bytes += fs.statSync(out).size; made++; continue }
  const args = [abs, '-resize', `${SIZE}x${SIZE}`, '-define', 'webp:method=6', '-define', 'webp:alpha-quality=90', '-quality', String(QUALITY), out]
  execFileSync(im, args)
  bytes += fs.statSync(out).size
  made++
}
console.log(`küçük varyant: ${made} dosya, ${(bytes / 1e6).toFixed(2)} MB (ortalama ${(bytes / Math.max(1, made) / 1024).toFixed(1)} KB); kapak atlandı: ${skipped}`)
