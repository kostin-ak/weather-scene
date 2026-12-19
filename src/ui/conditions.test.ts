import { describe, expect, it } from 'vitest'
import { expandScenario } from '../data/providers/mock.ts'
import { compileCondition, matchesCondition, validateCondition, type ConditionContext } from './conditions.ts'

const date = new Date('2026-04-22T23:30:00Z')
const snapshot = expandScenario({
  id: 'condition-test',
  label: 'Снег',
  current: {
    tempC: -5,
    windMs: 9,
    cloudLow: 1,
    cloudMid: 0.8,
    cloudHigh: 0.5,
    precipMmH: 2,
    snowMix: 1,
    code: 73,
  },
}, { lat: 50, lon: 0, locationName: 'Демо', realNow: date.getTime() / 1000 })
const context: ConditionContext = {
  date,
  snapshot,
  solarElevation: -7,
  ice: 0.6,
  roofSnowCm: 3,
  branchSnowCm: 1.5,
  snowfallCm: 1.4,
}

function compare(field: string, op: string, value: unknown) {
  return { field, op, value }
}

describe('условия пользовательских тем', () => {
  it('сочетает вложенные all, any и not со снимком погоды и накопленным снегом', () => {
    const condition = {
      all: [
        compare('tempC', 'between', [-5, 0]),
        compare('code', 'in', [71, 73, 75]),
        { any: [compare('roofSnowCm', 'gte', 3), compare('rainMmH', 'gt', 0)] },
        { not: compare('stale', 'eq', true) },
        compare('windMs', 'lt', 10),
        compare('ice', 'lte', 0.6),
        compare('snowfallCm', 'gt', 1),
        compare('branchSnowCm', 'ne', 0),
      ],
    }
    expect(() => validateCondition(condition)).not.toThrow()
    expect(matchesCondition(condition, context)).toBe(true)
    expect(matchesCondition(condition, { ...context, roofSnowCm: 2 })).toBe(false)
  })

  it('строго сравнивает строковые, логические и nullable поля', () => {
    expect(matchesCondition(compare('locationName', 'eq', 'Демо'), context)).toBe(true)
    expect(matchesCondition(compare('source', 'eq', 'mock'), context)).toBe(true)
    expect(matchesCondition(compare('stale', 'eq', false), context)).toBe(true)
    expect(matchesCondition(compare('moonPhase', 'in', [null, 0.5]), context)).toBe(true)
    expect(matchesCondition(compare('moonPhase', 'lte', 0), context)).toBe(false)
    expect(matchesCondition(compare('snowDepthM', 'eq', 0), context)).toBe(false)
  })

  it('компилирует один раз и принимает контекст с меняющимся таянием', () => {
    const condition = { all: [compare('snowHours', 'gte', 2), compare('drip', 'gt', 0.25)] }
    const match = compileCondition(condition)
    expect(match(context)).toBe(false)
    expect(match({ ...context, snowHours: 3, drip: 0.2 })).toBe(false)
    expect(match({ ...context, snowHours: 3, drip: 0.4 })).toBe(true)
  })

  it('проверяет местные дату, месяц, число, день недели и сезон', () => {
    expect(matchesCondition({ all: [
      compare('date', 'in', ['12-31', '04-22']),
      compare('date', 'eq', '2026-04-22'),
      compare('month', 'eq', 4),
      compare('day', 'eq', 22),
      compare('weekday', 'eq', 3),
      compare('season', 'eq', 'spring'),
    ] }, context)).toBe(true)
    expect(matchesCondition(compare('date', 'eq', '2025-04-22'), context)).toBe(false)
    expect(matchesCondition(compare('date', 'eq', '02-29'), { ...context, date: new Date('2028-02-29Z') })).toBe(true)
    expect(matchesCondition(compare('weekday', 'eq', 7), { ...context, date: new Date('2026-04-26Z') })).toBe(true)
    expect(matchesCondition(compare('season', 'eq', 'autumn'), {
      ...context, snapshot: { ...snapshot, lat: -35 },
    })).toBe(true)
  })

  it.each([
    ['22:29', false],
    ['22:30', true],
    ['23:59', true],
    ['00:00', true],
    ['04:59', true],
    ['05:00', false],
  ])('учитывает границы интервала через полночь при %s', (clock, expected) => {
    const time = { from: '22:30', to: '05:00' }
    expect(matchesCondition({ time }, { ...context, date: new Date(`2026-04-22T${clock}:00Z`) })).toBe(expected)
  })

  it.each([
    [-6.01, 'night'],
    [-6, 'twilight'],
    [-0.834, 'twilight'],
    [-0.833, 'day'],
  ])('использует высоту солнца %s для определения фазы суток', (solarElevation, phase) => {
    expect(matchesCondition(compare('phase', 'eq', phase), { ...context, solarElevation })).toBe(true)
  })

  it('поддерживает 24:00 в правой границе', () => {
    expect(matchesCondition({ time: { from: '00:00', to: '24:00' } }, context)).toBe(true)
    expect(matchesCondition({ time: { from: '16:00', to: '20:00' } }, context)).toBe(false)
  })

  it.each([
    null,
    [],
    {},
    compare('constructor', 'eq', 0),
    compare('hourly.0.code', 'eq', 73),
    compare('daily', 'eq', 73),
    compare('tempC', 'eval', 10),
    compare('tempC', 'lt', '10'),
    compare('tempC', 'eq', Infinity),
    compare('tempC', 'eq', null),
    compare('tempC', 'between', [1, 0]),
    compare('tempC', 'between', [-1, Infinity]),
    compare('locationName', 'gt', 'Демо'),
    compare('stale', 'eq', 'false'),
    compare('source', 'eq', 'other'),
    compare('phase', 'eq', 'dawn'),
    compare('season', 'eq', 'fall'),
    compare('date', 'eq', '04-31'),
    compare('date', 'in', ['03-10', '2026-02-29']),
    compare('weekday', 'eq', 0),
    compare('weekday', 'eq', 1.5),
    compare('month', 'eq', 13),
    compare('code', 'in', []),
    compare('code', 'in', Array.from({ length: 33 }, () => 1)),
    { time: { from: '24:00', to: '05:00' } },
    { time: { from: '22:00', to: '22:00' } },
    { time: { from: '25:01', to: '02:00' } },
    { time: { from: '22:00', to: '05:00', extra: true } },
    { all: [] },
    { any: [compare('code', 'eq', 73), compare('constructor', 'eq', 0)] },
    { any: [compare('code', 'eq', 73)], not: compare('code', 'eq', 73) },
  ])('отклоняет некорректное условие %j', (input) => {
    expect(() => validateCondition(input)).toThrow()
    expect(matchesCondition(input, context)).toBe(false)
  })

  it('ограничивает размеры и глубину дерева и отклоняет циклы', () => {
    const simple = compare('tempC', 'gte', -10)
    const deep = Array.from({ length: 8 }).reduce<unknown>((node) => ({ not: node }), simple)
    const wide = { all: Array.from({ length: 17 }, () => simple) }
    const many = { any: Array.from({ length: 8 }, () => ({ all: Array.from({ length: 8 }, () => simple) })) }
    const cycle: { not?: unknown } = {}
    cycle.not = cycle
    for (const input of [deep, wide, many, cycle]) {
      expect(() => validateCondition(input)).toThrow()
      expect(matchesCondition(input, context)).toBe(false)
    }
  })

  it('отклоняет вычисляемое поле без вызова геттера', () => {
    let called = false
    const input = {
      field: 'tempC',
      op: 'gt',
      get value() {
        called = true
        return -5
      },
    }
    expect(() => compileCondition(input)).toThrow()
    expect(matchesCondition(input, context)).toBe(false)
    expect(called).toBe(false)
  })
})
