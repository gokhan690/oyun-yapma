/**
 * Çeviriler: keys.ts içindeki her anahtar 10 dilin hepsinde var ve boş değil;
 * her `{n#one=…|other=…}` çoğul kalıbı n = 0,1,2,5,21 için ham sözdizimi kalmadan çözülür.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { i18n, fmt } from '../../src/i18n'
import type { LangCode } from '../../src/i18n'

const LANGS: LangCode[] = ['tr', 'en', 'zh', 'es', 'ru', 'pt', 'ja', 'ar', 'de', 'fr']

/** keys.ts arayüzündeki anahtar adları (tür düzeyinde — çalışma zamanında yoktur, kaynak metinden okunur). */
function keyNames(): string[] {
  const src = readFileSync(fileURLToPath(new URL('../../src/i18n/keys.ts', import.meta.url)), 'utf8')
  const body = src.slice(src.indexOf('export interface Translations'))
  const out: string[] = []
  for (const m of body.matchAll(/^\s{2}([A-Za-z0-9_]+)\??:\s*string\b/gm)) out.push(m[1]!)
  return out
}

const KEYS = keyNames()

describe('i18n anahtarları', () => {
  it('keys.ts anahtar listesi çıkarıldı (kaynak okuma sağlam)', () => {
    expect(KEYS.length).toBeGreaterThan(2000)
    expect(new Set(KEYS).size).toBe(KEYS.length) // yinelenen anahtar yok
  })

  for (const lang of LANGS) {
    it(`${lang}: her anahtar var ve boş değil`, async () => {
      await i18n.setLang(lang)
      const dict = (i18n as unknown as { dict: Record<string, unknown> }).dict
      const missing: string[] = []
      const empty: string[] = []
      for (const k of KEYS) {
        const v = dict[k]
        if (v === undefined) missing.push(k)
        // *_anchor anahtarları bilerek boştur (betik bağlama noktaları).
        else if (typeof v !== 'string' || (v.trim() === '' && !k.endsWith('_anchor'))) empty.push(k)
      }
      expect(missing.slice(0, 15), `${lang}: ${missing.length} eksik anahtar`).toEqual([])
      expect(empty.slice(0, 15), `${lang}: ${empty.length} boş değer`).toEqual([])
    })

    it(`${lang}: yerel dosyada keys.ts'te olmayan fazlalık anahtar yok`, async () => {
      await i18n.setLang(lang)
      const dict = (i18n as unknown as { dict: Record<string, unknown> }).dict
      const known = new Set(KEYS)
      const extra = Object.keys(dict).filter((k) => !known.has(k))
      expect(extra.slice(0, 15), `${lang}: ${extra.length} fazlalık anahtar`).toEqual([])
    })
  }
})

describe('çoğul kalıpları', () => {
  const NS = [0, 1, 2, 5, 21]
  for (const lang of LANGS) {
    it(`${lang}: her {n#one=…} kalıbı n=0,1,2,5,21 için ham sözdizimi bırakmadan çözülür`, async () => {
      await i18n.setLang(lang)
      const dict = (i18n as unknown as { dict: Record<string, string> }).dict
      let patterns = 0
      const bad: string[] = []
      for (const key of Object.keys(dict)) {
        const raw = dict[key]
        if (typeof raw !== 'string' || !/\{[A-Za-z0-9_]+#/.test(raw)) continue
        patterns++
        const plural = [...raw.matchAll(/\{([A-Za-z0-9_]+)#/g)].map((m) => m[1]!)
        const all = new Set([...raw.matchAll(/\{([A-Za-z0-9_]+)(?:#|\})/g)].map((m) => m[1]!))
        for (const n of NS) {
          const params: Record<string, string | number> = {}
          for (const name of all) params[name] = 'X'
          for (const name of plural) params[name] = n
          const out = fmt(key as never, params)
          if (/[#|]|\{[A-Za-z0-9_]+[#}=]|\bone=|\bother=|\bfew=|\bmany=|\bzero=|\btwo=/.test(out) || out.trim() === '') bad.push(`${key} n=${n}: ${out}`)
        }
      }
      // tr/zh/ja çoğul ayrımı yapmaz (kalıp yok); diğerlerinde onlarca kalıp var.
      if (!['tr', 'zh', 'ja'].includes(lang)) expect(patterns, `${lang}: çoğul kalıbı sayısı`).toBeGreaterThan(20)
      expect(bad.slice(0, 15), `${lang}: ${bad.length} bozuk çıktı`).toEqual([])
    })
  }

  it('İngilizce: 1 tekil, 5 çoğul biçim farklı (kalıp gerçekten sayıya bakıyor)', async () => {
    await i18n.setLang('en')
    expect(fmt('skyline_more', { n: 1 })).not.toBe(fmt('skyline_more', { n: 5 }))
    expect(fmt('skyline_more', { n: 1 })).toContain('business')
    expect(fmt('skyline_more', { n: 5 })).toContain('businesses')
  })
})
