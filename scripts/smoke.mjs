// scripts/smoke.mjs — "gerçek oyuncu" duman testi (npm run smoke).
//
// Üretim derlemesini (dist/) gerçek bir tarayıcıda (Playwright chromium, 390×844 dokunmatik) oynar:
// onboarding → koç kartı / şerit satırlarına gerçek dokunuşlarla ~dakikalarca oyun → her alt sekme ve katman →
// yenile → durum yerinde mi. İki geçiş PARALEL koşar: Türkçe (tr-TR) ve İngilizce (en-US).
// Test kancası YOK (üretim derlemesi); oyun yalnızca dokunuşla sürülür.
//
// Kullanım:   npm run build && npm run smoke
// Ortam:      VITE_BASE        derlemenin taban yolu (CI: /oyun-yapma/, yerel varsayılan /)
//             PW_CHROMIUM      chromium yürütülebilir yolu (yoksa Playwright varsayılanı)
//             SMOKE_DIST       dist klasörü (varsayılan ./dist)
//             SMOKE_PLAY_MS    Türkçe geçişte oyun süresi (varsayılan 100000)
//             SMOKE_PLAY_MS_EN İngilizce geçişte oyun süresi (varsayılan 40000)
//             SMOKE_SHOTS      hata ekran görüntüsü klasörü (varsayılan os.tmpdir()/smoke-<zaman>)
//             SMOKE_SELFTEST   "1" ise yalnızca kısa bir turu koşar (öz-test için; iç kullanım)
// Çıkış kodu: 0 = temiz, 1 = en az bir hata (özet okunur biçimde yazılır).
//
// Kurallar (hepsi hata sayılır; istisna yalnızca aşağıdaki ALLOW listesinde, gerekçesiyle):
//   sayfa hatası · console.error · başarısız/4xx-5xx istek · ham i18n anahtarı veya `{n#…}` söz dizimi ·
//   NaN/undefined/[missing/[object/Infinity metni · görünür metinde font < 12px · 390px'i aşan yatay taşma ·
//   düğme/sekme içinde "…" ile kırpılmış metin · koç kartına üst üste 3 dokunuşta hiçbir şeyin değişmemesi ·
//   üst bardaki para/gelir okunamıyorsa · adım zaman aşımı / takılma.

import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.resolve(process.env.SMOKE_DIST || path.join(ROOT, 'dist'))
let BASE = process.env.VITE_BASE || '/'
if (!BASE.startsWith('/')) BASE = '/' + BASE
if (!BASE.endsWith('/')) BASE += '/'
const SELFTEST = process.env.SMOKE_SELFTEST === '1'
const PLAY_MS_TR = Number(process.env.SMOKE_PLAY_MS || (SELFTEST ? 20000 : 100000))
const PLAY_MS_EN = Number(process.env.SMOKE_PLAY_MS_EN || (SELFTEST ? 10000 : 40000))
const SHOTS = process.env.SMOKE_SHOTS || path.join(os.tmpdir(), `smoke-${Date.now()}`)
const VIEW = { width: 390, height: 844 }
const MIN_FONT_PX = 12
const T0 = Date.now()

// ───────────────────────────────────────────────────────────────────────────────────────────────
// İSTİSNA LİSTESİ. Sessizce gevşetme YOK: her giriş bilinçli, gerekçeli ve sonraki sürümde düzeltilecek.
// kind: sorun türü; re: mesajla eşleşen düzenli ifade; why: neden izinli (rapora da yazılır).
// ───────────────────────────────────────────────────────────────────────────────────────────────
const ALLOW = [
  // GERÇEK OYUN HATASI (R1'de oyun koduna dokunulmaz; sonraki sürümde düzeltilip bu giriş SİLİNECEK):
  // Yeni oyuncuda Kariyer sekmesi → "Günlük Aksiyonlar" başlığındaki "🏢 İlk firma: 0/3 hamle · her hamle günde bir sayılır"
  // chip'i (span.ref-cj-chip) 390px ekranda sağ kenara taşıyor (TR 397px, EN 410px; sağdan kırpılıyor).
  // Kaynak: src/ui/ref/RefCareerPage.ts:490 (chip) + src/ui/ref/pages/career.css:511 (.ref-cj-chip). İlk firma alınınca kaybolur.
  { kind: 'h-overflow', re: /^span\.ref-cj-chip /, why: 'Kariyer: ilk-firma chip\'i 390px\'te taşıyor (RefCareerPage.ts:490, career.css:511) — sonraki sürümde düzelt' },
]

// ───────────────────────────────────────────────────────────────────────────────────────────────
// Sorun toplayıcı
// ───────────────────────────────────────────────────────────────────────────────────────────────
const issues = new Map() // anahtar → { kind, msg, where, count, shot }
const allowedHits = new Map()
const notes = []
const viewsSeen = new Set()
let shotCount = 0
const log = (...a) => console.log(`[${((Date.now() - T0) / 1000).toFixed(0).padStart(3)}s]`, ...a)

function allowedBy(kind, msg) {
  return ALLOW.find((a) => a.kind === kind && a.re.test(msg))
}

/** Sorun kaydı; aynı (tür+mesaj) tekrar sayılır, ilk görülüşte ekran görüntüsü alınır. */
async function report(ctx, kind, msg, page) {
  msg = String(msg).replace(/\s+/g, ' ').slice(0, 300)
  const al = allowedBy(kind, msg)
  if (al) {
    const k = `${kind}|${al.why}`
    allowedHits.set(k, (allowedHits.get(k) || 0) + 1)
    return
  }
  const key = `${kind}|${msg}`
  const hit = issues.get(key)
  if (hit) { hit.count++; return }
  const rec = { kind, msg, where: ctx, count: 1, shot: null }
  issues.set(key, rec)
  log(`SORUN [${kind}] (${ctx}) ${msg}`)
  if (page && shotCount < 14) {
    try {
      fs.mkdirSync(SHOTS, { recursive: true })
      const f = path.join(SHOTS, `${String(++shotCount).padStart(2, '0')}-${ctx.replace(/[^\w-]+/g, '_')}-${kind}.png`)
      await page.screenshot({ path: f, timeout: 5000 })
      rec.shot = f
    } catch { /* ekran görüntüsü alınamadı: sorun yine de kayıtlı */ }
  }
}

// ───────────────────────────────────────────────────────────────────────────────────────────────
// Statik sunucu (vite preview yerine: build'in taban yolunu birebir uygular, boş port bulur)
// ───────────────────────────────────────────────────────────────────────────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
  '.wav': 'audio/wav', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json', '.map': 'application/json',
}

function startServer() {
  const server = http.createServer((req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
      if (!p.startsWith(BASE)) { res.writeHead(404); res.end('outside base'); return }
      p = p.slice(BASE.length)
      if (p === '' || p.endsWith('/')) p += 'index.html'
      const file = path.join(DIST, p)
      if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('not found'); return }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' })
      fs.createReadStream(file).pipe(res)
    } catch { res.writeHead(500); res.end('err') }
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }))
  })
}

// ───────────────────────────────────────────────────────────────────────────────────────────────
// Sayfa içi denetim (tek evaluate)
// ───────────────────────────────────────────────────────────────────────────────────────────────
/* eslint-disable no-undef */
function auditInPage(opts) {
  const out = []
  const push = (kind, msg) => out.push({ kind, msg })
  const vis = (el) => {
    if (!(el instanceof Element)) return false
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) return false
    if (typeof el.checkVisibility === 'function') return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    const cs = getComputedStyle(el)
    return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'
  }
  const sel = (el) => {
    let s = el.tagName.toLowerCase()
    if (el.classList.length) s += '.' + [...el.classList].slice(0, 2).join('.')
    return s
  }
  const body = document.body
  if (!body) return out
  // Başlangıç ekranı/onboarding sırasında bazı denetimler anlamsız: yalnız üretilen metne bakılır.
  const text = body.innerText || ''

  // 1) bozuk metin
  const badWord = text.match(/\b(NaN|undefined|Infinity)\b|\[missing[^\]]*\]|\[object [A-Za-z]+\]/g)
  if (badWord) push('bad-text', `metinde "${[...new Set(badWord)].slice(0, 3).join('", "')}"`)
  const rawKey = text.match(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g)
  if (rawKey) push('raw-i18n-key', `ham anahtar: ${[...new Set(rawKey)].slice(0, 4).join(', ')}`)
  const rawPlural = text.match(/\{\w*#[^}]*\}?/g)
  if (rawPlural) push('raw-plural', `ham çoğul söz dizimi: ${[...new Set(rawPlural)].slice(0, 3).join(' | ')}`)
  const rawParam = text.match(/\{[A-Za-z_]\w*\}/g)
  if (rawParam) push('raw-param', `doldurulmamış {parametre}: ${[...new Set(rawParam)].slice(0, 4).join(', ')}`)

  // 2) font < 12px (yalnız görünür metin düğümleri)
  const small = new Map()
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = (n.nodeValue || '').trim()
    if (!t) continue
    const el = n.parentElement
    if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) continue
    if (!vis(el)) continue
    const fs = parseFloat(getComputedStyle(el).fontSize)
    if (fs < opts.minFont) {
      const k = `${sel(el)} ${fs}px`
      if (!small.has(k)) small.set(k, t.slice(0, 24))
    }
  }
  for (const [k, t] of [...small].slice(0, 12)) push('small-font', `${k} "${t}"`)

  // 3) yatay taşma
  const sw = Math.max(document.documentElement.scrollWidth, body.scrollWidth)
  if (sw > opts.width + 0.5) push('h-overflow', `sayfa genişliği ${sw}px > ${opts.width}px`)
  const wide = new Map()
  for (const el of body.querySelectorAll('*')) {
    if (el.closest('.onboarding-overlay') && !document.querySelector('.onboarding-overlay')) continue
    const r = el.getBoundingClientRect()
    if (r.right <= opts.width + 1.5 || r.width < 1) continue
    if (!vis(el)) continue
    // yatay kaydırılabilir bir atanın içindeyse (sekme şeridi, kaydırmalı liste) taşma meşru
    let scrolled = false
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a)
      if (/(auto|scroll)/.test(cs.overflowX) && a.getBoundingClientRect().right <= opts.width + 1.5) { scrolled = true; break }
    }
    if (scrolled) continue
    // yalnızca içerik taşıyan (metin/img/button) öğeler: dekoratif/soyut kapsayıcılar gürültü yapar
    if (!el.matches('button,a,img,svg,input,[role=button],[role=tab]') && !Array.from(el.childNodes).some((c) => c.nodeType === 3 && c.nodeValue.trim())) continue
    const k = sel(el)
    if (!wide.has(k)) wide.set(k, `sağ kenar ${Math.round(r.right)}px`)
  }
  for (const [k, v] of [...wide].slice(0, 8)) push('h-overflow', `${k} ${v}`)

  // 4) düğme/sekme içinde "…" ile kırpılmış metin
  const clipped = new Map()
  for (const el of body.querySelectorAll('button *, button, [role=tab], [role=tab] *, .ref-main-tab *, .ref-nav-btn *')) {
    if (!vis(el)) continue
    const cs = getComputedStyle(el)
    if (cs.textOverflow !== 'ellipsis' && !(cs.webkitLineClamp && cs.webkitLineClamp !== 'none')) continue
    const hOver = el.scrollWidth > el.clientWidth + 1 && cs.textOverflow === 'ellipsis'
    const vOver = cs.webkitLineClamp && cs.webkitLineClamp !== 'none' && el.scrollHeight > el.clientHeight + 1
    if (hOver || vOver) {
      const k = sel(el)
      if (!clipped.has(k)) clipped.set(k, (el.innerText || el.textContent || '').trim().slice(0, 28))
    }
  }
  for (const [k, t] of [...clipped].slice(0, 8)) push('ellipsis-clip', `${k} "${t}"`)

  // 5) üst çubuk para/gelir ayrıştırılabilir mi (oyun ekranı varsa)
  const val = document.querySelector('.ref-hdr-cash__val')
  if (val && vis(val)) {
    const t = (val.textContent || '').trim()
    if (!/^-?[^\d\s-]{0,3}\s?-?\d[\d.,]*\s?[A-Za-z]{0,2}$/.test(t)) push('header-money', `para okunamıyor: "${t}"`)
    const inc = document.querySelector('.ref-hdr-cash__inc')
    const it = (inc?.textContent || '').trim()
    if (it && !/^[+\-−]?\s?-?[^\d\s]{0,3}\s?-?\d[\d.,]*\s?[A-Za-z]{0,2}\s?\/\s?\S+$/.test(it)) push('header-money', `gelir okunamıyor: "${it}"`)
    if (!it) push('header-money', 'gelir alanı boş')
  }
  return out
}
/* eslint-enable no-undef */

// ───────────────────────────────────────────────────────────────────────────────────────────────
// Para metni → sayı (₺1.1K, ₺2,5 Mn, -₺300 …)
// ───────────────────────────────────────────────────────────────────────────────────────────────
function parseMoney(t) {
  const m = String(t || '').replace(/ /g, ' ').match(/(-?)\s?[^\d\s-]{0,3}\s?(-?)(\d[\d.,]*)\s?([A-Za-z]{0,2})/)
  if (!m) return NaN
  let s = m[3]
  // "1.234" (binlik) ile "1.5" (ondalık) ayrımı: son ayraçtan sonra tam 3 hane + sonek yoksa binlik say
  if (/^\d{1,3}([.,]\d{3})+$/.test(s) && !m[4]) s = s.replace(/[.,]/g, '')
  else s = s.replace(',', '.')
  const mult = { '': 1, K: 1e3, M: 1e6, B: 1e9, T: 1e12, Mn: 1e6, Mr: 1e9 }[m[4]] ?? 1e15
  const v = parseFloat(s) * mult
  return (m[1] || m[2]) ? -v : v
}

// ───────────────────────────────────────────────────────────────────────────────────────────────
// Oyuncu (bir geçiş = bir bağlam)
// ───────────────────────────────────────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

class Player {
  constructor(browser, port, { name, locale, lang, playMs }) {
    this.browser = browser
    this.port = port
    this.name = name
    this.locale = locale
    this.lang = lang
    this.playMs = playMs
    this.url = `http://127.0.0.1:${port}${BASE}`
    this.external = new Set()
    this.tapFails = new Map()
    this.coachNoop = 0
    this.coachTaps = 0
    this.stats = { taps: 0, buys: 0, hires: 0, views: 0, audits: 0, dialogs: 0, coachChanged: 0 }
  }

  rep(kind, msg) { return report(`${this.name}${this.view ? ':' + this.view : ''}`, kind, msg, this.page) }

  async open() {
    this.ctx = await this.browser.newContext({
      viewport: VIEW, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: this.locale,
      timezoneId: 'Europe/Istanbul', serviceWorkers: 'block',
    })
    const origin = `http://127.0.0.1:${this.port}`
    // Dış ağ (reklam/analitik/font CDN) kesilir: test ağdan bağımsız ve deterministik olur; ana kaynaklar etkilenmez.
    await this.ctx.route('**/*', (route) => {
      const u = route.request().url()
      if (u.startsWith(origin) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue()
      this.external.add(new URL(u).host)
      return route.abort('blockedbyclient')
    })
    const page = (this.page = await this.ctx.newPage())
    page.setDefaultTimeout(4000)
    page.on('pageerror', (e) => this.rep('page-error', e.stack ? e.stack.split('\n').slice(0, 2).join(' ') : e.message))
    page.on('console', (m) => {
      if (m.type() !== 'error') return
      const loc = m.location()?.url || ''
      if (loc && !loc.startsWith(origin) && !loc.startsWith('data:')) return // engellenen dış kaynak gürültüsü
      this.rep('console-error', m.text())
    })
    page.on('requestfailed', (r) => {
      const u = r.url()
      if (!u.startsWith(origin)) return
      const err = r.failure()?.errorText || ''
      if (/ERR_ABORTED/.test(err)) return // sayfa/medya iptali (gezinti, lazy img) hata değil
      this.rep('request-failed', `${u.replace(origin, '')} ${err}`)
    })
    page.on('response', (r) => {
      const u = r.url()
      if (u.startsWith(origin) && r.status() >= 400) this.rep('http-error', `${r.status()} ${u.replace(origin, '')}`)
    })
    page.on('dialog', (d) => { this.stats.dialogs++; notes.push(`${this.name}: ${d.type()} penceresi kapatıldı: "${d.message().slice(0, 60)}"`); d.dismiss().catch(() => {}) })
    page.on('crash', () => this.rep('page-crash', 'sayfa çöktü'))
  }

  async close() { try { await this.ctx.close() } catch { /* */ } }

  // ── temel yardımcılar ────────────────────────────────────────────────
  async vis(selector) {
    const loc = this.page.locator(selector)
    const n = await loc.count().catch(() => 0)
    for (let i = 0; i < n; i++) {
      const l = loc.nth(i)
      if (await l.isVisible().catch(() => false)) return l
    }
    return null
  }

  /** Gerçek dokunuş. Başarısızsa (örtülü hedef/zaman aşımı) sayılır; false döner, asla beklemede kalmaz. */
  async tap(locator, label) {
    try {
      await locator.tap({ timeout: 3000 })
      this.stats.taps++
      this.tapFails.delete(label)
      return true
    } catch (e) {
      const n = (this.tapFails.get(label) || 0) + 1
      this.tapFails.set(label, n)
      notes.push(`${this.name}: dokunulamadı (${label}) #${n}: ${String(e.message).split('\n')[0].slice(0, 90)}`)
      if (process.env.SMOKE_DEBUG) {
        fs.mkdirSync(SHOTS, { recursive: true })
        await this.page.screenshot({ path: path.join(SHOTS, `tapfail-${label.replace(/\W+/g, '_')}-${n}.png`) }).catch(() => {})
        log('tapfail', label, String(e.message).slice(0, 400))
      }
      if (n >= 6) await this.rep('stuck-tap', `"${label}" öğesine ${n} kez üst üste dokunulamadı (örtülü/yok)`)
      return false
    }
  }

  async tapSel(selector, label) {
    const l = await this.vis(selector)
    if (!l) return false
    return this.tap(l, label || selector)
  }

  /** Açık katmanları (karar kartı, ödül, sheet, ayrıntı/profil/ayar sayfası) kapatır. Sınırlı döngü. */
  async closeOverlays() {
    for (let k = 0; k < 8; k++) {
      const st = await this.page.evaluate(() => {
        const v = (s) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length > 0 && e.getBoundingClientRect().width > 0)
        return {
          onb: v('.onboarding-overlay'),
          decision: v('.ref-decision-overlay'),
          reward: v('.ref-reward-overlay'),
          confirm: v('.ref-confirm-sheet'),
          sheet: v('.ref-trade-overlay, .ref-reset-modal-overlay, .ref-ach-detail-scrim, .ref-tabconflict'),
          page: v('.ref-shell.ref-detail, .ref-back-btn, .ref-detail-back, .ref-settings-page'),
        }
      }).catch(() => ({}))
      if (st.onb) return
      if (!st.decision && !st.reward && !st.sheet && !st.confirm && !st.page) return
      if (st.decision) {
        await sleep(1150) // karar kartında 1 sn giriş kilidi var
        const opts = this.page.locator('.ref-decision-overlay .ref-decision-opt')
        const n = await opts.count().catch(() => 0)
        if (n) await this.tap(opts.nth(n - 1), 'decision-opt')
        await sleep(500)
        continue
      }
      if (st.reward) {
        if (!(await this.tapSel('.ref-reward-primary', 'reward-primary'))) await this.tapSel('.ref-reward-close', 'reward-close')
        await sleep(450)
        continue
      }
      // sheet / sayfa katmanı: Escape (sheet'ler dinler), sonra görünür kapatma/geri düğmeleri
      await this.page.keyboard.press('Escape').catch(() => {})
      await sleep(250)
      for (const s of ['[data-cf-cancel]', '.ref-trade-close', '[data-close]', '.ref-detail-back', '.ref-back-btn']) {
        if (await this.tapSel(s, 'close:' + s)) { await sleep(400); break }
      }
    }
  }

  async activeTabIndex() {
    return this.page.evaluate(() => [...document.querySelectorAll('.ref-bottom-nav .ref-nav-btn')].findIndex((b) => b.classList.contains('active'))).catch(() => -1)
  }

  async gotoTab(i) {
    await this.closeOverlays()
    const btn = this.page.locator('.ref-bottom-nav .ref-nav-btn').nth(i)
    if ((await this.activeTabIndex()) !== i) {
      await this.tap(btn, `nav-${i}`)
      await sleep(700)
      await this.closeOverlays()
    }
  }

  /** Görünümü denetle (tüm kurallar). */
  async audit(view, keep = false) {
    view = (this.vp || '') + view
    this.view = view
    this.stats.views++; viewsSeen.add(view.replace(/[:/].*$/, ''))
    if (!keep) await this.closeOverlays()
    let res = []
    try { res = await this.page.evaluate(auditInPage, { minFont: MIN_FONT_PX, width: VIEW.width }) } catch (e) { await this.rep('audit-error', e.message.split('\n')[0]) }
    this.stats.audits++
    for (const r of res) await this.rep(r.kind, r.msg)
  }

  // ── onboarding ──────────────────────────────────────────────────────
  async onboarding() {
    const p = this.page
    await p.goto(this.url, { waitUntil: 'domcontentloaded', timeout: 20000 })
    await p.waitForSelector('.onboarding-overlay, .ref-shell', { timeout: 20000 })
    this.view = 'onboarding'
    if (!(await p.$('.onboarding-overlay'))) return
    // 1) dil adımı: istenen dili seç (aktif dil adımı kendi metniyle değişir)
    await this.audit('ob-lang')
    if (this.lang !== 'tr') {
      const l = p.locator('.onboarding-lang-btn', { hasText: /English/ }).first()
      if (this.lang === 'en') await this.tap(l, 'ob-lang-en')
      await sleep(600)
    }
    // 2) ileri → ülke → karakter; hızlı başlangıç → zorluk → Başla
    for (let i = 0; i < 12; i++) {
      if (!(await p.$('.onboarding-overlay'))) break
      if (i === 1) await this.audit('ob-step2')
      const start = await this.vis('.onboarding-start-btn')
      if (start) { await this.audit('ob-difficulty'); await this.tap(start, 'ob-start'); await sleep(900); continue }
      const quick = await this.vis('.onboarding-quick-btn')
      if (quick) { await this.audit('ob-name'); await this.tap(quick, 'ob-quick'); await sleep(500); continue }
      const next = await this.vis('.onboarding-next-btn')
      if (next) { await this.tap(next, 'ob-next'); await sleep(500); continue }
      await sleep(500)
    }
    if (await p.$('.onboarding-overlay')) await this.rep('onboarding-stuck', 'onboarding tamamlanamadı (12 adım sonra hâlâ açık)')
    await p.waitForSelector('.ref-shell', { timeout: 15000 }).catch(() => this.rep('boot-failed', 'oyun kabuğu (.ref-shell) açılmadı'))
    await sleep(1500)
  }

  // ── oyun ────────────────────────────────────────────────────────────
  /** Koç kartı/şerit için anlık parmak izi: dokunuş "bir şey değiştirdi mi" sorusunun cevabı. */
  async fingerprint() {
    return this.page.evaluate(() => {
      const t = (s) => document.querySelector(s)?.innerText?.replace(/\s+/g, ' ').trim() || ''
      const toasts = [...document.querySelectorAll('.ref-toast')].filter((e) => e.getClientRects().length).map((e) => e.innerText.replace(/\s+/g, ' ')).join('|')
      return JSON.stringify({
        tab: [...document.querySelectorAll('.ref-bottom-nav .ref-nav-btn')].findIndex((b) => b.classList.contains('active')),
        title: t('.ref-dash-today__title') || t('[data-f=today-title]'),
        desc: t('.ref-dash-today__desc') || t('[data-f=today-desc]'),
        cta: t('.ref-dash-today__cta'),
        next: t('.ref-dash-today__next'),
        badges: [...document.querySelectorAll('.ref-nav-btn__badge')].map((b) => b.textContent).join(','),
        layers: !!document.querySelector('.ref-decision-overlay, .ref-reward-overlay, .ref-trade-overlay, .ref-shell.ref-detail'),
        toasts,
        done: t('.ref-dash-today'),
      })
    }).catch(() => '')
  }

  async cash() {
    const t = await this.page.locator('.ref-hdr-cash__val').first().textContent({ timeout: 1500 }).catch(() => '')
    return parseMoney(t)
  }

  async coachTap() {
    const cta = await this.vis('.ref-dash-today__cta')
    if (!cta) return null
    const before = await this.fingerprint()
    const cash0 = await this.cash()
    if (!(await this.tap(cta, 'coach-cta'))) return false
    await sleep(900)
    const after = await this.fingerprint()
    const cash1 = await this.cash()
    // nakit sıçraması (koç ödül alırsa) da "değişti" sayılır; pasif gelir payı için 25 TL marj
    const jumped = Number.isFinite(cash0) && Number.isFinite(cash1) && Math.abs(cash1 - cash0) > Math.max(25, Math.abs(cash0) * 0.02)
    const changed = before !== after || jumped
    this.coachTaps++
    if (changed) { this.coachNoop = 0; this.stats.coachChanged++ } else {
      this.coachNoop++
      notes.push(`${this.name}: koç kartı dokunuşu bir şey değiştirmedi (#${this.coachNoop})`)
      if (this.coachNoop >= 3) {
        await this.rep('coach-noop', `koç kartına üst üste ${this.coachNoop} dokunuş hiçbir şeyi değiştirmedi ("${(JSON.parse(after || '{}').cta) || '?'}")`)
        this.coachNoop = 0
      }
    }
    return changed
  }

  /** Şerit ("Yapılacaklar") satırı: koç kartı yoksa sıradaki satıra dokun. */
  async stripTap(i) {
    const rows = this.page.locator('.v4-att__row .v4-att__go')
    const n = await rows.count().catch(() => 0)
    if (!n) return false
    const l = rows.nth(i % n)
    if (!(await l.isVisible().catch(() => false))) return false
    return this.tap(l, 'strip-go')
  }

  /** Firmalar sekmesi: alınabilir ilk firmayı al (onay sheet'i dahil). */
  /** Firmalar sekmesinde ilk alt sekmeye (Normal Firmalar) dön: tur sonunda son alt sekme açık kalır. */
  async firmsMainTab() {
    const b = this.page.locator('.ref-main-tabs .ref-main-tab:visible').first()
    if (!(await b.count().catch(() => 0))) return
    if (!(await b.evaluate((e) => e.classList.contains('active')).catch(() => true))) { await this.tap(b, 'firms-main-tab'); await sleep(500) }
  }

  async tryBuy() {
    await this.gotoTab(2); await this.firmsMainTab()
    const b = await this.vis('.ref-prod-btn[data-act="buy"]:not([disabled])')
    if (!b) return false
    this.view = 'firms-buy'
    if (!(await this.tap(b, 'buy-firm'))) return false
    await sleep(500)
    // onay sheet'i açıldıysa onayla
    const ok = await this.vis('[data-cf-ok], .ref-trade-confirm:not(.sell):not([disabled])')
    if (ok) { await this.tap(ok, 'buy-confirm'); await sleep(600) }
    this.stats.buys++
    await this.closeOverlays()
    return true
  }

  /** Menajer sheet'i: işe alınabilir ilk menajeri al (para yetiyorsa). */
  async tryHire() {
    await this.gotoTab(2)
    const m = await this.vis('.ref-firms-sum__mgr')
    if (!m) return false
    if (!(await this.tap(m, 'managers-open'))) return false
    await sleep(700)
    if (process.env.SMOKE_DEBUG) { fs.mkdirSync(SHOTS, { recursive: true }); await this.page.screenshot({ path: path.join(SHOTS, 'mgr-' + Date.now() + '.png') }).catch(() => {}); log('MGR', await this.page.evaluate(() => [...document.querySelectorAll('.mgr2-sheet button')].map((b) => b.className + '|' + b.getAttribute('data-act') + '|' + b.disabled + '|' + b.innerText.slice(0, 20)).join(' ;; ')).catch(() => '?')) }
    this.view = 'managers'
    let hired = false
    const as = await this.vis('.mgr2-btn.primary[data-act="assign"]:not([disabled])')
    if (as) {
      await this.audit('managers-sheet', true)
      if (await this.tap(as, 'mgr-assign')) {
        await sleep(600)
        const ok = await this.vis('.mgr2-btn.primary:not([disabled]), [data-act="confirm"]:not([disabled])')
        if (ok) { await this.tap(ok, 'mgr-confirm'); await sleep(700); this.stats.hires++; hired = true }
      }
    }
    await this.closeOverlays()
    return hired
  }

  async play(ms) {
    const end = Date.now() + ms
    let i = 0
    log(`${this.name}: oyun başlıyor (${Math.round(ms / 1000)} sn)`)
    while (Date.now() < end) {
      i++
      await this.gotoTab(0)
      const r = await this.coachTap()
      if (r === null) { if (!(await this.stripTap(i))) await sleep(1500); else await sleep(700) }
      // koç bizi başka bir sekmeye götürdüyse orada işe yarar bir şey yap
      const tab = await this.activeTabIndex()
      if (tab === 2) { await this.tryBuy() } else if (tab > 0) { await this.audit(`coach-tab${tab}`) }
      if (i % 3 === 0) await this.tryBuy()
      if (i % 5 === 0) await this.tryHire()
      if (i % 4 === 0) await this.audit('home-play')
      await this.closeOverlays()
    }
    // son bir kez: firma + menajer fırsatı
    await this.tryBuy(); await this.tryHire()
  }

  // ── tur ─────────────────────────────────────────────────────────────
  async subTabs() {
    return this.page.evaluate(() => [...document.querySelectorAll('.ref-main-tabs .ref-main-tab')]
      .map((b, idx) => ({ idx, visible: b.getClientRects().length > 0 && b.getBoundingClientRect().width > 0, label: b.innerText.replace(/\s+/g, ' ').trim() }))
      .filter((x) => x.visible)).catch(() => [])
  }

  async tour() {
    log(`${this.name}: tur başlıyor`)
    const names = ['home', 'career', 'firms', 'market', 'empire', 'life']
    for (let t = 0; t < names.length; t++) {
      await this.gotoTab(t)
      await this.audit(`tab-${names[t]}`)
      const subs = await this.subTabs()
      for (let s = 0; s < subs.length; s++) {
        await this.closeOverlays()
        const btn = this.page.locator('.ref-main-tabs .ref-main-tab').nth(subs[s].idx)
        if (!(await btn.isVisible().catch(() => false))) continue
        await this.tap(btn, `sub-${names[t]}-${s}`)
        await sleep(600)
        await this.audit(`tab-${names[t]}/${s}:${subs[s].label.slice(0, 18)}`)
      }
      // sayfayı sonuna kadar kaydır: alttaki yavaş/tembel içerik de denetlenir
      await this.page.evaluate(() => { const b = document.querySelector('.ref-body'); if (b) b.scrollTop = b.scrollHeight }).catch(() => {})
      await sleep(250)
      await this.audit(`tab-${names[t]}-bottom`)
      await this.page.evaluate(() => { const b = document.querySelector('.ref-body'); if (b) b.scrollTop = 0 }).catch(() => {})
    }
    // Firma ayrıntısı (firmalar sekmesindeki ilk kartın "Ayrıntılar")
    await this.gotoTab(2); await this.firmsMainTab()
    {
      const sec = (await this.vis('.ref-prod-card[data-bucket="owned"] .ref-prod-sec')) || (await this.vis('.ref-prod-sec'))
      if (!sec && process.env.SMOKE_DEBUG) log('NOSEC', await this.page.evaluate(() => document.querySelector('.ref-body')?.className + ' :: ' + [...document.querySelectorAll('.ref-prod-sec')].map((e) => e.getClientRects().length + '/' + e.hidden + '/' + e.className).join(';')))
      if (sec && (await this.tap(sec, 'firm-expand'))) {
        await sleep(700); await this.audit('firm-expanded', true)
        if (await this.tapSel('[data-open-detail]', 'firm-detail')) { await sleep(900); await this.audit('firm-detail', true) }
        await this.closeOverlays()
      }
    }
    // Menajer sheet'i
    if (await this.tapSel('.ref-firms-sum__mgr', 'managers')) { await sleep(800); await this.audit('managers-sheet', true); await this.closeOverlays() }
    // Başarılar, Bildirimler, Profil, Ayarlar
    await this.gotoTab(0)
    if (await this.tapSel('.ref-hdr-btn[data-hdr="ach"]', 'hdr-ach')) { await sleep(900); await this.audit('achievements', true); await this.closeOverlays() }
    if (await this.tapSel('.ref-hdr-btn[data-hdr="notifs"]', 'hdr-notifs')) {
      await sleep(900); await this.audit('notifications', true)
      for (const s of await this.subTabs()) { // bildirim sayfasında da sekmeler olabilir
        const b = this.page.locator('.ref-main-tabs .ref-main-tab').nth(s.idx)
        if (await b.isVisible().catch(() => false)) { await this.tap(b, 'notif-sub'); await sleep(500); await this.audit(`notifications/${s.label.slice(0, 14)}`, true) }
      }
      await this.closeOverlays()
    }
    if (await this.tapSel('.ref-header__left', 'hdr-profile')) {
      await sleep(900); await this.audit('profile', true)
      if (await this.tapSel('.ref-profile-settings-btn', 'profile-settings')) { await sleep(900); await this.audit('settings', true) }
      await this.closeOverlays()
    }
  }

  async persistence() {
    log(`${this.name}: yenileme denetimi`)
    await this.closeOverlays()
    await this.gotoTab(0)
    const snap = async () => this.page.evaluate(() => ({
      name: document.querySelector('.ref-header__name')?.textContent?.trim() || '',
      firms: document.querySelector('.ref-dash-hero__chip--firms')?.textContent?.trim() || '',
      cash: document.querySelector('.ref-hdr-cash__val')?.textContent?.trim() || '',
    }))
    await sleep(2500) // otomatik kayıt payı
    const before = await snap()
    await this.page.reload({ waitUntil: 'domcontentloaded' })
    await this.page.waitForSelector('.onboarding-overlay, .ref-shell', { timeout: 20000 }).catch(() => {})
    this.view = 'reload'
    if (await this.page.$('.onboarding-overlay')) { await this.rep('state-lost', 'yenilemeden sonra onboarding yeniden açıldı: kayıt yok'); return }
    await sleep(2000)
    await this.closeOverlays()
    const after = await snap()
    const num = (s) => Number((s.match(/\d+/) || [0])[0])
    if (!after.name || after.name !== before.name) await this.rep('state-lost', `oyuncu adı değişti: "${before.name}" → "${after.name}"`)
    if (num(after.firms) < num(before.firms)) await this.rep('state-lost', `firma sayısı geriledi: "${before.firms}" → "${after.firms}"`)
    const c = parseMoney(after.cash)
    if (!Number.isFinite(c)) await this.rep('header-money', `yenileme sonrası para okunamıyor: "${after.cash}"`)
    await this.audit('after-reload')
    log(`${this.name}: yenileme tamam (önce ${JSON.stringify(before)} → sonra ${JSON.stringify(after)})`)
  }

  async run() {
    try {
      await this.open()
      await this.onboarding()
      await this.audit('home-start')
      // yeni oyuncu hâli: kilitli/boş durumlar yalnızca oyunun başında görünür (bunlar canlı hatalara sahne olur)
      this.vp = 'new-'; await this.tour(); this.vp = ''
      await this.play(this.playMs)
      await this.tour()
      await this.persistence()
      log(`${this.name}: bitti`, JSON.stringify(this.stats))
    } catch (e) {
      await this.rep('smoke-crash', `${this.name} geçişi beklenmedik şekilde düştü: ${e.message.split('\n')[0]}`)
    } finally {
      await this.close()
    }
  }
}

// ───────────────────────────────────────────────────────────────────────────────────────────────
// Ana akış
// ───────────────────────────────────────────────────────────────────────────────────────────────
async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    console.error(`dist/index.html yok (${DIST}). Önce: npm run build`)
    process.exit(2)
  }
  const { server, port } = await startServer()
  log(`statik sunucu: http://127.0.0.1:${port}${BASE}  (dist: ${DIST})`)
  const launch = { headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] }
  if (process.env.PW_CHROMIUM) launch.executablePath = process.env.PW_CHROMIUM
  let browser
  const hardStop = setTimeout(() => { console.error('SMOKE ZAMAN AŞIMI (6 dk): takılma'); summarize(true); process.exit(1) }, 6 * 60 * 1000)
  try {
    browser = await chromium.launch(launch)
    const passes = [new Player(browser, port, { name: 'TR', locale: 'tr-TR', lang: 'tr', playMs: PLAY_MS_TR })]
    if (!SELFTEST || process.env.SMOKE_EN === '1') passes.push(new Player(browser, port, { name: 'EN', locale: 'en-US', lang: 'en', playMs: PLAY_MS_EN }))
    await Promise.all(passes.map((p) => p.run()))
    const ext = new Set(); passes.forEach((p) => p.external.forEach((h) => ext.add(h)))
    if (ext.size) notes.push(`engellenen dış ana makineler: ${[...ext].join(', ')}`)
    const agg = {}; passes.forEach((p) => { for (const [k, v] of Object.entries(p.stats)) agg[k] = (agg[k] || 0) + v })
    notes.push(`kapsam: ${JSON.stringify(agg)}`)
  } catch (e) {
    await report('main', 'smoke-crash', e.stack || e.message, null)
  } finally {
    clearTimeout(hardStop)
    try { await browser?.close() } catch { /* */ }
    server.close()
  }
  summarize(false)
}

function summarize() {
  const secs = ((Date.now() - T0) / 1000).toFixed(0)
  console.log('\n══════════════ SMOKE ÖZETİ ══════════════')
  for (const n of notes.filter((n) => /^(kapsam|engellenen)/.test(n))) console.log('  ' + n)
  console.log('  görünümler: ' + [...viewsSeen].join(', '))
  const warn = notes.filter((n) => /dokunulamadı|koç kartı dokunuşu|penceresi/.test(n))
  if (warn.length) console.log(`  uyarı: ${warn.length} (ilk 5): ${warn.slice(0, 5).join(' || ')}`)
  for (const [k, c] of allowedHits) console.log(`  istisna kullanıldı x${c}: ${k}`)
  if (!issues.size) {
    console.log(`SMOKE YEŞİL (${secs} sn)`)
    process.exitCode = 0
    return
  }
  console.log(`SMOKE BAŞARISIZ: ${issues.size} farklı sorun (${secs} sn)`)
  for (const r of issues.values()) console.log(` ✗ [${r.kind}] (${r.where}) ${r.msg}${r.count > 1 ? `  ×${r.count}` : ''}${r.shot ? `\n     ekran: ${r.shot}` : ''}`)
  if (fs.existsSync(SHOTS)) console.log(`Ekran görüntüleri: ${SHOTS}`)
  process.exitCode = 1
}

main().catch((e) => { console.error('smoke çöktü:', e); process.exit(1) })
