import { expect, it } from 'vitest'
import { lakeState } from './lake.ts'
const asOf = 1800000000
const point = (age: number, tempC: number) => ({ t: asOf - age * 3600, tempC })
const live = { source: 'openmeteo' as const, lat: 50, lon: 0, asOf, stale: false, tempC: 1 }
const week = (before: number, now: number) =>
  Array.from({ length: 168 }, (_, age) => point(age, age < 24 ? now : before))
it('помнит мороз после суток оттепели и тепло после суток мороза', () => {
  expect(lakeState({ ...live, temperatureHistory: week(-20, 1) }).ice).toBe(1)
  expect(lakeState({ ...live, tempC: -20, temperatureHistory: week(20, -20) }).ice).toBe(0)
})
it('различает порядок похолодания и оттепели', () => {
  const compare = (sign: number) =>
    lakeState({
      ...live,
      temperatureHistory: Array.from({ length: 168 }, (_, i) => point(i, (i < 84 ? -10 : 10) * sign)),
    }).ice
  expect(compare(1)).toBeGreaterThan(compare(-1))
})
it('исключает пропуски, прогноз, дубли и слишком старые измерения', () => {
  const lake = lakeState({
    ...live,
    tempC: -6,
    temperatureHistory: [point(-1, 20), point(168, 23), point(1, NaN), point(2, 12), point(2, -6)],
  })
  expect(lake.hours).toBe(2)
  expect(lake.ice).toBeCloseTo(0.5)
  expect(lake.daily).toEqual([null, null, null, null, null, null, -6])
})
it('восстанавливает наблюдения после перезапуска отдельно для каждого места и источника', () => {
  const data = new Map<string, string>()
  const cache = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => {
      data.set(k, v)
    },
  }
  lakeState({ ...live, temperatureHistory: week(-20, 1) }, cache)
  expect(lakeState(live, cache).ice).toBe(1)
  expect(lakeState({ ...live, lat: 56 }, cache).ice).toBe(0)
  expect(lakeState({ ...live, source: 'owm' }, cache).hours).toBe(1)
  expect(lakeState({ ...live, source: 'mock' }, cache).hours).toBe(0)
  expect(lakeState({ ...live, asOf: asOf + 168 * 3600 }, cache).hours).toBe(1)
})
it('переживает недоступное локальное хранилище', () => {
  const deny = () => {
    throw Error('blocked')
  }
  expect(
    lakeState({ ...live, temperatureHistory: week(-20, 1) }, { getItem: deny, setItem: deny }).ice,
  ).toBe(1)
})
