import { describe, expect, it } from 'vitest'
import { allScenarios, getScenario, MockProvider } from '../data/providers/mock.ts'
import { registerWeather } from './extensions.ts'

const template = {
  type: 'weather',
  id: 'custom-blizzard',
  label: 'Метель у реки',
  base: 'blizzard',
  current: {},
}

describe('registerWeather', () => {
  it('регистрирует сценарий в каталоге и провайдере демо', async () => {
    const input = {
      ...template,
      current: { windMs: 13, snowDepthM: null },
      solarHour: 17,
      overrides: { solarElevation: 5 },
    }
    const base = getScenario('blizzard')!
    registerWeather(input)
    const scenario = getScenario(input.id)!
    expect(allScenarios()).toContain(scenario)
    expect(scenario.current).toEqual({ ...base.current, windMs: 13, snowDepthM: null })
    expect(scenario.label).toBe(input.label)
    expect(scenario.solarHour).toBe(17)
    expect(scenario.overrides).toEqual({ solarElevation: 5 })

    input.current.windMs = 120
    input.overrides.solarElevation = 60
    const provider = new MockProvider({
      latitude: 50, longitude: 0, locationName: 'Тест', scenarioId: input.id,
    })
    const snapshot = await provider.fetch(1_770_000_000)
    expect(snapshot.windMs).toBe(13)
    expect(snapshot.snowDepthM).toBeNull()
    expect(provider.currentOverrides()).toEqual({ solarElevation: 5 })
    expect(getScenario('blizzard')).toBe(base)

    expect(() => registerWeather(input)).toThrow(/уже существует/)
    expect(getScenario(input.id)).toBe(scenario)
  })

  it('наследует часы и параметры сцены, если они пропущены', () => {
    const input = { ...template, id: 'custom-inherited-time' }
    registerWeather(input)
    expect(getScenario(input.id)?.solarHour).toBe(getScenario(input.base)?.solarHour)
    expect(getScenario(input.id)?.overrides).toEqual(getScenario(input.base)?.overrides)
  })

  it('отвергает id встроенного сценария', () => {
    expect(() => registerWeather({ ...template, id: 'blizzard' })).toThrow(/уже существует/)
  })

  it.each([
    [null, /объект JSON/],
    [[], /объект JSON/],
    [{ type: 'theme' }, /type/],
    [{ id: '../blizzard' }, /id/],
    [{ id: 'foo--bar' }, /id/],
    [{ id: 'a'.repeat(65) }, /id/],
    [{ label: '<img src=x onerror=alert(1)>' }, /label/],
    [{ label: 'тихий\u202eснег' }, /label/],
    [{ base: 'no-existing-base' }, /Базовый сценарий/],
    [{ extra: {} }, /Неизвестное поле/],
    [{ current: [] }, /current/],
    [{ current: { humidity: 1.1 } }, /current.humidity/],
    [{ current: { tempC: '12' } }, /current.tempC/],
    [{ current: { code: 33 } }, /current.code/],
    [{ current: { windMs: NaN } }, /current.windMs/],
    [{ current: { windMs: Infinity } }, /current.windMs/],
    [{ current: { rainMmH: -1 } }, /current.rainMmH/],
    [{ current: JSON.parse('{"__proto__":{"windMs":0}}') }, /неизвестное поле/],
    [{ solarHour: -1 }, /solarHour/],
    [{ overrides: { solarElevation: 91 } }, /overrides.solarElevation/],
    [{ overrides: { code: 99 } }, /неизвестное поле/],
  ])('отвергает некорректные значения %j', (patch, message) => {
    const input = patch && !Array.isArray(patch) ? { ...template, id: 'bad-scene', ...patch } : patch
    expect(() => registerWeather(input)).toThrow(message)
    expect(getScenario('bad-scene')).toBeUndefined()
  })

  it('не вычисляет свойства с геттерами', () => {
    const input = {
      ...template,
      get label() {
        throw new Error('Геттер вызван')
      },
    }
    expect(() => registerWeather(input)).toThrow(/допускаются только поля JSON/)
  })
})
