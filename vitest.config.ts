import { defineConfig } from 'vitest/config'
import pkg from './package.json'

// Takvim olayları (Pazartesi indirimi, bayram...) yerel tarihe bağlı: her makinede aynı sonuç için UTC.
process.env.TZ = 'UTC'

/**
 * Motor testleri: tarayıcı yok, DOM yok. Tarayıcı global'leri tests/helpers/env.ts içinde taklit edilir.
 * Her test dosyası kendi izole modül grafiğinde çalışır (singleton'lar dosyalar arası sızmaz).
 */
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/helpers/env.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    pool: 'forks',
    reporters: ['default'],
  },
})
