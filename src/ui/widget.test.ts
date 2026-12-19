import { lakeIce } from '../scene/lake.ts'
import { describe, expect, it } from 'vitest'
import { calendarTheme, seasonFor } from './calendar.ts'
import { expandScenario, getScenario } from '../data/providers/mock.ts'
import { weatherGlyph } from './glyphs.ts'
import { buildHourlyView } from './hourly.ts'
import { buildSceneFrame, deriveTargetParams } from '../data/derive.ts'

it.each([
  [8, 0],
  [0, 0],
  [-3, 0.25],
  [-6, 0.5],
  [-12, 1],
  [-30, 1],
])('лёд при %s °C', (temp, fraction) => {
  expect(lakeIce(temp!)).toBeCloseTo(fraction!)
})

const at = (md: string) => new Date('2026-' + md + 'T12:00Z')
const options = { lat: 50, lon: 0, locationName: 'Демо', realNow: at('12-20').getTime() / 1000 }

describe('календарь оформления', () => {
  it.each([
    ['12-31', 'newyear'],
    ['01-01', 'newyear'],
    ['12-25', 'christmas'],
    ['01-07', 'christmas'],
    ['02-14', 'hearts'],
    ['03-08', 'spring'],
    ['10-31', 'halloween'],
    ['06-05', 'plain'],
  ])('%s', (date, theme) => {
    expect(calendarTheme(at(date!))).toBe(theme)
  })
  it('учитывает полушарие', () => {
    expect(seasonFor(at('12-01'), 55)).toBe('winter')
    expect(seasonFor(at('12-01'), -35)).toBe('summer')
  })
})

describe('прогноз и погода', () => {
  it('после получаса показывает ближайший час и переходит через полночь', () => {
    const snapshot = expandScenario(getScenario('clear-noon-summer')!, options)
    const now = at('12-19').getTime() / 1000 + 11 * 3600 + 55 * 60
    snapshot.tzOffsetSec = 0
    snapshot.hourly = snapshot.hourly
      .slice(0, 3)
      .map((point, i) => ({ ...point, t: now - 3300 + i * 3600 }))
    const view = buildHourlyView(snapshot, now)
    expect(view.map((h) => h.hourLabel)).toEqual(['Сейчас', '00:00', '01:00'])
    expect(view[1]!.glyph).toBe(weatherGlyph(snapshot.hourly[1]!.code, false))
    expect(buildHourlyView(snapshot, now + 7200)).toHaveLength(1)
  })

  it('пасмурная погода рисуется контуром облака', () => {
    expect(weatherGlyph(3, true)).toContain('<path')
  })

  it.each(['blizzard', 'heavy-rain-windy', 'wet-snow-zero', 'wmo-48'])('%s', (id) => {
    const snapshot = expandScenario(getScenario(id)!, options)
    const now = snapshot.asOf
    const params = deriveTargetParams({ snapshot, now, ...options })
    const frame = buildSceneFrame({
      snapshot,
      now,
      params,
      ...options,
      width: 380,
      height: 620,
      quality: 1,
    })
    if (id === 'wmo-48') {
      expect(frame.frostAmount).toBe(1)
      expect(frame.particleCount).toBe(0)
    } else {
      expect(frame.particleCount).toBeGreaterThan(0)
      if (id === 'blizzard') expect(frame.dropletDensity).toBe(0)
      else expect(frame.dropletDensity).toBeGreaterThan(0)
    }
  })
})
