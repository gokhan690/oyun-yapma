// ── Görsel paketi (assets/is-imparatorlugu/**): çalışma anında önbellek, önce önbellek (cache-first).
// Kurulumda ön yükleme YOK (≈25 MB); yalnız oyuncunun gerçekten gördüğü dosyalar saklanır.
// HTML/JS/CSS'e dokunulmaz → yeni sürüm bayat HTML sunmaz. Paket dosyaları yerinde değişirse
// ART_CACHE adını artır (eskisi activate'te silinir).
const ART_CACHE = 'ii-art-v1'
const ART_PATH = '/assets/is-imparatorlugu/'
const ART_MAX_ENTRIES = 1300

// İlk ziyarette de devreye gir: sayfa SW'den önce açılmış olsa bile (clients.claim) sonradan istenen görseller
// (kaydırınca yüklenenler) önbelleğe girer; ikinci ziyarette ağdan indirilmez. Yeni sürüm bekletilmeden devralır.
self.addEventListener('install', () => { self.skipWaiting() })

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('ii-art-') && k !== ART_CACHE).map((k) => caches.delete(k))),
    ).then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || !url.pathname.includes(ART_PATH)) return
  event.respondWith(
    caches.open(ART_CACHE).then(async (cache) => {
      const hit = await cache.match(req)
      if (hit) return hit
      const res = await fetch(req)
      if (res.ok && res.status === 200) {
        cache.put(req, res.clone()).then(async () => {
          const keys = await cache.keys()
          if (keys.length > ART_MAX_ENTRIES) await Promise.all(keys.slice(0, keys.length - ART_MAX_ENTRIES).map((k) => cache.delete(k)))
        }).catch(() => {})
      }
      return res
    }),
  )
})

self.addEventListener('push', (event) => {
  const data = event.data?.json?.() ?? {}
  const title = data.title ?? 'İş İmparatorluğu'
  const body = data.body ?? 'Geri dön ve imparatorluğunu büyüt!'
  event.waitUntil(self.registration.showNotification(title, { body, icon: './icon-512.svg' }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      if (clients.length > 0) return clients[0].focus()
      return self.clients.openWindow('./')
    }),
  )
})
