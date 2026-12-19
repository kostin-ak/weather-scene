import { expect, it } from 'vitest'
import { lakeState } from './lake.ts'

const now = 1800000000
const live = { source: 'openmeteo' as const, lat: 50, lon: 0, asOf: now, stale: false, tempC: -5 }
const reading = (age: number, tempC: number, snowCm = 0) => ({ t: now - age * 3600, tempC, snowCm })
const simulate = (cm: number, tempC: number, duration: number) =>
  lakeState({
    ...live,
    tempC,
    temperatureHistory: [
      reading(duration, -4, cm),
      ...Array.from({ length: duration }, (_, i) => reading(i, tempC)),
    ],
  }).snow

it('сохраняет снег в мороз и различает количество осадков', () => {
  const thin = simulate(1, -10, 48),
    thick = simulate(7, -10, 48)
  expect(thin.roofCm).toBeGreaterThan(0)
  expect(thick.roofCm).toBeGreaterThan(thin.roofCm)
  expect(thick.branchesCm).toBeGreaterThan(thin.branchesCm)
  expect(thick.drip).toBe(0)
  expect(simulate(0, -20, 6).roofCm).toBe(0)
})
it('при оттепели раньше освобождаются ветви, капель прекращается при сходе снега', () => {
  const thaw = simulate(5, 3, 8)
  expect(thaw.branchesCm).toBe(0)
  expect(thaw.roofCm).toBeGreaterThan(0)
  expect(thaw.drip).toBeGreaterThan(0)
  expect(simulate(5, 3, 48)).toMatchObject({ roofCm: 0, branchesCm: 0, drip: 0 })
  expect(simulate(5, 0, 4).drip).toBe(0)
})
it('не считает прогноз, дубли, пропуски, старые часы или текущую скорость повторно', () => {
  const temperatureHistory = [
    reading(168, -5, 20),
    reading(3, -5, 2),
    reading(3, -5, 3),
    reading(1, -5, -3),
    reading(0, -5, 0),
    reading(-1, -5, 15),
  ]
  expect(lakeState({ ...live, temperatureHistory, snowCmH: 8 }).snow).toMatchObject({
    snowfallCm: 3,
    observedHours: 2,
  })
})
it('восстанавливает снег после перезапуска и изолирует демо и другой город', () => {
  const data = new Map<string, string>()
  const cache = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v)
    },
  }
  const s = { ...live, source: 'owm' as const, snowCmH: 2 }
  lakeState(s, cache)
  expect(lakeState({ ...s, asOf: now + 300 }, cache).snow.snowfallCm).toBe(2)
  lakeState({ ...s, source: 'mock', snowDepthM: 1 }, cache)
  expect(lakeState({ ...s, asOf: now + 3600, snowCmH: 1 }, cache).snow.snowfallCm).toBe(3)
  expect(lakeState({ ...s, lat: 56, snowCmH: 0 }, cache).snow.snowfallCm).toBe(0)
})
