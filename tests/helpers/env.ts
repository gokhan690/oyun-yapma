/**
 * Tarayıcı global'lerinin başsız (Node) taklidi. Her test dosyasından önce otomatik yüklenir (vitest setupFiles).
 * Motor yalnızca şunlara dokunur: window.*, localStorage, navigator.language, document.documentElement,
 * matchMedia, requestAnimationFrame, performance.now, Date.now, Math.random.
 * Zamanlayıcılar (window.setTimeout/setInterval) KASITLI olarak çalışmaz: oyun içi rastgele olaylar
 * (altın olay, sürpriz yatırımcı...) testlerde kendiliğinden tetiklenmesin → belirlenimli.
 */

export class MemoryStorage implements Storage {
  private m = new Map<string, string>()
  get length(): number { return this.m.size }
  clear(): void { this.m.clear() }
  getItem(k: string): string | null { return this.m.has(k) ? (this.m.get(k) as string) : null }
  key(i: number): string | null { return [...this.m.keys()][i] ?? null }
  removeItem(k: string): void { this.m.delete(k) }
  setItem(k: string, v: string): void { this.m.set(k, String(v)) }
  /** Test yardımcısı: tüm içerik. */
  dump(): Record<string, string> { return Object.fromEntries(this.m) }
}

const store = new MemoryStorage()
const noop = (): void => {}

const win = {
  localStorage: store,
  setTimeout: (): number => 1,
  clearTimeout: noop,
  setInterval: (): number => 1,
  clearInterval: noop,
  addEventListener: noop,
  removeEventListener: noop,
  dispatchEvent: (): boolean => true,
  matchMedia: (q: string) => ({ matches: false, media: q, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop, onchange: null }),
  innerWidth: 390,
  innerHeight: 844,
  devicePixelRatio: 2,
  location: { search: '', hash: '', href: 'http://localhost/', hostname: 'localhost', protocol: 'http:' },
}

const doc = {
  documentElement: { setAttribute: noop, getAttribute: () => null, lang: 'tr', style: { setProperty: noop, getPropertyValue: () => '' }, classList: { add: noop, remove: noop, toggle: noop, contains: () => false } },
  addEventListener: noop,
  removeEventListener: noop,
  querySelector: () => null,
  querySelectorAll: () => [],
  visibilityState: 'visible',
}

function define(name: string, value: unknown): void {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
}

define('window', win)
define('document', doc)
define('localStorage', store)
define('sessionStorage', new MemoryStorage())
define('navigator', { language: 'tr-TR', languages: ['tr-TR'], userAgent: 'vitest', onLine: true })
define('matchMedia', win.matchMedia)
define('getComputedStyle', () => ({ getPropertyValue: () => '' }))
define('requestAnimationFrame', () => 1)
define('cancelAnimationFrame', noop)
define('addEventListener', noop)
define('removeEventListener', noop)
define('__TEST_ENV__', true)
