/**
 * Kayıt sistemi (src/security/SaveManager.ts): gidiş-dönüş, bozuk/kısaltılmış/yeni sürüm kod içe aktarma,
 * göç idempotansı (iki kez yükle = aynı).
 */
import { describe, it, expect } from 'vitest'
import { makeGame, giveFirms, expandCities, storage, GameState, saveAndReload } from '../helpers/game'
import { SaveManager } from '../../src/security/SaveManager'
import { NAMED_MANAGERS } from '../../src/game/NamedManagers'

const FIRMS = { stajyer: 12, berber: 12, firin: 10, otel: 8, robot: 8, kafe: 6, kripto: 5, mobil_app: 5, holding: 3 }

/** Orta/zengin bir oyun: firmalar, seviye, yükseltme, menajer, şube, şehir, kredi, IPO. */
function richGame() {
  const gm = makeGame({ money: 1e6, totalEarned: 1e12 })
  const { g } = gm
  giveFirms(g, FIRMS)
  g.money = 1e12
  for (const u of g.availableUpgrades().slice(0, 6)) g.buyUpgrade(u.id)
  g.levelUpFirm('berber'); g.levelUpFirm('berber')
  let hired = 0
  for (const m of NAMED_MANAGERS) {
    if (m.role !== 'economic' || hired >= 2) continue
    for (const f of Object.keys(FIRMS)) if (g.managerHireStatus(f, m.id).canAssign && g.assignFirmManager(f, m.id).ok) { hired++; break }
  }
  expandCities(g, 3)
  g.bankTakeLoan(g.maxAvailableLoan() / 4)
  gm.days(3)
  return gm
}

/** Zamana bağlı alanları ayıkla: gidiş-dönüşte değişmesi beklenen yalnız saat damgaları. */
function stable(g: GameState): unknown {
  const j = JSON.parse(JSON.stringify(g.toJSON())) as Record<string, unknown>
  delete j.lastSaveTime
  delete j.lastActiveAt
  // bank.lastInterestTick: tick (performance.now) ölçeğinde; her oturumda 0'dan başlar → yüklemede sıfırlanması beklenen.
  const bank = j.bank as Record<string, unknown> | undefined
  if (bank) delete bank.lastInterestTick
  // cities.tiers: yüklemede normalleştirilir (açık şehre 0 kademe yazılır); ilk gidiş-dönüşten sonra kararlıdır.
  const cities = j.cities as Record<string, unknown> | undefined
  if (cities) delete cities.tiers
  return j
}

describe('kaydet → yükle', () => {
  it('gidiş-dönüş: serialize → load → derin eşit (zaman damgaları hariç)', () => {
    const { g } = richGame()
    const before = stable(g)
    const g2 = saveAndReload(g)
    expect(stable(g2)).toEqual(before)
    // Oyun değerleri de aynı
    expect(g2.money).toBe(g.money)
    expect(g2.producers).toEqual(g.producers)
    expect(g2.baselineIncomePerDay()).toBe(g.baselineIncomePerDay())
    expect(g2.namedManagers.map((m) => m.id).sort()).toEqual(g.namedManagers.map((m) => m.id).sort())
    expect(g2.firmManagerAssignments).toEqual(g.firmManagerAssignments)
    expect(g2.cities.unlocked).toEqual(g.cities.unlocked)
  })

  it('iki kez yükle = aynı (göç/onarım idempotent)', () => {
    const { g } = richGame()
    const sm = new SaveManager()
    sm.save(g)
    const g1 = new GameState()
    expect(sm.load(g1).ok).toBe(true)
    const a = stable(g1)
    // Yüklenen oyunu yeniden kaydet → yeniden yükle
    sm.save(g1)
    const g2 = new GameState()
    expect(sm.load(g2).ok).toBe(true)
    expect(stable(g2)).toEqual(a)
    // Aynı depodan üçüncü yükleme de aynı
    const g3 = new GameState()
    sm.load(g3)
    expect(stable(g3)).toEqual(a)
  })

  it('miras kodu (export/import) gidiş-dönüş', () => {
    const { g } = richGame()
    const sm = new SaveManager()
    const code = sm.exportLegacyCode(g)
    const fresh = new GameState()
    const r = sm.importLegacyCode(fresh, code)
    expect(r).toEqual({ ok: true })
    expect(fresh.producers).toEqual(g.producers)
    expect(fresh.money).toBe(g.money)
    expect(fresh.bank.loan).toBe(g.bank.loan)
  })

  it('v9 yuvasına yazılmış eski sürüm zarfı yüklenir ve v10 olarak yeniden yazılır', () => {
    const { g } = richGame()
    const sm = new SaveManager()
    sm.save(g)
    const raw = storage().getItem('is_imparatorlugu_save_v10')!
    const env = JSON.parse(raw) as { version: number }
    env.version = 9
    storage().clear()
    storage().setItem('is_imparatorlugu_save_v9', JSON.stringify(env))
    const g2 = new GameState()
    const r = new SaveManager().load(g2)
    expect(r.ok).toBe(true)
    expect(r.source).toBe('v9_migrated')
    expect(g2.producers).toEqual(g.producers)
    expect(storage().getItem('is_imparatorlugu_save_v10')).toBeTruthy()
    // ikinci yükleme v10'dan, aynı durum
    const g3 = new GameState()
    expect(new SaveManager().load(g3).source).toBe('v10')
    expect(stable(g3)).toEqual(stable(g2))
  })

  it('boş depo: yükleme başarısız, oyun varsayılan', () => {
    storage().clear()
    const g = new GameState()
    const r = new SaveManager().load(g)
    expect(r.ok).toBe(false)
    expect(r.reason).toBe('no_valid_save')
  })

  it('bozuk v10 kaydı: yedek varsa yedekten döner', () => {
    const { g } = richGame()
    const sm = new SaveManager()
    sm.save(g)
    sm.save(g) // ikinci yazım yedeği oluşturur
    storage().setItem('is_imparatorlugu_save_v10', '{"payload":"x","checksum":"y","version":10}')
    const g2 = new GameState()
    const r = new SaveManager().load(g2)
    if (storage().getItem('is_imparatorlugu_save_v10_backup')) {
      expect(r.ok).toBe(true)
      expect(r.source).toBe('backup')
      expect(g2.producers).toEqual(g.producers)
    } else {
      expect(r.ok).toBe(false)
    }
  })
})

describe('içe aktarma: geçersiz kod durumu DEĞİŞTİRMEZ', () => {
  const sm = new SaveManager()
  function check(code: string, reasons: string[]): void {
    const { g } = richGame()
    const before = stable(g)
    const money = g.money
    const r = sm.importLegacyCode(g, code)
    expect(r.ok).toBe(false)
    expect(reasons, `neden: ${r.reason}`).toContain(r.reason)
    expect(stable(g)).toEqual(before)
    expect(g.money).toBe(money)
  }

  it('boş / boşluk', () => { check('', ['empty']); check('   \n ', ['empty']) })
  it('rastgele metin', () => { check('merhaba dünya', ['unreadable', 'invalid']) })
  it('geçerli base64 ama JSON değil', () => { check(btoa('bu json degil'), ['unreadable', 'invalid']) })
  it('geçerli JSON ama zarf değil', () => { check(btoa('{"a":1}'), ['invalid', 'unreadable']); check(btoa('[]'), ['invalid', 'unreadable']); check(btoa('null'), ['invalid', 'unreadable']) })
  it('sağlama toplamı uyuşmayan', () => {
    const { g } = richGame()
    const env = JSON.parse(atob(sm.exportLegacyCode(g))) as { checksum: string }
    env.checksum = 'deadbeef'
    check(btoa(JSON.stringify(env)), ['corrupt', 'unreadable'])
  })
  it('kısaltılmış kod (yarıda kesilmiş)', () => {
    const { g } = richGame()
    const code = sm.exportLegacyCode(g)
    check(code.slice(0, Math.floor(code.length / 2)), ['unreadable', 'invalid'])
    check(code.slice(0, 40), ['unreadable', 'invalid'])
  })
  it('payload bozulmuş', () => {
    const { g } = richGame()
    const env = JSON.parse(atob(sm.exportLegacyCode(g))) as { payload: string }
    env.payload = env.payload.slice(0, 50) + '!!' + env.payload.slice(52)
    check(btoa(JSON.stringify(env)), ['corrupt', 'unreadable', 'unverified'])
  })
  it('DAHA YENİ sürüm kodu reddedilir', () => {
    const { g } = richGame()
    const env = JSON.parse(atob(sm.exportLegacyCode(g))) as { version: number }
    env.version = 99
    check(btoa(JSON.stringify(env)), ['newer'])
  })
  it('çok büyük kod', () => { check(btoa('x'.repeat(5_000_000)), ['unreadable', 'invalid', 'corrupt']) })

  it('geçerli kod başarılı içe aktarılır ve durum gerçekten değişir', () => {
    const a = richGame()
    const code = sm.exportLegacyCode(a.g)
    const b = makeGame({ money: 123 })
    expect(sm.importLegacyCode(b.g, code).ok).toBe(true)
    expect(b.g.producers).toEqual(a.g.producers)
  })
})
