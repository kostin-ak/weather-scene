import { describe, expect, it } from 'vitest'
import { deriveTargetParams } from '../data/derive.ts'
import { allScenarios, expandScenario, getScenario } from '../data/providers/mock.ts'
import { wmo } from '../data/wmo.ts'

const scenarios = allScenarios()
const location = { lat: 50, lon: 0, locationName: 'Демо' }
const realNow = Date.UTC(2026, 11, 20, 9) / 1000

describe('галерея погодных сценариев', () => {
  it('охватывает все известные коды WMO и использует уникальные идентификаторы', () => {
    const knownCodes = Array.from({ length: 100 }, (_, code) => code)
      .filter((code) => wmo(code) !== wmo(-1))
    const coveredCodes = new Set(scenarios.map(({ current }) => current.code))
    expect(coveredCodes).toEqual(new Set(knownCodes))
    expect(new Set(scenarios.map(({ id }) => id)).size).toBe(scenarios.length)
  })

  it.each(scenarios)('$id применяет состояние WMO $current.code', (scenario) => {
    expect(getScenario(scenario.id)).toEqual(scenario)
    expect(scenario.label).toMatch(/[а-яё]/iu)
    expect(scenario.solarHour).toBeGreaterThanOrEqual(0)
    expect(scenario.solarHour).toBeLessThan(24)

    const snapshot = expandScenario(scenario, { ...location, realNow })
    const params = deriveTargetParams({
      snapshot,
      now: snapshot.asOf,
      ...location,
    })
    const info = wmo(scenario.current.code)
    expect(snapshot.code).toBe(scenario.current.code)
    expect(snapshot.hourly.every(({ code }) => code === snapshot.code)).toBe(true)

    expect(params.precipNorm > 0).toBe(info.precip)
    expect(params.snowMix > 0.5).toBe(info.snow)
    expect(params.stormNorm >= 0.5).toBe(info.thunder)
    if (info.fog) expect(params.fogNorm).toBeGreaterThanOrEqual(0.6)
    if (info.freezing) expect(params.coldFactor).toBeGreaterThan(0.5)
  })
})
