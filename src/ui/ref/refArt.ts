/**
 * İş İmparatorluğu görsel paketi (V3) — küçük, tipli kayıt defteri.
 *
 * Sayfalar yolu ASLA elle yazmaz: `artImg` / `artCover` / `artPath` / `artIcon` kullanır.
 * Görsel yoksa ya da dosya yüklenemezse önceki emoji (fallback) görünür — kırık resim ikonu yok.
 * İndeks (refArtIndex.ts) scripts/build-art-index.mjs ile üretilir; yalnızca A/B kalite kayıtlar vardır.
 * Stil: pages/art.css.
 */
import { assetUrl } from '../../utils/assetUrl'
import { ART_INDEX, ART_PAINTED_FIRM_ICONS } from './refArtIndex'

export type ArtKind = 'cover' | 'icon' | 'portrait'
export type ArtQuality = 'A' | 'B'

const ROOT = 'assets/is-imparatorlugu/'

/** Portre (kare WebP) grupları; diğer WebP'ler 744×324 kapaktır, PNG'ler ikondur. */
const PORTRAIT_GROUPS: ReadonlySet<string> = new Set([
  'yoneticiler', 'mentorler', 'network-kisileri', 'rakip-kisiler', 'oyuncu-portreleri',
  'es-adaylari', 'arkadaslar', 'kardesler', 'cocuklar',
])

/** Oyundaki kimlik ile paketteki kimlik farklıysa (sayfa kimliği → paket kimliği). */
const ALIASES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'ilerleme-kapaklari': { profile: 'profiles' },
  'piyasa-sekmeleri': { stocks: 'stock', ins: 'insurance', commodity: 'commodities' },
  'oyuncu-portreleri': { female: 'kadin', male: 'erkek', woman: 'kadin', man: 'erkek' },
}

// ───────────────────────── anahtar yardımcıları (üretilen kimlikler) ─────────────────────────

/** Kardeş: oyunda `relation: 'brother' | 'sister'` + rastgele ad → `erkek--Ahmet` / `kadin--Ayşe` (grup `kardesler`). */
export function siblingKey(relation: 'brother' | 'sister' | 'erkek' | 'kadin', name: string): string {
  return `${relation === 'brother' || relation === 'erkek' ? 'erkek' : 'kadin'}--${name}`
}
/** Arkadaş: `typeId` + havuzdan ad → `work_colleague--Mert` (grup `arkadaslar`). Ham `f.name` ver (çeviri değil). */
export function friendKey(typeId: string, name: string): string {
  return `${typeId}--${name}`
}
/** Çocuk: havuz adı → `cocuk--Elif` (grup `cocuklar`; havuz bitince oyun "Varis N" üretir → görsel yok, emoji kalır). */
export function childKey(name: string): string {
  return `cocuk--${name}`
}
/** Evcil hayvan adı: `petId--ad` → `kopek--Karabaş` (grup `evcil-hayvan-isimleri`). Tür görseli: grup `evcil-hayvan`, kimlik petId. */
export function petKey(petId: string, name: string): string {
  return `${petId}--${name}`
}
/** Ülke şehri: ülke kodu + yuva (0|1|2) → `us-0` (grup `ulke-sehirleri`). Açılabilir dünya şehirleri `sehirler` grubunda. */
export function countryCityKey(code: string, slot: number): string {
  return `${code}-${slot}`
}
/** Olay/kriz/mentor/şöhret/firma-yükseltme seçeneği: `ustId--altId` (hayat-olaylari-choices, krizler-choices, mentorler-quests, sanat-kariyeri-actions, firma-yukseltmeleri). */
export function choiceKey(parentId: string, choiceId: string): string {
  return `${parentId}--${choiceId}`
}
/** Sezon ödül yolu: `free-1`, `premium-12` (grup `sezon`). */
export function seasonKey(track: 'free' | 'premium', tier: number): string {
  return `${track}-${tier}`
}
/** Günlük görev: çalışma kimliği `e_0_<seed>` (e|s|r = kolay|stratejik|riskli, 0 = havuz sırası) → `e-0` (grup `gorevler`). */
export function missionKey(runtimeId: string): string {
  const m = /^([esr])_(\d+)_/.exec(runtimeId)
  return m ? `${m[1]}-${m[2]}` : runtimeId
}
/** Yatırım teklifi: `offer.tpl` şablon sırası → `tpl-3` (grup `yatirim-teklifleri`). */
export function offerKey(tpl: number): string {
  return `tpl-${tpl}`
}

// ───────────────────────── çözümleme ─────────────────────────

type Entry = readonly [ArtQuality, string, string?]

function entry(group: string, id: string): Entry | null {
  const g = ART_INDEX[group]
  if (!g) return null
  const e = g[id] ?? g[ALIASES[group]?.[id] ?? '']
  return e ?? null
}

/** Dosya türü: png → ikon, portre grubundaki webp → portre, kalanı kapak. */
function kindOf(group: string, path: string): ArtKind {
  if (path.endsWith('.png')) return 'icon'
  return PORTRAIT_GROUPS.has(group) ? 'portrait' : 'cover'
}

const failed = new Set<string>()

/**
 * Küçük varyant (128 px WebP, `<ad>.s.webp`, ≈3 KB) eşiği, AYGIT pikseli cinsinden: kutu × devicePixelRatio ≤ 144.
 * DPR 1-2'de ≤ 64 px kutular, DPR 3'te ≤ 48 px kutular küçüğü alır; modal başlığı gibi büyük/tekil ikonlar
 * yüksek yoğunlukta 256 px dosyayla keskin kalır. Listeler (40-48 px) her yoğunlukta küçüğü kullanır.
 */
const SMALL_DEVICE_PX = 144

function useSmall(size: number): boolean {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
  return size * dpr <= SMALL_DEVICE_PX
}

/** Büyük dosyanın küçük varyantı: scripts/build-art-small.mjs her PNG ikon ve kare WebP için üretir. */
function smallRel(rel: string): string {
  return rel.replace(/\.(png|webp)$/, '.s.webp')
}

function url(rel: string): string {
  return assetUrl(ROOT + rel)
}

/** Bu kimlik için paketin görseli var mı (A/B kalite). Yoksa ya da yükleme hatası varsa false. */
export function hasArt(group: string, id: string): boolean {
  const e = entry(group, id)
  return !!e && !failed.has(e[1])
}

/** Ana görselin (kapak / portre / ikon grubunda ikon) URL'si; yoksa null. Vite `base` ile uyumlu. */
export function artPath(group: string, id: string): string | null {
  const e = entry(group, id)
  if (!e || failed.has(e[1])) return null
  return url(e[1])
}

/**
 * Küçük kare ikon: önce `iconPath`; yoksa ana görsel ikon/portre ise o. Kapaktan ASLA ikon üretmez
 * (liste satırı kapak indirmez). Yoksa null. `size` (CSS px) küçük varyant eşiğindeyse (bkz. SMALL_DEVICE_PX) 128 px WebP döner.
 */
export function artIcon(group: string, id: string, size?: number): string | null {
  const e = entry(group, id)
  if (!e) return null
  const rel = e[2] ?? (kindOf(group, e[1]) === 'cover' ? null : e[1])
  if (!rel || failed.has(rel)) return null
  return url(size !== undefined && useSmall(size) ? smallRel(rel) : rel)
}

/** Kalite: 'A' öne çıkar, 'B' küçük boyutta kullan; görsel yoksa null. `kind: 'icon'` firma ikonu için boyalı/izometrik ayrımını yapar. */
export function artQuality(group: string, id: string, kind?: ArtKind): ArtQuality | null {
  const e = entry(group, id)
  if (!e) return null
  if (kind === 'icon' && group === 'firmalar') return ART_PAINTED_FIRM_ICONS.has(id) ? 'A' : 'B'
  return e[0]
}

/** Ana görselin türü (cover | icon | portrait); görsel yoksa null. */
export function artKind(group: string, id: string): ArtKind | null {
  const e = entry(group, id)
  return e ? kindOf(group, e[1]) : null
}

// ───────────────────────── HTML üreticileri ─────────────────────────

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export interface ArtImgOptions {
  group: string
  id: string
  kind: ArtKind
  /** İkon/portre kenarı (px, varsayılan 40). Kapakta yok sayılır (kutu genişliği CSS'ten). */
  size?: number
  /** Dekoratifse boş bırak (alt=""). Resim tek etiketse çevrilmiş metin ver. */
  alt?: string
  /** Yedek emoji/metin (düz metin; kaçışlanır). Görsel yoksa ya da yüklenemezse bu gösterilir. */
  fallback?: string
  /** Yedek için hazır HTML (güvenilir, kaçışlanmış); `fallback` yerine geçer. */
  fallbackHtml?: string
  /** Ek sınıf(lar). */
  cls?: string
  /** Portre yuvarlak mı. */
  round?: boolean
  /** Ekran üstü kritik resim: lazy yerine eager. */
  eager?: boolean
}

function fallbackSpan(o: { fallback?: string; fallbackHtml?: string; size?: number; cls?: string }, big = false): string {
  if (o.fallbackHtml != null) return o.fallbackHtml
  if (!o.fallback) return ''
  const s = o.size
  const st = s ? ` style="width:${s}px;height:${s}px;font-size:${Math.round(s * 0.62)}px"` : ''
  return `<span class="art-fb${big ? ' art-cover__fb' : ''}${o.cls ? ' ' + esc(o.cls) : ''}" aria-hidden="true"${st}>${esc(o.fallback)}</span>`
}

function resolveSrc(o: ArtImgOptions): { src: string; big?: string } | null {
  const small = o.kind !== 'cover' && useSmall(o.size ?? 40)
  if (o.kind === 'icon') {
    const src = artIcon(o.group, o.id, o.size ?? 40)
    return src ? { src, big: small ? artIcon(o.group, o.id) ?? undefined : undefined } : null
  }
  const e = entry(o.group, o.id)
  if (!e || failed.has(e[1])) return null
  // kapak istenirse yalnız gerçek kapak, portre istenirse yalnız portre/ikon-kayıt kullanılır
  if (o.kind === 'cover') return kindOf(o.group, e[1]) === 'cover' ? { src: url(e[1]) } : null
  if (kindOf(o.group, e[1]) !== 'portrait') return null
  return small ? { src: url(smallRel(e[1])), big: url(e[1]) } : { src: url(e[1]) }
}

/**
 * `<img>` HTML'i (lazy + async + width/height; dinleyici delegasyonu: CSP'de satır içi işleyici yok).
 * Görsel yoksa yedeğin kendisini (ya da '' ) döndürür. Yükleme hatasında img yedekle değiştirilir.
 */
export function artImg(o: ArtImgOptions): string {
  const r = resolveSrc(o)
  if (!r) return fallbackSpan(o)
  const src = r.src
  const size = o.size ?? 40
  const sized = o.kind !== 'cover'
  const cls = [
    'art-img',
    o.kind === 'icon' ? `art-icon art-icon--${size}` : o.kind === 'portrait' ? `art-portrait${o.round ? ' art-portrait--round' : ''}` : 'art-cover-img',
    o.cls ?? '',
  ].filter(Boolean).join(' ')
  const dims = sized ? ` width="${size}" height="${size}"` : ' width="744" height="324"'
  const fb = fallbackSpan(o)
  const fbAttr = (fb ? ` data-art-fb="${esc(fb)}"` : '') + (r.big ? ` data-art-big="${r.big}"` : '')
  return `<img class="${esc(cls)}" src="${src}" alt="${esc(o.alt ?? '')}"${dims} loading="${o.eager ? 'eager' : 'lazy'}" decoding="async" draggable="false" data-art="${o.kind}"${fbAttr}>`
}

export interface ArtCoverOptions {
  group: string
  id: string
  alt?: string
  fallback?: string
  fallbackHtml?: string
  /** Kutu üstüne yazılacak HTML (başlık vb.): sabit koyu örtü + beyaz yazı (AA). Güvenilir HTML ver. */
  scrim?: string
  /** true: örtü tüm kutuyu kaplar (yazı her yerde olabilir). */
  scrimFull?: boolean
  cls?: string
  eager?: boolean
}

/**
 * Sabit en-boy oranlı (744:324) kapak kutusu: `object-fit: cover`, yer tutucu zemin, isteğe bağlı yazı örtüsü.
 * Görsel yoksa kutu emoji yedeğiyle (ve örtüyle) yine çizilir — boş kutu yok. Hiç yedek istemiyorsan önce `hasArt` sor.
 */
export function artCover(o: ArtCoverOptions): string {
  // Hem "görsel yok" hem "yüklenemedi" durumunda aynı büyük emoji yedeği kutunun ortasında.
  const inner = artImg({ group: o.group, id: o.id, kind: 'cover', alt: o.alt, fallbackHtml: fallbackSpan({ fallback: o.fallback, fallbackHtml: o.fallbackHtml }, true), eager: o.eager })
  const scrim = o.scrim ? `<div class="art-cover__scrim${o.scrimFull ? ' art-cover__scrim--full' : ''}">${o.scrim}</div>` : ''
  return `<div class="art-cover${o.cls ? ' ' + esc(o.cls) : ''}">${inner}${scrim}</div>`
}

// ───────────────────────── delegasyonlu dinleyiciler (bir kez) ─────────────────────────

let installed = false

function installListeners(): void {
  if (installed || typeof document === 'undefined') return
  installed = true
  // error/load kabarcıklanmaz → yakalama fazı. CSP: satır içi onerror yok.
  document.addEventListener('error', (ev) => {
    const t = ev.target
    if (!(t instanceof HTMLImageElement) || !t.hasAttribute('data-art')) return
    const src = t.getAttribute('src') ?? ''
    // Küçük varyant yoksa/bozuksa bir kez büyük dosyaya düş (yedek emoji ancak o da düşerse).
    const big = t.getAttribute('data-art-big')
    if (big && src !== big) { t.removeAttribute('data-art-big'); t.setAttribute('src', big); return }
    // Başarısız yolu hatırla: sonraki render'lar doğrudan yedeği çizer, tekrar istek atılmaz.
    const i = src.indexOf(ROOT)
    if (i >= 0) failed.add(src.slice(i + ROOT.length))
    const fb = t.getAttribute('data-art-fb')
    if (fb) t.insertAdjacentHTML('afterend', fb)
    t.remove()
  }, true)
  document.addEventListener('load', (ev) => {
    const t = ev.target
    if (t instanceof HTMLImageElement && t.hasAttribute('data-art')) t.classList.add('is-loaded')
  }, true)
}

installListeners()
