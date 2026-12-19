import type { DailyPoint, HourlyPoint, SceneParams, WeatherSnapshot } from '../types.ts'
import { catalogScenarios } from '../../mocks/catalog.ts'
import { clamp01, fbm2, lerp, SNOW_CM_PER_WATER_MM } from '../../core/math.ts'
import { solarPosition, sunTimes } from '../solar.ts'
import { resolveSnowMix, unixToLocalDate, type WeatherProvider } from './types.ts'

/**
 * Провайдер моков.
 *
 * Это не заглушка на неделю, а основной инструмент разработки: процедурную
 * сцену невозможно тюнить, не имея возможности выставить любую погоду
 * по желанию. Ждать настоящей метели при −14 °C и видимости 200 м, чтобы
 * проверить иней, — не вариант.
 *
 * Сценарии загружаются из src/mocks/scenarios/ и каталога WMO.
 * Каждый сценарий описывает текущее состояние
 * (это то, что реально нужно автору), а почасовой и суточный ряды достраиваются
 * вокруг него правдоподобно — иначе сценарии пришлось бы писать на сотни строк.
 */

export interface ScenarioCurrent {
  tempC: number
  feelsLikeC?: number
  dewPointC?: number
  humidity?: number
  pressureHpa?: number
  windMs: number
  windDirDeg?: number
  gustMs?: number
  visibilityM?: number
  uvIndex?: number
  shortwaveWm2?: number
  cape?: number
  snowDepthM?: number | null
  freezingLevelM?: number | null
  cloudLow: number
  cloudMid: number
  cloudHigh: number
  cloudTotal?: number
  precipMmH?: number
  rainMmH?: number
  snowCmH?: number
  precipProb?: number
  snowMix?: number
  code: number
}

export interface ScenarioFile {
  landscapeWeek?: { month: number; meanC: number; windMs: number; rainAgo?: number }
  id: string
  /** Человекочитаемое имя для dev-панели */
  label: string
  description?: string
  /**
   * Солнечное время в часах (12 = солнечный полдень).
   * Если задано, момент времени замораживается так, чтобы солнце стояло
   * именно там. Это единственный надёжный способ воспроизвести «золотой час»
   * в любой день: привязка к календарному времени работала бы по-разному
   * летом и зимой.
   */
  solarHour?: number
  current: ScenarioCurrent
  /** Суточная амплитуда температуры для достройки hourly, °C. */
  diurnalAmplitudeC?: number
  /** Сид для детерминированной достройки рядов. */
  seed?: number
  /**
   * Жёсткие переопределения параметров сцены.
   *
   * Нужны для полной воспроизводимости: `solarHour` задаёт солнечное время,
   * но высота солнца зависит ещё и от склонения, то есть от реальной даты.
   * Поэтому сценарий «золотой час» переопределяет `solarElevation` напрямую
   * и выглядит одинаково в июне и в декабре.
   */
  overrides?: Partial<SceneParams>
}

export interface MockOptions {
  latitude: number
  longitude: number
  locationName: string
  scenarioId: string
}

const modules = import.meta.glob<Record<string, unknown>>('../../mocks/scenarios/*.json', {
  eager: true,
  import: 'default',
})

function loadBuiltInScenarios(): ScenarioFile[] {
  const out: ScenarioFile[] = []
  for (const [path, mod] of Object.entries(modules)) {
    const raw = (mod ?? {}) as Record<string, unknown>
    const id =
      typeof raw['id'] === 'string'
        ? (raw['id'] as string)
        : /([^/]+)\.json$/.exec(path)?.[1] ?? path
    out.push({ ...(raw as unknown as ScenarioFile), id })
  }
  return out.concat(catalogScenarios).sort((a, b) => a.id.localeCompare(b.id))
}

const builtInScenarios = loadBuiltInScenarios()
const extensionScenarios = new Map<string, ScenarioFile>()

/** Все сценарии, отсортированные по id. */
export function allScenarios(): ScenarioFile[] {
  return builtInScenarios.concat([...extensionScenarios.values()]).sort((a, b) => a.id.localeCompare(b.id))
}

export function getScenario(id: string): ScenarioFile | undefined {
  return extensionScenarios.get(id) ?? builtInScenarios.find((s) => s.id === id)
}

/** Добавляет сценарий, уже проверенный загрузчиком JSON. */
export function addScenarioExtension(scenario: ScenarioFile): void {
  if (getScenario(scenario.id)) throw new Error(`Сценарий с id «${scenario.id}» уже существует`)
  extensionScenarios.set(scenario.id, Object.freeze(scenario))
}

export class MockProvider implements WeatherProvider {
  readonly id = 'mock' as const

  private last: ScenarioFile | null = null

  constructor(private opts: MockOptions) {}

  setScenario(id: string): void {
    this.opts.scenarioId = id
  }

  get scenarioId(): string {
    return this.opts.scenarioId
  }

  /**
   * Жёсткие переопределения текущего сценария.
   * Применяются ПОСЛЕ derive и ПОСЛЕ сглаживания, поэтому сценарий всегда
   * выглядит ровно так, как задумано, независимо от реальной даты и погоды.
   */
  currentOverrides(): Partial<SceneParams> {
    return this.last?.overrides ?? {}
  }

  async fetch(now: number): Promise<WeatherSnapshot> {
    const scenario = getScenario(this.opts.scenarioId) ?? builtInScenarios[0]
    if (!scenario) {
      throw new Error('Не найдено ни одного сценария в src/mocks/scenarios/')
    }
    this.last = scenario
    return expandScenario(scenario, {
      lat: this.opts.latitude,
      lon: this.opts.longitude,
      locationName: this.opts.locationName,
      realNow: now,
    })
  }
}

export interface ExpandOptions {
  lat: number
  lon: number
  locationName: string
  /** Реальный текущий момент, unix sec UTC. */
  realNow: number
}

/**
 * Достраивает сценарий до полного WeatherSnapshot.
 *
 * Момент времени: если у сценария задан `solarHour`, берём солнечный полдень
 * для этих координат (из sunTimes, то есть с учётом уравнения времени) и
 * сдвигаем от него. Это даёт точную высоту солнца, а не приближённую.
 */
export function expandScenario(s: ScenarioFile, opts: ExpandOptions): WeatherSnapshot {
  const { lat, lon, locationName } = opts
  const week = s.landscapeWeek
  let asOf = opts.realNow
  if (week) {
    const month = (week.month - 1 + (lat < 0 ? 6 : 0)) % 12
    asOf = Date.UTC(new Date(asOf * 1000).getUTCFullYear(), month, 15, 12) / 1000
  }
  if (typeof s.solarHour === 'number') {
    const st = sunTimes(asOf, lat, lon)
    asOf = st.solarNoon + (s.solarHour - 12) * 3600
  }
  // Системная зона используется в демо. Реальные провайдеры получают смещение из API.
  const tzOffsetSec = -new Date(asOf * 1000).getTimezoneOffset() * 60

  const c = s.current
  const humidity = clamp01(c.humidity ?? (c.dewPointC !== undefined ? 0.9 : 0.75))
  const tempC = c.tempC
  const dewPointC = c.dewPointC ?? approxDewPoint(tempC, humidity)
  const precipMmH = Math.max(0, c.precipMmH ?? 0)
  const code = c.code
  const snowMix = clamp01(c.snowMix ?? resolveSnowMix(c.snowCmH ?? null, precipMmH, tempC, code))
  const snowCmH = precipMmH * snowMix * SNOW_CM_PER_WATER_MM
  const cloudTotal = clamp01(
    c.cloudTotal ?? Math.min(1, c.cloudLow * 0.5 + c.cloudMid * 0.3 + c.cloudHigh * 0.2 + 0.05),
  )

  const amp = s.diurnalAmplitudeC ?? defaultAmplitude(cloudTotal, humidity, precipMmH)
  const seed = s.seed ?? 1337

  const hourStart = Math.floor((asOf + tzOffsetSec) / 3600) * 3600 - tzOffsetSec
  const localHourOf = (t: number) => (((t + tzOffsetSec) % 86400) + 86400) % 86400 / 3600
  // Суточный минимум около 05:00, максимум около 15:00 местного времени.
  const diurnal = (t: number) => {
    const hoursSinceMin = (localHourOf(t) + 19) % 24
    const phase = hoursSinceMin <= 10 ? hoursSinceMin / 10 : 1 + (hoursSinceMin - 10) / 14
    return -Math.cos(phase * Math.PI) * 0.5
  }
  const tempVariation = (t: number) => diurnal(t) + (fbm2(t / 43200, 0.25, 4, seed) - 0.5) * 0.5
  const currentVariation = tempVariation(hourStart)

  const sampleHour = (t: number): HourlyPoint => {
    const localHour = localHourOf(t)
    const hourTemp = tempC + (tempVariation(t) - currentVariation) * amp
    const precipDrift = fbm2(t / 7200, 3.7, 3, seed + 11)
    const hourPrecipMm = precipMmH * (0.35 + precipDrift * 1.3)
    const cloudDrift = fbm2(t / 21600, 8.1, 3, seed + 23)
    const hourCloud = clamp01(cloudTotal * (0.6 + cloudDrift * 0.8))
    const windDrift = fbm2(t / 10800, 12.3, 3, seed + 31)

    return {
      t,
      tempC: hourTemp,
      feelsLikeC: hourTemp - Math.max(0, c.windMs * 0.25),
      dewPointC: Math.min(hourTemp, dewPointC + (hourTemp - tempC) * 0.4),
      precipMmH: hourPrecipMm,
      snowMix,
      precipProb: clamp01((c.precipProb ?? (precipMmH > 0 ? 0.8 : 0.1)) * (0.7 + cloudDrift * 0.6)),
      cloud: hourCloud,
      visibilityM: Math.max(50, (c.visibilityM ?? 20000) * (0.5 + cloudDrift)),
      windMs: Math.max(0, c.windMs * (0.6 + windDrift * 0.8)),
      windDirDeg: ((c.windDirDeg ?? 250) + (windDrift - 0.5) * 40 + 360) % 360,
      gustMs: Math.max(0, (c.gustMs ?? c.windMs * 1.5) * (0.6 + windDrift * 0.9)),
      code,
      uvIndex: Math.max(0, (c.uvIndex ?? 0) * Math.max(0, Math.sin(((localHour - 6) / 12) * Math.PI))),
    }
  }

  const hourly: HourlyPoint[] = []
  for (let i = -6; i < 42; i++) hourly.push(sampleHour(hourStart + i * 3600))

  /* ---- Суточный ряд на 7 дней ---- */
  const daily: DailyPoint[] = []
  const dayStart = Math.floor((asOf + tzOffsetSec) / 86400) * 86400 - tzOffsetSec
  for (let i = 0; i < 7; i++) {
    const t = dayStart + i * 86400
    const st = sunTimes(t + 43200, lat, lon)
    const hours = Array.from({ length: 24 }, (_, hour) => sampleHour(t + hour * 3600))
    daily.push({
      date: unixToLocalDate(t, tzOffsetSec),
      code,
      tMinC: Math.min(...hours.map(h => h.tempC)),
      tMaxC: Math.max(...hours.map(h => h.tempC)),
      uvMax: Math.max(...hours.map(h => h.uvIndex)),
      precipSumMm: hours.reduce((sum, h) => sum + h.precipMmH, 0),
      snowSumCm: hours.reduce((sum, h) => sum + h.precipMmH * h.snowMix * SNOW_CM_PER_WATER_MM, 0),
      sunrise: st.sunrise ?? 0,
      sunset: st.sunset ?? 0,
      moonPhase: null,
    })
  }

  const sun = sunTimes(asOf, lat, lon)
  const sunElevation = s.overrides?.solarElevation ?? solarPosition(asOf, lat, lon).rawElevation
  return {
    asOf,
    tzOffsetSec,
    lat,
    lon,
    locationName,
    source: 'mock',
    ...(week ? {
      temperatureHistory: Array.from({ length: 168 }, (_, i) => {
        const age = 167 - i
        return {
          t: (Math.floor(asOf / 3600) - age) * 3600,
          tempC: week.meanC + 4 * Math.cos(age * Math.PI / 12),
          windMs: week.windMs,
          rainMm: age === week.rainAgo ? 9 : 0,
        }
      }),
    } : {}),
    stale: false,

    tempC,
    feelsLikeC: c.feelsLikeC ?? tempC - Math.max(0, c.windMs * 0.25),
    dewPointC,
    pressureHpa: c.pressureHpa ?? 1013,
    humidity,
    windMs: Math.max(0, c.windMs),
    windDirDeg: ((c.windDirDeg ?? 250) % 360 + 360) % 360,
    gustMs: Math.max(0, c.gustMs ?? c.windMs * 1.5),
    visibilityM: Math.max(0, c.visibilityM ?? 20000),
    uvIndex: Math.max(0, c.uvIndex ?? 0),
    shortwaveWm2: Math.max(0, c.shortwaveWm2 ?? approxShortwave(cloudTotal, sunElevation)),
    cape: Math.max(0, c.cape ?? 0),
    snowDepthM: c.snowDepthM ?? null,
    freezingLevelM: c.freezingLevelM ?? null,

    cloudLow: clamp01(c.cloudLow),
    cloudMid: clamp01(c.cloudMid),
    cloudHigh: clamp01(c.cloudHigh),
    cloudTotal,

    precipMmH,
    rainMmH: Math.max(0, c.rainMmH ?? precipMmH * (1 - snowMix)),
    snowCmH,
    precipProb: clamp01(c.precipProb ?? (precipMmH > 0 ? 0.85 : 0.05)),
    snowMix,

    code,
    isDay: sunElevation >= -0.833,

    sunrise: sun.sunrise,
    sunset: sun.sunset,
    moonrise: null,
    moonset: null,
    moonPhase: null,

    hourly,
    daily,
  }
}

/* ------------------------------------------------------------------ */
/* Вспомогательные приближения                                         */
/* ------------------------------------------------------------------ */

/**
 * Суточная амплитуда по умолчанию.
 * Ясный сухой день даёт разброс 10-12 °C, сплошная облачность с осадками —
 * 2-3 °C. Это физика, а не косметика: без неё ночные сценарии выглядели бы
 * неправдоподобно в почасовой ленте.
 */
function defaultAmplitude(cloudTotal: number, humidity: number, precipMmH: number): number {
  const base = lerp(11, 2.5, cloudTotal)
  const damp = 1 - 0.3 * humidity - Math.min(0.3, precipMmH * 0.05)
  return Math.max(1.5, base * damp)
}

function approxDewPoint(tempC: number, humidity01: number): number {
  // Магнус, упрощённо. Точная версия в core/math.ts.
  const h = Math.max(0.01, humidity01)
  const g = Math.log(h) + (17.625 * tempC) / (243.04 + tempC)
  return (243.04 * g) / (17.625 - g)
}

function approxShortwave(cloudTotal: number, elevation: number): number {
  const elev = Math.max(0, Math.sin(elevation * Math.PI / 180))
  return 1000 * elev * (1 - 0.75 * Math.pow(cloudTotal, 1.5))
}
