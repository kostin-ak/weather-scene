import type { DailyPoint, HourlyPoint, WeatherSnapshot } from '../types.ts'
import { clamp01, dewPointFromHumidity, precipitationSnowShare, SNOW_CM_PER_WATER_MM } from '../../core/math.ts'
import type { PlatformAdapter } from '../../platform/adapter.ts'
import type { OwmPlan } from '../../platform/adapter.ts'
import { num, numOrNull, unixToLocalDate, type WeatherProvider } from './types.ts'
import { solarPosition, sunTimes } from '../solar.ts'
import { owmIdToWmo } from '../wmo.ts'

/**
 * Провайдер OpenWeatherMap. Второй, не основной.
 *
 * Архитектурно отличается от Open-Meteo принципиально: запрос делает НЕ
 * JavaScript, а Rainmeter через RunCommand + curl.exe, складывая ответ в
 * @Resources/cache/owm.json. Этот провайдер только читает готовый файл.
 *
 * Зачем так: URL с ключом собирается подстановкой #OwmApiKey# внутри
 * WeatherScene.ini. Ключ никогда не попадает в JS-рантайм, поэтому его не
 * видно в DevTools → Network и он не может утечь в консоль. Это же снижает
 * остроту issue #18 плагина, где RainmeterAPI.Bang умеет запускать процессы:
 * секретов в web-слое просто нет.
 *
 * Поддерживает оба плана:
 *   onecall — /data/3.0/onecall, одним запросом current + minutely + hourly(48)
 *             + daily(8) + alerts;
 *   free    — /data/2.5/weather и /data/2.5/forecast двумя файлами, без карты,
 *             но без minutely и без daily-агрегатов (их считаем сами).
 */

export interface OwmOptions {
  adapter: PlatformAdapter
  locationName: string
  plan: OwmPlan
  /** Имя файла для onecall. */
  fileName?: string
  /** Имена файлов для free-плана. */
  currentFileName?: string
  forecastFileName?: string
}

export class OwmProvider implements WeatherProvider {
  readonly id = 'owm' as const

  constructor(private opts: OwmOptions) {}

  async fetch(_now: number): Promise<WeatherSnapshot> {
    if (this.opts.plan === 'onecall') {
      const raw = await this.opts.adapter.readCachedJson(this.opts.fileName ?? 'owm.json')
      if (!raw) {
        throw new Error('Кэш OWM пуст: RunCommand+curl ещё не отработал или ключ не задан')
      }
      return parseOneCall(raw, this.opts.locationName)
    }

    const [curRaw, fcRaw] = await Promise.all([
      this.opts.adapter.readCachedJson(this.opts.currentFileName ?? 'owm-current.json'),
      this.opts.adapter.readCachedJson(this.opts.forecastFileName ?? 'owm-forecast.json'),
    ])
    if (!curRaw) {
      throw new Error('Кэш OWM (current) пуст')
    }
    return parseFreeTier(curRaw, fcRaw, this.opts.locationName)
  }
}

/* ------------------------------------------------------------------ */
/* One Call 3.0                                                        */
/* ------------------------------------------------------------------ */

export function parseOneCall(text: string, locationName: string): WeatherSnapshot {
  const raw = parseJson(text, 'OWM One Call')
  if (typeof raw['cod'] !== 'undefined' && num(raw['cod'], 200) !== 200) {
    throw new Error(`OWM One Call: ${String(raw['message'] ?? `cod ${raw['cod']}`)}`)
  }

  const cur = (raw['current'] ?? {}) as Record<string, unknown>
  const hourlyRaw = Array.isArray(raw['hourly']) ? raw['hourly'] : []
  const dailyRaw = Array.isArray(raw['daily']) ? raw['daily'] : []

  const lat = num((raw['lat'] as number | undefined) ?? 0, 0)
  const lon = num((raw['lon'] as number | undefined) ?? 0, 0)
  const tzOffsetSec = num(cur['timezone_offset'] ?? raw['timezone_offset'], 0)
  const asOf = num(cur['dt'], Math.floor(Date.now() / 1000))

  const tempC = num(cur['temp'], 0)
  const humidity = clamp01(num(cur['humidity'], 50) / 100)
  const dewPointC = numOrNull(cur['dew_point']) ?? dewPointFromHumidity(tempC, humidity)
  const precipMmH = Math.max(0, num((cur['rain'] as Record<string, unknown> | undefined)?.['1h'], 0))
  const snowMmH = Math.max(0, num((cur['snow'] as Record<string, unknown> | undefined)?.['1h'], 0))
  const snowCmH = snowMmH * SNOW_CM_PER_WATER_MM
  const code = owmIdToWmo(firstWeatherId(cur))
  const cloudTotal = clamp01(num(cur['clouds'], 0) / 100)

  const hourly: HourlyPoint[] = []
  for (const itemRaw of hourlyRaw) {
    const it = itemRaw as Record<string, unknown> | null
    const t = numOrNull(it?.['dt'])
    if (!it || t === null || t <= 0) continue
    const tc = num(it['temp'], tempC)
    const hum = clamp01(num(it['humidity'], humidity * 100) / 100)
    const dp = numOrNull(it['dew_point']) ?? dewPointFromHumidity(tc, hum)
    const pp = Math.max(0, num((it['rain'] as Record<string, unknown> | undefined)?.['1h'], 0))
    const sn = Math.max(0, num((it['snow'] as Record<string, unknown> | undefined)?.['1h'], 0))
    const cid = owmIdToWmo(firstWeatherId(it))
    // One Call не отдаёт облачность по слоям — только суммарную.
    // Это главная потеря относительно Open-Meteo для нашей трёхслойной модели.
    hourly.push({
      t,
      tempC: tc,
      feelsLikeC: num(it['feels_like'], tc),
      dewPointC: dp,
      precipMmH: pp + sn,
      snowMix: precipitationSnowShare(sn, pp + sn),
      precipProb: clamp01(num(it['pop'], 0)),
      cloud: clamp01(num(it['clouds'], cloudTotal * 100) / 100),
      visibilityM: Math.max(0, num(it['visibility'], num(cur['visibility'], 10000))),
      windMs: Math.max(0, num(it['wind_speed'], 0)),
      windDirDeg: ((num(it['wind_deg'], 0) % 360) + 360) % 360,
      gustMs: Math.max(0, num(it['wind_gust'], num(it['wind_speed'], 0))),
      code: cid,
      uvIndex: Math.max(0, num(it['uvi'], 0)),
    })
  }

  const daily: DailyPoint[] = []
  for (const itemRaw of dailyRaw) {
    const it = itemRaw as Record<string, unknown> | null
    const t = numOrNull(it?.['dt'])
    if (!it || t === null || t <= 0) continue
    const temp = (it['temp'] ?? {}) as Record<string, unknown>
    daily.push({
      date: unixToLocalDate(t, tzOffsetSec),
      code: owmIdToWmo(firstWeatherId(it)),
      tMinC: num(temp['min'], tempC),
      tMaxC: num(temp['max'], tempC),
      uvMax: Math.max(0, num(it['uvi'], 0)),
      precipSumMm: Math.max(0, num(it['rain'], 0)) + Math.max(0, num(it['snow'], 0)),
      snowSumCm: Math.max(0, num(it['snow'], 0)) * SNOW_CM_PER_WATER_MM,
      sunrise: num(it['sunrise'], 0),
      sunset: num(it['sunset'], 0),
      moonPhase: numOrNull(it['moon_phase']),
    })
  }

  /*
   * moonrise/moonset в One Call 3.0 лежат в daily[], а НЕ в current —
   * в current есть только sunrise/sunset. Раньше эти поля читались из
   * current и потому всегда были null, из-за чего сцена не могла показать
   * лунный день корректно. Берём из первого суточного элемента, как и
   * moon_phase.
   */
  const today = unixToLocalDate(asOf, tzOffsetSec)
  const d0 = dailyRaw.find(item => {
    const t = numOrNull((item as Record<string, unknown> | null)?.['dt'])
    return t !== null && unixToLocalDate(t, tzOffsetSec) === today
  }) as Record<string, unknown> | undefined

  return {
    asOf,
    tzOffsetSec,
    lat,
    lon,
    locationName,
    source: 'owm',
    stale: false,

    tempC,
    feelsLikeC: num(cur['feels_like'], tempC),
    dewPointC,
    pressureHpa: num(cur['pressure'], 1013),
    humidity,
    windMs: Math.max(0, num(cur['wind_speed'], 0)),
    windDirDeg: ((num(cur['wind_deg'], 0) % 360) + 360) % 360,
    gustMs: Math.max(0, num(cur['wind_gust'], num(cur['wind_speed'], 0))),
    visibilityM: Math.max(0, num(cur['visibility'], 10000)),
    uvIndex: Math.max(0, num(cur['uvi'], 0)),
    // One Call не отдаёт коротковолновую радиацию — сцена перейдёт на
    // запасную оценку от daylight и облачности.
    shortwaveWm2: 0,
    cape: 0,
    snowDepthM: null,
    freezingLevelM: null,

    cloudLow: cloudTotal,
    cloudMid: cloudTotal * 0.6,
    cloudHigh: cloudTotal * 0.4,
    cloudTotal,

    precipMmH: precipMmH + snowMmH,
    rainMmH: precipMmH,
    snowCmH,
    precipProb: hourly[0]?.precipProb ?? 0,
    snowMix: precipitationSnowShare(snowMmH, precipMmH + snowMmH),

    code,
    isDay: isDaylight(asOf, cur, lat, lon),

    sunrise: numOrNull(cur['sunrise']),
    sunset: numOrNull(cur['sunset']),
    moonrise: numOrNull(d0?.['moonrise']),
    moonset: numOrNull(d0?.['moonset']),
    moonPhase: numOrNull(d0?.['moon_phase']),

    hourly,
    daily,
  }
}

/* ------------------------------------------------------------------ */
/* Бесплатный тариф: /data/2.5/weather + /data/2.5/forecast            */
/* ------------------------------------------------------------------ */

export function parseFreeTier(
  currentText: string,
  forecastText: string | null,
  locationName: string,
): WeatherSnapshot {
  const cur = parseJson(currentText, 'OWM current')
  if (num(cur['cod'], 200) >= 400) {
    throw new Error(`OWM current: ${String(cur['message'] ?? `cod ${cur['cod']}`)}`)
  }

  const main = (cur['main'] ?? {}) as Record<string, unknown>
  const wind = (cur['wind'] ?? {}) as Record<string, unknown>
  const rain = (cur['rain'] ?? {}) as Record<string, unknown>
  const snow = (cur['snow'] ?? {}) as Record<string, unknown>
  const sys = (cur['sys'] ?? {}) as Record<string, unknown>
  const coord = (cur['coord'] ?? {}) as Record<string, unknown>

  const asOf = num(cur['dt'], Math.floor(Date.now() / 1000))
  const tempC = num(main['temp'], 0)
  const humidity = clamp01(num(main['humidity'], 50) / 100)
  const dewPointC = dewPointFromHumidity(tempC, humidity)
  const code = owmIdToWmo(firstWeatherId(cur))
  const cloudTotal = clamp01(num((cur['clouds'] as Record<string, unknown> | undefined)?.['all'], 0) / 100)
  const precipMmH = Math.max(0, num(rain['1h'], num(rain['3h'], 0) / 3))
  const snowMmH = Math.max(0, num(snow['1h'], num(snow['3h'], 0) / 3))

  // Смещение объявлено ДО агрегации суточного ряда: границы суток обязаны
  // считаться в локальном времени локации, иначе для города за Уралом «день»
  // начинался бы в шесть вечера предыдущих суток.
  const tzOffsetSec = num(cur['timezone'], tzOffsetGuess(coord))
  const lat = num(coord['lat'], 0)
  const lon = num(coord['lon'], 0)

  // Бесплатный тариф не отдаёт точку росы, UV, радиацию, CAPE и слои
  // облачности. Всё, что можно, считаем; остальное — null/0, и сцена
  // деградирует корректно.
  //
  // Битый или отсутствующий файл прогноза НЕ отменяет текущую погоду:
  // показать температуру с пустой почасовой лентой полезнее, чем показать
  // экран ошибки. Это рабочий сценарий — current мог скачаться, а forecast
  // упасть по таймауту.
  let hourly: HourlyPoint[] = []
  if (forecastText) {
    try {
      hourly = parseForecastHourly(forecastText, tempC, humidity, cloudTotal)
    } catch {
      hourly = []
    }
  }
  const daily = hourly.length > 0
    ? buildDailyFromHourly(hourly, tzOffsetSec, lat, lon)
    : []

  return {
    asOf,
    tzOffsetSec,
    lat,
    lon,
    locationName: locationName || String(cur['name'] ?? ''),
    source: 'owm',
    stale: false,

    tempC,
    feelsLikeC: num(main['feels_like'], tempC),
    dewPointC,
    pressureHpa: num(main['pressure'], 1013),
    humidity,
    windMs: Math.max(0, num(wind['speed'], 0)),
    windDirDeg: ((num(wind['deg'], 0) % 360) + 360) % 360,
    gustMs: Math.max(0, num(wind['gust'], num(wind['speed'], 0))),
    visibilityM: Math.max(0, num(cur['visibility'], 10000)),
    uvIndex: 0,
    shortwaveWm2: 0,
    cape: 0,
    snowDepthM: null,
    freezingLevelM: null,

    cloudLow: cloudTotal,
    cloudMid: cloudTotal * 0.6,
    cloudHigh: cloudTotal * 0.4,
    cloudTotal,

    precipMmH: precipMmH + snowMmH,
    rainMmH: precipMmH,
    snowCmH: snowMmH * SNOW_CM_PER_WATER_MM,
    precipProb: hourly[0]?.precipProb ?? 0,
    snowMix: precipitationSnowShare(snowMmH, precipMmH + snowMmH),

    code,
    isDay: isDaylight(asOf, sys, lat, lon),

    sunrise: numOrNull(sys['sunrise']),
    sunset: numOrNull(sys['sunset']),
    moonrise: null,
    moonset: null,
    moonPhase: null,

    hourly,
    daily,
  }
}

/**
 * /data/2.5/forecast отдаёт шаг 3 часа, 40 точек на 5 дней.
 * `rain.3h` — миллиметры за три часа, поэтому делим на 3, чтобы получить мм/ч.
 */
function parseForecastHourly(
  text: string,
  fallbackTemp: number,
  fallbackHumidity: number,
  fallbackCloud: number,
): HourlyPoint[] {
  const raw = parseJson(text, 'OWM forecast')
  const list = Array.isArray(raw['list']) ? raw['list'] : []
  const out: HourlyPoint[] = []

  for (const itemRaw of list) {
    const it = itemRaw as Record<string, unknown> | null
    const t = numOrNull(it?.['dt'])
    if (!it || t === null || t <= 0) continue
    const main = (it['main'] ?? {}) as Record<string, unknown>
    const wind = (it['wind'] ?? {}) as Record<string, unknown>
    const rain = (it['rain'] ?? {}) as Record<string, unknown>
    const snow = (it['snow'] ?? {}) as Record<string, unknown>
    const clouds = (it['clouds'] ?? {}) as Record<string, unknown>

    const tc = num(main['temp'], fallbackTemp)
    const hum = clamp01(num(main['humidity'], fallbackHumidity * 100) / 100)
    const rain3h = Math.max(0, num(rain['3h'], 0))
    const snow3h = Math.max(0, num(snow['3h'], 0))
    const precipMmH = (rain3h + snow3h) / 3
    const code = owmIdToWmo(firstWeatherId(it))

    out.push({
      t,
      tempC: tc,
      feelsLikeC: num(main['feels_like'], tc),
      dewPointC: dewPointFromHumidity(tc, hum),
      precipMmH,
      snowMix: precipitationSnowShare(snow3h, rain3h + snow3h),
      precipProb: clamp01(num(it['pop'], 0)),
      cloud: clamp01(num(clouds['all'], fallbackCloud * 100) / 100),
      visibilityM: Math.max(0, num(it['visibility'], 10000)),
      windMs: Math.max(0, num(wind['speed'], 0)),
      windDirDeg: ((num(wind['deg'], 0) % 360) + 360) % 360,
      gustMs: Math.max(0, num(wind['gust'], num(wind['speed'], 0))),
      code,
      uvIndex: 0,
    })
  }
  return out.sort((a, b) => a.t - b.t)
}

/**
 * Суточные агрегаты из трёхчасового ряда.
 *
 * One Call отдаёт daily готовым, а бесплатный тариф — нет, поэтому bucket'им
 * сами. Границы суток обязаны считаться в локальном времени локации, а не
 * в нашем: иначе для города за Уралом «день» начинался бы в шесть вечера.
 */
function buildDailyFromHourly(
  hourly: HourlyPoint[],
  tzOffsetSec: number,
  lat: number,
  lon: number,
): DailyPoint[] {
  const byDate = new Map<string, HourlyPoint[]>()
  for (const h of hourly) {
    const key = unixToLocalDate(h.t, tzOffsetSec)
    const arr = byDate.get(key)
    if (arr) arr.push(h)
    else byDate.set(key, [h])
  }

  const accumulations = new Map<string, { precip: number; snow: number }>()
  const addPrecip = (date: string, hours: number, point: HourlyPoint) => {
    if (hours <= 0) return
    const amount = point.precipMmH * hours
    const sums = accumulations.get(date) ?? { precip: 0, snow: 0 }
    sums.precip += amount
    sums.snow += amount * point.snowMix * SNOW_CM_PER_WATER_MM
    accumulations.set(date, sums)
  }
  for (const point of hourly) {
    // Накопленные осадки относятся к трём часам перед меткой прогноза.
    const hoursAfterMidnight = ((point.t + tzOffsetSec) % 86400) / 3600
    const hoursToday = Math.min(3, hoursAfterMidnight)
    addPrecip(unixToLocalDate(point.t, tzOffsetSec), hoursToday, point)
    addPrecip(unixToLocalDate(point.t - 3 * 3600, tzOffsetSec), 3 - hoursToday, point)
  }

  const out: DailyPoint[] = []
  for (const [date, points] of byDate) {
    let tMin = Infinity
    let tMax = -Infinity
    for (const p of points) {
      if (p.tempC < tMin) tMin = p.tempC
      if (p.tempC > tMax) tMax = p.tempC
    }
    // Код дня — самый «тяжёлый» из встреченных: гроза важнее переменной
    // облачности, даже если она длилась дольше.
    const code = points.reduce((acc, p) => (severity(p.code) > severity(acc) ? p.code : acc), 0)
    const localNoon = Date.parse(`${date}T12:00:00Z`) / 1000 - tzOffsetSec
    const sun = sunTimes(localNoon, lat, lon)
    const sums = accumulations.get(date)
    out.push({
      date,
      code: points.length > 0 ? code : 3,
      tMinC: Number.isFinite(tMin) ? tMin : 0,
      tMaxC: Number.isFinite(tMax) ? tMax : 0,
      uvMax: 0,
      precipSumMm: sums?.precip ?? 0,
      snowSumCm: sums?.snow ?? 0,
      sunrise: sun.sunrise ?? 0,
      sunset: sun.sunset ?? 0,
      moonPhase: null,
    })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

/** Грубый ранг «серьёзности» WMO-кода для выбора кода дня. */
function severity(code: number): number {
  if (code >= 95) return 100
  if (code >= 80) return 70
  if (code >= 61 && code <= 67) return 60
  if (code >= 71 && code <= 77) return 60
  if (code >= 51 && code <= 57) return 40
  if (code === 45 || code === 48) return 35
  if (code === 3) return 20
  if (code === 2) return 12
  if (code === 1) return 6
  return 0
}

/* ------------------------------------------------------------------ */
/* Хелперы                                                             */
/* ------------------------------------------------------------------ */

function parseJson(text: string, what: string): Record<string, unknown> {
  try {
    const v = JSON.parse(text) as unknown
    // Массив отвергается явно: typeof [] === 'object', поэтому без этой
    // проверки ответ вроде [1,2,3] (так прокси нередко оформляет ошибку)
    // молча превращался бы в «валидный» снапшот с нулями вместо температуры.
    // Показать пользователю 0° при работающем API хуже, чем сообщить об ошибке.
    if (!v || typeof v !== 'object' || Array.isArray(v)) {
      throw new Error('ожидался JSON-объект')
    }
    return v as Record<string, unknown>
  } catch (err) {
    throw new Error(`${what}: невалидный JSON — ${String(err)}`)
  }
}

/** weather[0].id с защитой от отсутствия массива. */
function firstWeatherId(obj: Record<string, unknown>): number {
  const arr = obj['weather']
  if (!Array.isArray(arr) || arr.length === 0) return 800
  const first = arr[0] as Record<string, unknown> | undefined
  return num(first?.['id'], 800)
}

/**
 * Оценка смещения таймзоны по долготе.
 * Нужна только для бесплатного тарифа, где поле `timezone` есть в current,
 * но может отсутствовать; для bucket'инга суток годится грубая оценка.
 */
function tzOffsetGuess(coord: Record<string, unknown>): number {
  const lon = num(coord['lon'], 0)
  return Math.round(lon / 15) * 3600
}

function isDaylight(asOf: number, fields: Record<string, unknown>, lat: number, lon: number): boolean {
  const rise = num(fields['sunrise'], 0)
  const set = num(fields['sunset'], 0)
  if (rise > 0 && set > 0) return asOf >= rise && asOf < set
  return solarPosition(asOf, lat, lon).rawElevation >= -0.833
}
