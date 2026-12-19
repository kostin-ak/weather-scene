import { describe, expect, it } from 'vitest'
import { expandScenario, getScenario } from '../data/providers/mock.ts'
import { buildHourlyView } from './hourly.ts'

describe('hourly details', () => {
  it('keeps the selected instant stable and shows local half-hour offsets', () => {
    const now = Date.UTC(2026, 11, 31, 18, 15) / 1000
    const snapshot = expandScenario(getScenario('clear-noon-summer')!, {
      lat: 28.6,
      lon: 77.2,
      locationName: 'Дели',
      realNow: now,
    })
    snapshot.tzOffsetSec = 19_800
    const point = { ...snapshot.hourly[0]!, t: now + 45 * 60, precipMmH: 2.4 }
    snapshot.hourly = [point]

    const [current, next] = buildHourlyView(snapshot, now)
    expect(current).toMatchObject({ key: 'now', title: 'Сейчас · 23:45', point: snapshot })
    expect(next).toMatchObject({ key: String(point.t), hourLabel: '00:30', point })
    expect(next?.title).toContain('00:30')
    expect(buildHourlyView(snapshot, now + 60)[1]?.key).toBe(next?.key)
    expect(buildHourlyView(snapshot, point.t)).toHaveLength(1)
  })
})
