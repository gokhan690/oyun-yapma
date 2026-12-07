import { PRODUCERS, producerName } from './Economy'
import { NAMED_MANAGERS, managerDisplayName } from './NamedManagers'
import { EXPANSION_CITIES, cityLabel } from './ExpansionMap'
import { THEMES } from './Themes'
import { tRaw } from '../i18n'

/** Bir halka arz turunun açtığı içerik (UI adıyla listeler). */
export interface IpoUnlock {
  kind: 'firm' | 'manager' | 'city' | 'theme'
  id: string
  name: string
  emoji: string
}

/**
 * N. tur (1'den başlar) tamamlanınca AÇILAN içerik: halka arz turu şartı olan firmalar, isimli yöneticiler,
 * şehirler ve temalar. Şartlar ilgili veri tablolarından okunur (tek kaynak); burada ayrı sayı tutulmaz.
 */
export function ipoRoundUnlocks(round: number): IpoUnlock[] {
  const out: IpoUnlock[] = []
  for (const p of PRODUCERS) if ((p.ipoRequirement ?? 0) === round) out.push({ kind: 'firm', id: p.id, name: producerName(p), emoji: p.emoji })
  for (const m of NAMED_MANAGERS) if (m.unlock?.ipoCount === round) out.push({ kind: 'manager', id: m.id, name: managerDisplayName(m), emoji: m.emoji })
  for (const c of EXPANSION_CITIES) if (c.ipoReq === round) out.push({ kind: 'city', id: c.id, name: cityLabel(c.id), emoji: c.emoji })
  for (const t of THEMES) if (t.ipoRequired === round) out.push({ kind: 'theme', id: t.id, name: tRaw('v4_theme_' + t.id) ?? t.name, emoji: t.emoji })
  return out
}
