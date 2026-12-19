import { addScenarioExtension, getScenario, type ScenarioCurrent } from '../data/providers/mock.ts'
import type { SceneParams } from '../data/types.ts'
import { wmo } from '../data/wmo.ts'

type Range = readonly [min: number, max: number]
const unitInterval = [0, 1] as const
const degrees = [0, 360] as const
const hours = [0, 24] as const
const elevation = [-90, 90] as const
const temperature = [-100, 100] as const

const currentRanges = {
  tempC: temperature,
  feelsLikeC: temperature,
  dewPointC: temperature,
  humidity: unitInterval,
  pressureHpa: [200, 1100],
  windMs: [0, 150],
  windDirDeg: degrees,
  gustMs: [0, 150],
  visibilityM: [0, 200_000],
  uvIndex: [0, 30],
  shortwaveWm2: [0, 1500],
  cape: [0, 15_000],
  snowDepthM: [0, 30],
  freezingLevelM: [-5000, 20_000],
  cloudLow: unitInterval,
  cloudMid: unitInterval,
  cloudHigh: unitInterval,
  cloudTotal: unitInterval,
  precipMmH: [0, 500],
  rainMmH: [0, 500],
  snowCmH: [0, 350],
  precipProb: unitInterval,
  snowMix: unitInterval,
  code: [0, 99],
} satisfies Record<keyof ScenarioCurrent, Range>

const overrideRanges = {
  solarElevation: elevation,
  solarAzimuth: degrees,
  moonElevation: elevation,
  moonAzimuth: degrees,
  moonPhase: unitInterval,
  moonIllum: unitInterval,
  daylight: unitInterval,
  localHours: hours,
  cloudLow: unitInterval,
  cloudMid: unitInterval,
  cloudHigh: unitInterval,
  cloudTotal: unitInterval,
  precipNorm: unitInterval,
  snowMix: unitInterval,
  windNorm: unitInterval,
  gustNorm: unitInterval,
  windDirDeg: degrees,
  fogNorm: unitInterval,
  tempNorm: unitInterval,
  coldFactor: unitInterval,
  heatFactor: unitInterval,
  condensation: unitInterval,
  stormNorm: unitInterval,
  sunStrength: unitInterval,
  humidity: unitInterval,
} satisfies Record<keyof SceneParams, Range>

const fields = new Set(['type', 'id', 'label', 'base', 'current', 'solarHour', 'overrides'])
const idPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const invalidLabel = /[<>&"'\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u

/** Регистрирует один разобранный JSON-сценарий на время работы приложения. */
export function registerWeather(data: unknown): void {
  const record = jsonObject(data, 'Сценарий')
  if (Object.keys(record).some(key => !fields.has(key))) throw new Error('Неизвестное поле сценария')
  if (record.type !== 'weather') throw new Error('Поле type должно содержать weather')

  const id = parseId(record.id, 'id')
  const baseId = parseId(record.base, 'base')
  const base = getScenario(baseId)
  if (!base) throw new Error(`Базовый сценарий «${baseId}» не найден`)

  if (typeof record.label !== 'string' || record.label.length > 80 ||
      !record.label.trim() || invalidLabel.test(record.label)) {
    throw new Error('Поле label должно содержать от 1 до 80 символов обычного текста')
  }

  const current = boundedFields(record.current, 'current', currentRanges)
  if (typeof current.code === 'number' &&
      (!Number.isInteger(current.code) || wmo(current.code) === wmo(-1))) {
    throw new Error('Поле current.code должно содержать поддерживаемый код WMO')
  }

  const hasSolarHour = Object.hasOwn(record, 'solarHour')
  const solarHour = hasSolarHour ? boundedNumber(record.solarHour, 'solarHour', hours) : base.solarHour
  const overrides = { ...base.overrides }
  if (hasSolarHour) {
    delete overrides.solarElevation
    delete overrides.solarAzimuth
  }
  if (Object.hasOwn(record, 'overrides')) {
    Object.assign(overrides, boundedFields(record.overrides, 'overrides', overrideRanges))
  }

  addScenarioExtension({
    id,
    label: record.label.trim(),
    solarHour,
    seed: base.seed,
    diurnalAmplitudeC: base.diurnalAmplitudeC,
    current: Object.freeze({ ...base.current, ...current }),
    overrides: Object.freeze(overrides),
  })
}

function jsonObject(value: unknown, name: string): Record<string, unknown> {
  if (!value || typeof value !== 'object') throw new Error(`${name}: ожидается объект JSON`)
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) {
    throw new Error(`${name}: ожидается объект JSON`)
  }
  const entries = Object.getOwnPropertyDescriptors(value)
  const result: Record<string, unknown> = Object.create(null)
  for (const key of Reflect.ownKeys(entries)) {
    if (typeof key !== 'string' || !entries[key]?.enumerable || !Object.hasOwn(entries[key], 'value')) {
      throw new Error(`${name}: допускаются только поля JSON`)
    }
    result[key] = entries[key].value
  }
  return result
}

function parseId(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length > 64 || !idPattern.test(value)) {
    throw new Error(`${name}: используйте строчные латинские буквы, цифры и дефисы`)
  }
  return value
}

function boundedNumber(value: unknown, name: string, [min, max]: Range): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name}: ожидается число от ${min} до ${max}`)
  }
  return value
}

function boundedFields(
  data: unknown,
  name: string,
  ranges: Record<string, Range>,
): Record<string, number | null> {
  const record = jsonObject(data, name)
  const result: Record<string, number | null> = Object.create(null)
  for (const [key, value] of Object.entries(record)) {
    if (!Object.hasOwn(ranges, key)) throw new Error(`${name}: неизвестное поле`)
    const nullable = name === 'current' && (key === 'snowDepthM' || key === 'freezingLevelM')
    result[key] = value === null && nullable ? null : boundedNumber(value, `${name}.${key}`, ranges[key]!)
  }
  return result
}
