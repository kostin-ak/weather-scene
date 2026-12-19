import { describe, expect, it } from 'vitest'
import { natureState } from './nature.ts'
import { lakeState } from './lake.ts'
import { expandScenario, getScenario } from '../data/providers/mock.ts'
import { matchesCondition } from '../ui/conditions.ts'
import type { SurfaceHour } from './snow.ts'

const may = new Date('2026-05-15T12:00:00Z')
const oct = new Date('2026-10-15T12:00:00Z')
const weather = { tempC: 14, windMs: 3, visibilityM: 20000, precipMmH: 0, code: 1 }
const week = (tempC: number, windMs = 2, rainAt = -1) =>
  new Map<number, SurfaceHour>(
    Array.from({ length: 168 }, (_, i) => [-i, { tempC, windMs, rainMm: i === rainAt ? 8 : 0 }]),
  )
const evaluate = (data: Map<number, SurfaceHour>, date = may, lat = 55) =>
  natureState(data, 0, date, lat, weather)

describe('Реакция пейзажа на историю', () => {
  it('накапливает тепло и учитывает недавний заморозок', () => {
    const warm = week(16)
    expect(evaluate(warm).bloom).toBe(1)
    expect(evaluate(week(4)).bloom).toBe(0)
    for (let i = 1; i < 12; i++) warm.set(-i, { tempC: -7 })
    expect(evaluate(warm).bloom).toBe(0)
    expect(evaluate(new Map([[0, { tempC: 28 }]])).bloom).toBe(0)
  })
  it('меняет сезон в южном полушарии и учитывает ветер прошлых дней', () => {
    expect(evaluate(week(16), oct, -36).bloom).toBe(1)
    expect(evaluate(week(7), may, -36).leafFall).toBeGreaterThan(0)
    expect(evaluate(week(21), oct).autumn).toBe(0)
    expect(evaluate(week(7, 7), oct).litter).toBeGreaterThan(evaluate(week(7, 0), oct).litter)
  })
  it('просушивает лужи с учётом ветра, тепла и времени дождя', () => {
    const recent = evaluate(week(18, 3, 2))
    expect(recent.puddles).toBeGreaterThan(0.8)
    expect(recent.rainfallMm).toBe(8)
    expect(evaluate(week(18, 3, 48)).puddles).toBe(0)
    expect(evaluate(week(20, 9, 8)).puddles).toBeLessThan(evaluate(week(9, 2, 8)).puddles)
    expect(natureState(week(12, 1, 1), 0, may, 55, { ...weather, tempC: -1 }).puddles).toBe(0)
  })
  it('учитывает погоду последних трёх дней и условия для полёта сейчас', () => {
    expect(evaluate(week(12)).birds).toBe(1)
    expect(evaluate(week(12, 12)).birds).toBe(0)
    expect(evaluate(week(1)).birds).toBe(0)
    for (const limits of [{ windMs: 13 }, { visibilityM: 300 }, { precipMmH: 4 }, { code: 95 }]) {
      expect(natureState(week(14), 0, may, 55, { ...weather, ...limits }).birds).toBe(0)
    }
  })
  it('не переносит прогноз или осадки соседнего города, сохраняет известные часы', () => {
    const asOf = may.getTime() / 1000
    const point = (age: number, rainMm: number) => ({ t: asOf - age * 3600, tempC: 14, rainMm, windMs: 2 })
    const s = { ...weather, asOf, lat: 50, lon: 0, source: 'openmeteo' as const, stale: false }
    const data = new Map<string, string>()
    const cache = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => {
        data.set(k, v)
      },
    }
    const result = lakeState(
      {
        ...s,
        temperatureHistory: [
          point(0, 0),
          point(1, 2),
          point(1, 6),
          point(-1, 30),
          point(168, 20),
          point(2, -3),
        ],
      },
      cache,
    )
    expect(result.nature).toMatchObject({ rainHours: 2, rainfallMm: 6, puddles: 1 })
    expect(lakeState(s, cache).nature).toEqual(result.nature)
    expect(lakeState({ ...s, lat: 51 }, cache).nature.rainHours).toBe(0)
    expect(lakeState({ ...s, source: 'owm', rainMmH: 4 }, cache).nature.rainfallMm).toBe(4)
  })
  it.each(['spring-orchard', 'autumn-leaves', 'after-rain', 'migrating-birds'])(
    'демо %s изолировано от истории и совместимо с правилами',
    (id) => {
      const snapshot = expandScenario(getScenario(id)!, {
        lat: 50,
        lon: 0,
        locationName: 'Демо',
        realNow: may.getTime() / 1000,
      })
      const { nature, hours } = lakeState(snapshot)
      expect(hours).toBe(0)
      const field = {
        'spring-orchard': 'bloom',
        'autumn-leaves': 'leafFall',
        'after-rain': 'puddles',
        'migrating-birds': 'birds',
      }[id]
      expect(
        matchesCondition(
          { field, op: 'gt', value: 0.1 },
          {
            date: may,
            snapshot,
            solarElevation: 20,
            ice: 0,
            roofSnowCm: 0,
            branchSnowCm: 0,
            snowfallCm: 0,
            ...nature,
          },
        ),
      ).toBe(true)
    },
  )
})
