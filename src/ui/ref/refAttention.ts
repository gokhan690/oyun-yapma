import type { AttentionItem, AttentionTab, GameState } from '../../game/GameState'
import { PRODUCERS, producerName } from '../../game/Economy'
import { DEPARTMENTS, departmentName } from '../../game/EmpireDepartments'
import { cityLabel, type CityId } from '../../game/ExpansionMap'
import { TASK_DEFS, taskLabel } from '../../game/DailyPlan'
import { namedManagerDef, managerDisplayName } from '../../game/NamedManagers'

/**
 * Dikkat sınıfları (WAVE2 sözleşmesi). Tek kaynak: motorun `attentionItems()` listesi.
 * Bu modül yalnız sınıflandırır ve her öğenin hedefini çözer; nav rozetleri, üst "🏆" sayacı ve sayfa
 * şeridi bu çıktıyı kullanır. Siyasi firma itibar kapısı motorda (`attentionItems` = `buyProducer`) uygulanır.
 *
 *  - claim     (altın)  : toplanacak ödül                         (reward_*)
 *  - decide    (kırmızı): karar/kriz/rakip/düşman/yaşam olayı    (rival_*, enemy, *_crisis, age_milestone, annual_summary, life_event)
 *  - today     (nötr)   : günlük ücretsiz hamle                   (career_job, career_action)
 *  - milestone (altın)  : bir kerelik dönüm noktası               (ipo_ready, city_unlock)
 *  - suggest            : öneri. Nokta ve sayı ASLA üretmez; yalnız şeritte "Öneri" olarak görünür.
 */
export type AttClass = 'claim' | 'decide' | 'today' | 'milestone' | 'suggest'
export type AttCountClass = Exclude<AttClass, 'suggest'>

const KIND_CLASS: Readonly<Record<string, AttClass>> = {
  reward_offline: 'claim',
  reward_comeback: 'claim',
  reward_bankruptcy: 'claim',
  reward_boost: 'claim',
  reward_mission: 'claim',
  reward_daily: 'claim',
  reward_daily_goal: 'claim',
  reward_weekly: 'claim',
  reward_campaign: 'claim',
  reward_season: 'claim',
  reward_department: 'claim',
  reward_chest: 'claim',
  reward_daily_task: 'claim',
  reward_daily_bonus: 'claim',
  rival_offer: 'decide',
  rival_event: 'decide',
  enemy: 'decide',
  marriage_crisis: 'decide',
  child_crisis: 'decide',
  age_milestone: 'decide',
  annual_summary: 'decide',
  life_event: 'decide',
  career_job: 'today',
  career_action: 'today',
  ipo_ready: 'milestone',
  city_unlock: 'milestone',
  city_branch: 'suggest',
  firm_buy: 'suggest',
  firm_levelup: 'suggest',
  manager_idle: 'suggest',
  department_upgrade: 'suggest',
}

/** Sayılan sınıfların önceliği (küçük = önce). Ana sayfa şeridi: DECIDE > CLAIM > TODAY > MILESTONE. */
const PRIORITY: Readonly<Record<AttCountClass, number>> = { decide: 0, claim: 1, today: 2, milestone: 3 }

const TABS: readonly AttentionTab[] = ['home', 'career', 'firms', 'market', 'empire', 'life']

/** Bir sekmenin şeridindeki en çok öneri satırı (öneriler sayılmaz). */
const SUGGEST_PER_TAB = 3

/**
 * Hedef: navigate(tab, sub). `sub` yoksa yalnız sekme açılır. Sub kimlikleri sayfaların openSub'ına göre.
 * `layer: 'achievements'` → sekmeden sonra ödül kutusu (achievements katmanı) açılır ve satır orada vurgulanır.
 */
export interface AttTarget {
  tab: AttentionTab
  sub?: string
  layer?: 'achievements'
}

export interface AttRow {
  id: string
  kind: string
  cls: AttClass
  tab: AttentionTab
  /** Sayı (ör. kalan kariyer hamlesi, sandık bileti). Suggest satırlarında da 1'dir ama toplama girmez. */
  count: number
  target: AttTarget
  /** Motorun item.sub değeri; `data-att-sub` ile eşleşen öğeyi bulmak için. */
  dataSub?: string
  /** İkinci satır: hangi firma/departman/şehir (başlık tek başına "Firma alınabilir" diyor). */
  detail?: string
}

export interface AttTabSummary {
  /** Sayılan öğelerin toplamı (SUGGEST hariç). Nav rozeti ve şerit başlığı bunu gösterir. */
  total: number
  /** Sayılan öğelerin en yüksek önceliği; yoksa null (rozet gizlenir). */
  cls: AttCountClass | null
  /** İlk DECIDE öğesinin hedefi; nav dokunuşu bu alt sekmeyi açar. */
  decide: AttTarget | null
  /** Bu sekmenin şerit satırları: önce sayılanlar (öncelik sırası), sonra öneriler. */
  rows: AttRow[]
}

export interface AttSummary {
  tabs: Record<AttentionTab, AttTabSummary>
  /** Tüm sekmelerin sayılan satırları, öncelik sırasıyla (ana sayfa şeridi ilk üçü). */
  countedRows: AttRow[]
  /** 🏆 sayacı: tüm CLAIM öğelerinin toplamı. */
  claimTotal: number
  /** Değişim tespiti için imza: şeridin gereksiz yeniden çizilmesini önler. */
  signature: string
}

/** Öğenin adı (firma, departman, şehir) — yalnız gösterim için; yoksa undefined. */
function detailOf(item: AttentionItem): string | undefined {
  if (!item.sub) return undefined
  switch (item.kind) {
    case 'firm_buy':
    case 'firm_levelup': {
      const def = PRODUCERS.find((p) => p.id === item.sub)
      return def ? producerName(def) : undefined
    }
    case 'manager_idle': {
      const m = namedManagerDef(item.sub)
      return m ? managerDisplayName(m) : undefined
    }
    case 'reward_department':
    case 'department_upgrade': {
      const d = DEPARTMENTS.find((x) => x.id === item.sub)
      return d ? departmentName(d) : undefined
    }
    case 'city_unlock':
      return cityLabel(item.sub as CityId)
    // sub = `<şehir>:<firma>` → "Kahve Zinciri · İzmir"
    case 'city_branch': {
      const [cityId, firmId] = item.sub.split(':')
      const def = PRODUCERS.find((p) => p.id === firmId)
      return def && cityId ? `${producerName(def)} · ${cityLabel(cityId as CityId)}` : undefined
    }
    // UI-FIX 5: aynı başlıklı günlük görev satırları görev adıyla ayrışır (ör. "Kariyerini İncele").
    case 'reward_daily_task': {
      const def = TASK_DEFS.find((d) => d.id === item.sub)
      return def ? taskLabel(def) : undefined
    }
    default:
      return undefined
  }
}

function targetOf(item: AttentionItem): AttTarget {
  switch (item.kind) {
    case 'reward_department':
    case 'department_upgrade':
      return { tab: 'empire', sub: 'manage' }
    // Ödül kutusu (achievements katmanı) tek yerdir: her talep edilebilir ödülün satırı orada data-att taşır.
    case 'reward_offline':
    case 'reward_comeback':
    case 'reward_bankruptcy':
    case 'reward_boost':
    case 'reward_mission':
    case 'reward_daily':
    case 'reward_daily_goal':
    case 'reward_weekly':
    case 'reward_campaign':
    case 'reward_season':
    case 'reward_chest':
    case 'reward_daily_task':
    case 'reward_daily_bonus':
      return { tab: 'home', layer: 'achievements' }
    case 'rival_offer':
    case 'rival_event':
    case 'enemy':
      return { tab: 'empire', sub: 'rivals' }
    // Bekleyen yaşam olayı: karar modalı yeniden açılır (RefApp); sekme yalnız arka plandır.
    case 'life_event':
      return { tab: 'life' }
    case 'city_unlock':
      return { tab: 'empire', sub: 'city' }
    // Şube önerisi: şehir ayrıntısı açılır ve önerilen firma satırı vurgulanır (sub: city:<şehir>:<firma>).
    case 'city_branch':
      return { tab: 'empire', sub: item.sub ? `city:${item.sub}` : 'city' }
    case 'firm_buy':
    case 'firm_levelup':
      return { tab: 'firms', sub: item.sub ? `normal:focus:${item.sub}` : undefined }
    case 'manager_idle':
      return { tab: 'firms', sub: item.sub ? `normal:roster:${item.sub}` : 'normal:roster' }
    case 'career_job':
    case 'career_action':
      return { tab: 'career', sub: 'job' }
    case 'ipo_ready':
      return { tab: 'market', sub: 'ins' }
    case 'marriage_crisis':
    case 'age_milestone':
    case 'child_crisis':
      return { tab: 'life', sub: 'family' }
    default:
      return { tab: item.tab }
  }
}

/**
 * Motor listesini sınıflandırır. Saf: state'i değiştirmez, aynı durumda aynı sonucu verir.
 * Motor kind'ı bilinmiyorsa satır atlanır (yanlış nokta yerine sessiz kalır).
 */
export function attentionSummary(s: GameState): AttSummary {
  const tabs = {} as Record<AttentionTab, AttTabSummary>
  for (const t of TABS) tabs[t] = { total: 0, cls: null, decide: null, rows: [] }

  const counted: AttRow[] = []
  const suggest: AttRow[] = []
  for (const item of s.attentionItems()) {
    const cls = KIND_CLASS[item.kind]
    if (!cls) continue
    const row: AttRow = {
      id: item.id,
      kind: item.kind,
      cls,
      tab: item.tab,
      count: Math.max(1, Math.floor(item.count ?? 1)),
      target: targetOf(item),
      dataSub: item.sub,
      detail: detailOf(item),
    }
    if (cls === 'suggest') suggest.push(row)
    else if (row.kind === 'reward_chest') {
      // Her sandık bileti ayrı motor öğesi; şeritte TEK satır ("×N"), sayaçlar yine toplam bilet sayısıdır.
      const prev = counted.find((r) => r.kind === 'reward_chest')
      if (prev) prev.count += row.count
      else { row.id = 'chest'; counted.push(row) }
    } else if (row.kind === 'life_event') {
      // Ertelenen yaşam olayları yığılmaz: tek satır + adet; dokunuş ilk bekleyeni açar, bitince sıradaki gelir.
      const prev = counted.find((r) => r.kind === 'life_event')
      if (prev) prev.count += row.count
      else counted.push(row)
    } else counted.push(row)
  }

  // Stable sort: aynı sınıf içinde motorun sırası korunur.
  counted.sort((a, b) => PRIORITY[a.cls as AttCountClass] - PRIORITY[b.cls as AttCountClass])

  let claimTotal = 0
  for (const row of counted) {
    const bucket = tabs[row.tab]
    bucket.total += row.count
    if (row.cls === 'claim') claimTotal += row.count
    if (bucket.cls === null || PRIORITY[row.cls as AttCountClass] < PRIORITY[bucket.cls]) bucket.cls = row.cls as AttCountClass
    if (row.cls === 'decide' && bucket.decide === null) bucket.decide = row.target
    bucket.rows.push(row)
  }
  // Öneriler sayılmaz; şeritte en çok 3 tane (satın alınabilecek her firmayı listelemek gürültü olur).
  for (const row of suggest) {
    const bucket = tabs[row.tab]
    if (bucket.rows.filter((r) => r.cls === 'suggest').length < SUGGEST_PER_TAB) bucket.rows.push(row)
  }

  const signature = [...counted, ...suggest].map((r) => `${r.id}:${r.count}`).join(',')
  return { tabs, countedRows: counted, claimTotal, signature }
}

/** Sayılan öğelerin toplamı (SUGGEST hariç): ana sayfa şeridi başlığı için. */
export function countedTotal(rows: readonly AttRow[]): number {
  let n = 0
  for (const r of rows) if (r.cls !== 'suggest') n += r.count
  return n
}
