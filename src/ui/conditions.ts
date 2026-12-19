import type { WeatherSnapshot } from '../data/types.ts'
import { seasonFor } from './calendar.ts'

export interface ConditionContext {
  /** Дата и время города записаны в UTC-поля объекта Date. */
  date: Date
  snapshot: WeatherSnapshot
  solarElevation: number
  ice: number
  roofSnowCm: number
  branchSnowCm: number
  snowfallCm: number
  snowHours?: number
  drip?: number
  bloom?: number
  autumn?: number
  leafFall?: number
  litter?: number
  birds?: number
  puddles?: number
  rainfallMm?: number
  rainHours?: number
  heatDays?: number
}

const MAX_DEPTH = 8
const MAX_NODES = 64
const MAX_CHILDREN = 16
const MAX_LIST = 32

const fields = {
  asOf: 'number',
  tzOffsetSec: 'number',
  lat: 'number',
  lon: 'number',
  locationName: 'string',
  source: 'source',
  stale: 'boolean',
  tempC: 'number',
  feelsLikeC: 'number',
  dewPointC: 'number',
  pressureHpa: 'number',
  humidity: 'number',
  windMs: 'number',
  windDirDeg: 'number',
  gustMs: 'number',
  visibilityM: 'number',
  uvIndex: 'number',
  shortwaveWm2: 'number',
  cape: 'number',
  snowDepthM: 'nullable',
  freezingLevelM: 'nullable',
  cloudLow: 'number',
  cloudMid: 'number',
  cloudHigh: 'number',
  cloudTotal: 'number',
  precipMmH: 'number',
  rainMmH: 'number',
  snowCmH: 'number',
  precipProb: 'number',
  snowMix: 'number',
  code: 'number',
  isDay: 'boolean',
  sunrise: 'nullable',
  sunset: 'nullable',
  moonrise: 'nullable',
  moonset: 'nullable',
  moonPhase: 'nullable',
  solarElevation: 'number',
  ice: 'number',
  roofSnowCm: 'number',
  branchSnowCm: 'number',
  snowfallCm: 'number',
  snowHours: 'number',
  drip: 'number',
  bloom: 'number',
  autumn: 'number',
  leafFall: 'number',
  litter: 'number',
  birds: 'number',
  puddles: 'number',
  rainfallMm: 'number',
  rainHours: 'number',
  heatDays: 'number',
  date: 'date',
  month: 'calendarNumber',
  day: 'calendarNumber',
  weekday: 'calendarNumber',
  season: 'season',
  phase: 'phase',
} as const

type Field = keyof typeof fields
type Scalar = number | string | boolean | null
type Condition = (context: ConditionContext) => boolean

const calendarRanges: Partial<Record<Field, readonly [number, number]>> = {
  month: [1, 12],
  day: [1, 31],
  weekday: [1, 7],
}

const comparisons = {
  lt: (value: number, expected: number) => value < expected,
  lte: (value: number, expected: number) => value <= expected,
  gt: (value: number, expected: number) => value > expected,
  gte: (value: number, expected: number) => value >= expected,
}

export function validateCondition(value: unknown): void {
  compileCondition(value)
}

export function compileCondition(value: unknown): Condition {
  return compile(value, { nodes: 0 }, 1)
}

export function matchesCondition(value: unknown, context: ConditionContext): boolean {
  try {
    return compileCondition(value)(context)
  } catch {
    return false
  }
}

function requireValid(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(`Некорректное условие. ${message}.`)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function ownValue(value: object, key: string | number): unknown {
  const property = Object.getOwnPropertyDescriptor(value, key)
  requireValid(property && Object.hasOwn(property, 'value'), 'Ожидается обычное поле JSON')
  return property.value
}

function compile(value: unknown, budget: { nodes: number }, depth: number): Condition {
  budget.nodes += 1
  requireValid(depth <= MAX_DEPTH && budget.nodes <= MAX_NODES, 'Превышен предел вложенности или размера')
  requireValid(isRecord(value), 'Ожидается объект')

  const keys = Object.keys(value)
  if (keys.length === 1) {
    switch (keys[0]) {
      case 'all':
      case 'any': {
        const mode = keys[0]
        const children = ownValue(value, mode)
        requireValid(Array.isArray(children) && children.length >= 1 && children.length <= MAX_CHILDREN,
          'Для all или any нужен список из 1–16 условий')
        const nodes = Array.from({ length: children.length }, (_, i) =>
          compile(ownValue(children, i), budget, depth + 1))
        return mode === 'all'
          ? (context) => nodes.every((node) => node(context))
          : (context) => nodes.some((node) => node(context))
      }
      case 'not': {
        const node = compile(ownValue(value, 'not'), budget, depth + 1)
        return (context) => !node(context)
      }
      case 'time':
        return compileTime(ownValue(value, 'time'))
    }
  }

  requireValid(keys.length === 3 && ['field', 'op', 'value'].every((key) => keys.includes(key)),
    'Ожидаются поля field, op и value или один логический оператор')
  return compileComparison(ownValue(value, 'field'), ownValue(value, 'op'), ownValue(value, 'value'))
}

function compileTime(value: unknown): Condition {
  requireValid(isRecord(value) && Object.keys(value).length === 2, 'Для time нужны поля from и to')
  const from = parseMinute(ownValue(value, 'from'), false)
  const to = parseMinute(ownValue(value, 'to'), true)
  requireValid(from !== to, 'Начало и конец интервала должны различаться')
  return ({ date }) => {
    const minute = date.getUTCHours() * 60 + date.getUTCMinutes()
    return from < to ? minute >= from && minute < to : minute >= from || minute < to
  }
}

function parseMinute(value: unknown, end: boolean): number {
  if (end && value === '24:00') return 24 * 60
  requireValid(typeof value === 'string' && value.length === 5 && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value),
    'Время должно быть задано как ЧЧ:ММ')
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
}

function compileComparison(name: unknown, op: unknown, value: unknown): Condition {
  requireValid(typeof name === 'string' && Object.hasOwn(fields, name), 'Неизвестное поле')
  const field = name as Field
  requireValid(typeof op === 'string', 'Ожидается строковый оператор сравнения')

  if (op === 'eq' || op === 'ne' || op === 'in') {
    let values: Scalar[]
    if (op === 'in') {
      requireValid(Array.isArray(value) && value.length >= 1 && value.length <= MAX_LIST,
        'Для in нужен список из 1–32 значений')
      values = Array.from({ length: value.length }, (_, i) => checkLiteral(field, ownValue(value, i)))
    } else {
      values = [checkLiteral(field, value)]
    }
    return (context) => {
      const actual = readField(field, context)
      if (actual === undefined || (typeof actual === 'number' && !Number.isFinite(actual))) return false
      const found = values.some((expected) => {
        if (field === 'date' && typeof actual === 'string' && typeof expected === 'string' && expected.length === 5) {
          return actual.slice(5) === expected
        }
        return actual === expected
      })
      return op === 'ne' ? !found : found
    }
  }

  requireValid(op === 'between' || Object.hasOwn(comparisons, op), 'Неизвестный оператор сравнения')
  if (op === 'between') {
    requireValid(Array.isArray(value) && value.length === 2, 'Для between нужны две границы')
    const min = checkNumber(field, ownValue(value, 0))
    const max = checkNumber(field, ownValue(value, 1))
    requireValid(min <= max, 'Нижняя граница диапазона больше верхней')
    return (context) => {
      const actual = readField(field, context)
      return typeof actual === 'number' && actual >= min && actual <= max
    }
  }

  const expected = checkNumber(field, value)
  const compare = comparisons[op as keyof typeof comparisons]
  return (context) => {
    const actual = readField(field, context)
    return typeof actual === 'number' && Number.isFinite(actual) && compare(actual, expected)
  }
}

function checkNumber(field: Field, value: unknown): number {
  const kind = fields[field]
  requireValid(kind === 'number' || kind === 'nullable' || kind === 'calendarNumber',
    'Числовое сравнение неприменимо к этому полю')
  requireValid(typeof value === 'number' && Number.isFinite(value), 'Ожидается конечное число')
  const range = calendarRanges[field]
  requireValid(!range || (Number.isInteger(value) && value >= range[0] && value <= range[1]),
    'Значение вне календарного диапазона')
  return value
}

function checkLiteral(field: Field, value: unknown): Scalar {
  switch (fields[field]) {
    case 'nullable':
      if (value === null) return value
      return checkNumber(field, value)
    case 'number':
    case 'calendarNumber':
      return checkNumber(field, value)
    case 'boolean':
      requireValid(typeof value === 'boolean', 'Ожидается true или false')
      return value
    case 'string':
      requireValid(typeof value === 'string' && value.length <= 120, 'Ожидается строка до 120 символов')
      return value
    case 'source':
      requireValid(value === 'mock' || value === 'synthetic' || value === 'openmeteo' || value === 'owm',
        'Неизвестный источник погоды')
      return value
    case 'season':
      requireValid(value === 'winter' || value === 'spring' || value === 'summer' || value === 'autumn',
        'Неизвестный сезон')
      return value
    case 'phase':
      requireValid(value === 'day' || value === 'night' || value === 'twilight', 'Неизвестная фаза суток')
      return value
    case 'date':
      requireValid(typeof value === 'string' && /^(?:\d{4}-)?\d{2}-\d{2}$/.test(value),
        'Дата должна быть задана как ММ-ДД или ГГГГ-ММ-ДД')
      const isoDate = value.length === 5 ? `2000-${value}` : value
      const date = new Date(`${isoDate}T00:00:00Z`)
      requireValid(Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === isoDate,
        'Такой календарной даты нет')
      return value
  }
}

function readField(field: Field, context: ConditionContext): Scalar | undefined {
  const { date, snapshot, solarElevation } = context
  switch (field) {
    case 'date':
      return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : undefined
    case 'month':
      return date.getUTCMonth() + 1
    case 'day':
      return date.getUTCDate()
    case 'weekday':
      return date.getUTCDay() || (Number.isFinite(date.getTime()) ? 7 : undefined)
    case 'season':
      return seasonFor(date, snapshot.lat)
    case 'phase':
      if (!Number.isFinite(solarElevation)) return undefined
      if (solarElevation >= -0.833) return 'day'
      return solarElevation >= -6 ? 'twilight' : 'night'
    case 'solarElevation':
    case 'ice':
    case 'roofSnowCm':
    case 'branchSnowCm':
    case 'snowfallCm':
    case 'snowHours':
    case 'drip':
    case 'bloom':
    case 'autumn':
    case 'leafFall':
    case 'litter':
    case 'birds':
    case 'puddles':
    case 'rainfallMm':
    case 'rainHours':
    case 'heatDays':
      return context[field]
    default:
      return snapshot[field]
  }
}
