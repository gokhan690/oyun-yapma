import { describe, it, expect } from 'vitest'
import { makeGame, cheapFirms } from '../helpers/game'

describe('harness', () => {
  it('taze oyun, firma al, 3 gün ilerlet, para artar', () => {
    const { g, days } = makeGame({ money: 100_000 })
    const f = cheapFirms(1)[0]
    expect(g.buyProducer(f.id, 1)).toBe(true)
    const m0 = g.money
    days(3)
    expect(g.money).toBeGreaterThan(m0)
    expect(g.incomePerDay()).toBeGreaterThan(0)
  })
})
