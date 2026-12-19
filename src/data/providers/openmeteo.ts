import type { DailyPoint, HourlyPoint, WeatherSnapshot } from '../types.ts'
import { clamp01, dewPointFromHumidity } from '../../core/math.ts'
import {
  num,
  numOrNull,
  resolveSnowMix,
  series,
  timeSeries,
  unixToLocalDate,
  type WeatherProvider,
} from './types.ts'

/**
 * Провайдер Open-Meteo. Основной.
 *
 * Почему именно он:
 *   - ключ не нужен вообще (apikey требуется только для коммерческого
 *     использования выделенных ресурсов), значит виджет работает сразу
 *     после установки, без регистрации и карты;
 *   - отдаёт `cloud_cover_low/mid/high` — три слоя облачности, что ровно
 *     ложится на наш трёхслойный параллакс. У OWM есть только суммарная;
 *   - `snow_depth`, `freezing_level_height`, `cape`, почасовые `visibility`
 *     и `dew_point`, `uv_index`, `moon_phase`, прогноз до 16 дней.
 *
 * Запрос делается напрямую fetch'ем из страницы: секретов в URL нет, а
 * виртуальный хост плагина WebView2 даёт secure context. CORS у Open-Meteo
 * открыт — проверено в spike (ответ за 327 мс).
 */

const ENDPOINT = 'https://api.open-meteo.com/v1/forecast'
const HISTORY_DAYS = 7
const SECONDS_PER_DAY = 86400

const CURRENT_FIELDS = [
  'temperature_2m',
  'relative_humidity_2m',
  'apparent_temperature',
  'dew_point_2m',
  'precipitation',
  'rain',
  'showers',
  'snowfall',
  'weather_code',
  'cloud_cover',
  'cloud_cover_low',
  'cloud_cover_mid',
  'cloud_cover_high',
  'visibility',
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_gusts_10m',
  'pressure_msl',
  'uv_index',
  'shortwave_radiation',
  'cape',
  'snow_depth',
  'freezing_level_height',
  'is_day',
].join(',')

const HOURLY_FIELDS = [
  'temperature_2m',
  'apparent_temperature',
  'dew_point_2m',
  'relative_humidity_2m',
  'precipitation',
  'rain',
  'showers',
  'snowfall',
  'precipitation_probability',
  'weather_code',
  'cloud_cover',
  'cloud_cover_low',
  'cloud_cover_mid',
  'cloud_cover_high',
  'visibility',
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_gusts_10m',
  'uv_index',
].join(',')

const DAILY_FIELDS = [
  'weather_code',
  'temperature_2m_max',
  'temperature_2m_min',
  'apparent_temperature_max',
  'apparent_temperature_min',
  'uv_index_max',
  'precipitation_sum',
  'precipitation_probability_max',
  'snowfall_sum',
  'sunrise',
  'sunset',
  'moonrise',
  'moonset',
  'moon_phase',
  'wind_speed_10m_max',
  'wind_gusts_10m_max',
  'wind_direction_10m_dominant',
].join(',')

export interface OpenMeteoOptions {
  latitude: number
  longitude: number
  locationName: string
  /** Сколько суток прогноза брать. 7 достаточно для ленты и hover-блока. */
  forecastDays?: number
  /** Таймаут запроса, мс. */
  timeoutMs?: number
  /** Override базового URL — нужен для тестов и для зеркала. */
  endpoint?: string
}

export function buildOpenMeteoUrl(opts: OpenMeteoOptions): string {
  const days = Math.max(1, Math.min(16, Math.trunc(num(opts.forecastDays, 7))))
  const params = new URLSearchParams({
    latitude: String(opts.latitude),
    longitude: String(opts.longitude),
    // unixtime убирает всю неоднозначность парсинга локальных ISO-строк:
    // приходим сразу к epoch-секундам и не зависим от часового пояса машины.
    timeformat: 'unixtime',
    timezone: 'auto',
    temperature_unit: 'celsius',
    wind_speed_unit: 'ms',
    precipitation_unit: 'mm',
    forecast_days: String(days),
    past_days: String(HISTORY_DAYS),
    current: CURRENT_FIELDS,
    hourly: HOURLY_FIELDS,
    daily: DAILY_FIELDS,
  })
  return `${opts.endpoint ?? ENDPOINT}?${params.toString()}`
}

export class OpenMeteoProvider implements WeatherProvider {
  readonly id = 'openmeteo' as const

  constructor(private opts: OpenMeteoOptions) {}

  async fetch(_now: number): Promise<WeatherSnapshot> {
    const url = buildOpenMeteoUrl(this.opts)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.opts.timeoutMs ?? 12000)
    let text: string
    try {
      const res = await fetch(url, { signal: controller.signal, cache: 'no-store' })
      if (!res.ok) {
        throw new Error(`Open-Meteo HTTP ${res.status} ${res.statusText}`)
      }
      text = await res.text()
    } finally {
      clearTimeout(timer)
    }
    return parseOpenMeteo(text, this.opts.locationName)
  }
}

/** Разбор ответа. Вынесен из класса, чтобы его можно было тестировать на фикстурах. */
export function parseOpenMeteo(text: string, locationName: string): WeatherSnapshot {
  let raw: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('ожидался JSON-объект')
    }
    raw = parsed as Record<string, unknown>
  } catch (err) {
    throw new Error(`Open-Meteo: невалидный JSON — ${String(err)}`)
  }

  if (raw['error'] === true || typeof raw['reason'] === 'string') {
    throw new Error(`Open-Meteo API error: ${String(raw['reason'] ?? 'unknown')}`)
  }

  const cur = (raw['current'] ?? {}) as Record<string, unknown>
  const hourlyRaw = (raw['hourly'] ?? {}) as Record<string, unknown>
  const dailyRaw = (raw['daily'] ?? {}) as Record<string, unknown>

  const tzOffsetSec = num(raw['utc_offset_seconds'], 0)
  const lat = num(raw['latitude'], 0)
  const lon = num(raw['longitude'], 0)

  const asOf = num(cur['time'], Math.floor(Date.now() / 1000))
  const todayStart = Math.floor((asOf + tzOffsetSec) / SECONDS_PER_DAY) * SECONDS_PER_DAY - tzOffsetSec
  const historyStart = asOf - HISTORY_DAYS * SECONDS_PER_DAY

  const tempC = num(cur['temperature_2m'], 0)
  const humidityRaw = num(cur['relative_humidity_2m'], 50)
  const humidity = clamp01(humidityRaw / 100)
  const dewPointC = numOrNull(cur['dew_point_2m']) ?? dewPointFromHumidity(tempC, humidity)

  const interval = num(cur['interval'], 3600)
  const hourlyFactor = interval > 0 ? 3600 / interval : 1
  const precipMmH = Math.max(0, num(cur['precipitation'], 0)) * hourlyFactor
  const rainMmH = (Math.max(0, num(cur['rain'], 0)) + Math.max(0, num(cur['showers'], 0))) * hourlyFactor
  const snow = numOrNull(cur['snowfall'])
  const snowCmH = snow === null ? null : Math.max(0, snow) * hourlyFactor
  const code = num(cur['weather_code'], 3)

  const cloudLow = clamp01(num(cur['cloud_cover_low'], 0) / 100)
  const cloudMid = clamp01(num(cur['cloud_cover_mid'], 0) / 100)
  const cloudHigh = clamp01(num(cur['cloud_cover_high'], 0) / 100)
  // Суммарная облачность — из ответа, а не как максимум слоёв: модель считает
  // её по перекрытию, и сумма слоёв дала бы завышенное значение.
  const cloudTotal = clamp01(num(cur['cloud_cover'], (cloudLow + cloudMid + cloudHigh) * 40) / 100)

  /* ---- hourly ---- */
  const hTime = timeSeries(hourlyRaw)
  const hTemp = series(hourlyRaw, 'temperature_2m', NaN)
  const hFeel = series(hourlyRaw, 'apparent_temperature', NaN)
  const hDew = series(hourlyRaw, 'dew_point_2m', NaN)
  const hRh = series(hourlyRaw, 'relative_humidity_2m', humidityRaw)
  const hPrecip = series(hourlyRaw, 'precipitation', 0)
  const hRain = series(hourlyRaw, 'rain', NaN)
  const hShowers = series(hourlyRaw, 'showers', NaN)
  const hSnow = series(hourlyRaw, 'snowfall', NaN)
  const hProb = series(hourlyRaw, 'precipitation_probability', 0)
  const hCode = series(hourlyRaw, 'weather_code', code)
  const hCloud = series(hourlyRaw, 'cloud_cover', cloudTotal * 100)
  const hCloudLow = series(hourlyRaw, 'cloud_cover_low', cloudLow * 100)
  const hVis = series(hourlyRaw, 'visibility', num(cur['visibility'], 20000))
  const hWind = series(hourlyRaw, 'wind_speed_10m', NaN)
  const currentWindMs = num(cur['wind_speed_10m'], 0)
  const hWindDir = series(hourlyRaw, 'wind_direction_10m', num(cur['wind_direction_10m'], 0))
  const hGust = series(hourlyRaw, 'wind_gusts_10m', num(cur['wind_gusts_10m'], 0))
  const hUv = series(hourlyRaw, 'uv_index', num(cur['uv_index'], 0))

  const hourly: HourlyPoint[] = []
  const temperatureHistory: NonNullable<WeatherSnapshot['temperatureHistory']> = []
  for (let i = 0; i < hTime.length; i++) {
    const t = hTime[i]!
    // timeSeries() намеренно не фильтрует: длина задаёт границу цикла, а
    // индексы всех рядов обязаны совпадать. Точку без метки времени пропускаем
    // здесь, а не там — иначе сдвинулись бы ВСЕ последующие часы.
    if (!Number.isFinite(t)) continue
    const hourTemperature = hTemp(i)
    const hourSnowfall = hSnow(i)
    const hourWindMs = hWind(i)
    if (t > historyStart && t <= asOf && Number.isFinite(hourTemperature)) {
      const point: (typeof temperatureHistory)[number] = { t, tempC: hourTemperature }
      if (Number.isFinite(hourSnowfall) && hourSnowfall >= 0) point.snowCm = hourSnowfall
      const rain = hRain(i)
      const showers = hShowers(i)
      const rainMm = rain + showers
      if (rain >= 0 && showers >= 0 && Number.isFinite(rainMm)) point.rainMm = rainMm
      if (Number.isFinite(hourWindMs) && hourWindMs >= 0) point.windMs = hourWindMs
      temperatureHistory.push(point)
    }
    if (t < todayStart) continue

    const tc = num(hourTemperature, tempC)
    const rh = clamp01(hRh(i) / 100)
    const pp = Math.max(0, hPrecip(i))
    const sc = numOrNull(Math.max(0, hourSnowfall))
    const cc = hCode(i)
    hourly.push({
      t,
      tempC: tc,
      feelsLikeC: num(hFeel(i), tc),
      dewPointC: numOrNull(hDew(i)) ?? dewPointFromHumidity(tc, rh),
      precipMmH: pp,
      snowMix: resolveSnowMix(sc, pp, tc, cc),
      precipProb: clamp01(hProb(i) / 100),
      // Для почасовой ленты достаточно суммарной облачности, но нижний слой
      // полезен, поэтому берём максимум — он ближе к «насколько серо выглядит».
      cloud: clamp01(Math.max(hCloud(i), hCloudLow(i)) / 100),
      visibilityM: Math.max(0, hVis(i)),
      windMs: Math.max(0, num(hourWindMs, currentWindMs)),
      windDirDeg: ((hWindDir(i) % 360) + 360) % 360,
      gustMs: Math.max(0, hGust(i)),
      code: Math.round(cc),
      uvIndex: Math.max(0, hUv(i)),
    })
  }

  /* ---- daily ---- */
  const dTime = timeSeries(dailyRaw)
  const dCode = series(dailyRaw, 'weather_code', code)
  const dTmax = series(dailyRaw, 'temperature_2m_max', tempC)
  const dTmin = series(dailyRaw, 'temperature_2m_min', tempC)
  const dUv = series(dailyRaw, 'uv_index_max', 0)
  const dPrecip = series(dailyRaw, 'precipitation_sum', 0)
  const dSnow = series(dailyRaw, 'snowfall_sum', 0)
  const dSunrise = series(dailyRaw, 'sunrise', 0)
  const dSunset = series(dailyRaw, 'sunset', 0)
  const dMoonPhase = series(dailyRaw, 'moon_phase', -1)

  const dMoonrise = series(dailyRaw, 'moonrise', NaN)
  const dMoonset = series(dailyRaw, 'moonset', NaN)
  const today = unixToLocalDate(asOf, tzOffsetSec)
  let todayIndex = -1
  let todayPoint: DailyPoint | undefined
  const daily: DailyPoint[] = []
  for (let i = 0; i < dTime.length; i++) {
    const t = dTime[i]!
    if (!Number.isFinite(t) || t < todayStart) continue
    const phase = dMoonPhase(i)
    const point: DailyPoint = {
      date: unixToLocalDate(t, tzOffsetSec),
      code: Math.round(dCode(i)),
      tMinC: dTmin(i),
      tMaxC: dTmax(i),
      uvMax: Math.max(0, dUv(i)),
      precipSumMm: Math.max(0, dPrecip(i)),
      snowSumCm: Math.max(0, dSnow(i)),
      sunrise: dSunrise(i) || 0,
      sunset: dSunset(i) || 0,
      // -1 означает «поле отсутствует» — сцена посчитает фазу сама.
      moonPhase: phase >= 0 && phase <= 1 ? phase : null,
    }
    daily.push(point)
    if (point.date === today) {
      todayIndex = i
      todayPoint = point
    }
  }

  const sunrise = todayPoint?.sunrise || null
  const sunset = todayPoint?.sunset || null

  // Метка вероятности указывает конец часового интервала.
  const currentHour = hourly.find(h => h.t >= asOf && h.t - asOf < 3600)
  const precipProb = currentHour?.precipProb ?? 0

  return {
    asOf,
    tzOffsetSec,
    lat,
    lon,
    locationName,
    source: 'openmeteo',
    stale: false,

    tempC,
    feelsLikeC: num(cur['apparent_temperature'], tempC),
    dewPointC,
    pressureHpa: num(cur['pressure_msl'], num(cur['surface_pressure'], 1013)),
    humidity,
    windMs: Math.max(0, currentWindMs),
    windDirDeg: ((num(cur['wind_direction_10m'], 0) % 360) + 360) % 360,
    gustMs: Math.max(0, num(cur['wind_gusts_10m'], num(cur['wind_speed_10m'], 0))),
    visibilityM: Math.max(0, num(cur['visibility'], 20000)),
    uvIndex: Math.max(0, num(cur['uv_index'], 0)),
    shortwaveWm2: Math.max(0, num(cur['shortwave_radiation'], 0)),
    cape: Math.max(0, num(cur['cape'], 0)),
    snowDepthM: numOrNull(cur['snow_depth']),
    freezingLevelM: numOrNull(cur['freezing_level_height']),

    cloudLow,
    cloudMid,
    cloudHigh,
    cloudTotal,

    precipMmH,
    rainMmH,
    snowCmH: snowCmH ?? 0,
    precipProb,
    snowMix: resolveSnowMix(snowCmH, precipMmH, tempC, code),

    code,
    isDay: num(cur['is_day'], 1) === 1,

    sunrise,
    sunset,
    moonrise: numOrNull(dMoonrise(todayIndex)) ?? null,
    moonset: numOrNull(dMoonset(todayIndex)) ?? null,
    moonPhase: todayPoint?.moonPhase ?? null,

    hourly,
    daily,
    temperatureHistory,
  }
}
