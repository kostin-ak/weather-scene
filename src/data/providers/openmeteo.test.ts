import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildOpenMeteoUrl, parseOpenMeteo } from './openmeteo.ts'

// Обезличенный пример ответа Open-Meteo с синтетическими рядами на двое суток.
const FIXTURE = new URL('../../../tests/fixtures/openmeteo-demo.json', import.meta.url)
const SAMPLE = readFileSync(FIXTURE, 'utf8')
const NAME = 'Демо'

describe('parseOpenMeteo: демонстрационный ответ', () => {
  const s = parseOpenMeteo(SAMPLE, NAME)

  it('разбирает текущие условия с фактическими значениями', () => {
    expect(s.tempC).toBeCloseTo(1.3, 5)
    expect(s.feelsLikeC).toBeCloseTo(-2.3, 5)
    expect(s.dewPointC).toBeCloseTo(0.3, 5)
    expect(s.pressureHpa).toBeCloseTo(1024.9, 5)
    expect(s.windMs).toBeCloseTo(2.98, 5)
    expect(s.windDirDeg).toBeCloseTo(261, 5)
    expect(s.gustMs).toBeCloseTo(5.7, 5)
    expect(s.visibilityM).toBeCloseTo(59720, 0)
    expect(s.cape).toBe(0)
    expect(s.freezingLevelM).toBeCloseTo(1990, 0)
    expect(s.code).toBe(0)
    expect(s.locationName).toBe(NAME)
    expect(s.source).toBe('openmeteo')
  })

  it('влажность приводится к 0..1, а не остаётся в процентах', () => {
    // В ответе relative_humidity_2m = 93 (%). Классическая ошибка единиц.
    expect(s.humidity).toBeCloseTo(0.93, 5)
    expect(s.humidity).toBeGreaterThan(0)
    expect(s.humidity).toBeLessThanOrEqual(1)
  })

  it('ветер остаётся в м/с (запрошен wind_speed_unit=ms, пересчёта нет)', () => {
    // 2.98 м/с ≈ 10.7 км/ч. Если бы провайдер молча отдал км/ч, здесь было бы ~10.
    expect(s.windMs).toBeGreaterThan(1)
    expect(s.windMs).toBeLessThan(5)
  })

  it('облачность по трём слоям: проценты → доли, слои независимы', () => {
    // Фикстура: cloud_cover=6, low=0, mid=1, high=6.
    expect(s.cloudLow).toBe(0)
    expect(s.cloudMid).toBeCloseTo(0.01, 5)
    expect(s.cloudHigh).toBeCloseTo(0.06, 5)
    expect(s.cloudTotal).toBeCloseTo(0.06, 5)
  })

  it('суммарная облачность берётся из ответа, а не как сумма слоёв', () => {
    // low+mid+high = 7%, а cloud_cover = 6%: модель считает перекрытие.
    // Сумма слоёв завысила бы значение.
    expect(s.cloudTotal).toBeLessThan(s.cloudLow + s.cloudMid + s.cloudHigh + 1e-9)
  })

  it('ночное состояние определяется по is_day', () => {
    expect(s.isDay).toBe(false) // is_day = 0 в фикстуре
  })

  it('смещение таймзоны берётся из ответа API, а не оценивается по долготе', () => {
    const raw = { ...JSON.parse(SAMPLE), utc_offset_seconds: 7200 }
    expect(parseOpenMeteo(JSON.stringify(raw), NAME).tzOffsetSec).toBe(7200)
    expect(s.tzOffsetSec).toBe(0)
  })

  it('координаты приходят из ответа', () => {
    expect(s.lat).toBeCloseTo(50, 1)
    expect(s.lon).toBeCloseTo(0, 1)
  })

  it('asOf — unix-время из current.time (timeformat=unixtime)', () => {
    expect(s.asOf).toBe(1710911700)
  })

  it('snow_depth = 0 отличается от отсутствия поля', () => {
    // В фикстуре snow_depth: 0 → ноль, а не null. Ноль значит «снега нет»,
    // null значит «данных нет» — сцена трактует их по-разному.
    expect(s.snowDepthM).toBe(0)
  })

  it('почасовой ряд: 48 точек с шагом час, все величины конечны', () => {
    expect(s.hourly).toHaveLength(48)
    for (let i = 1; i < s.hourly.length; i++) {
      expect(s.hourly[i]!.t - s.hourly[i - 1]!.t).toBe(3600)
    }
    for (const h of s.hourly) {
      for (const key of ['tempC', 'feelsLikeC', 'dewPointC', 'precipMmH', 'cloud', 'windMs'] as const) {
        expect(Number.isFinite(h[key]), `hourly.${key} не конечное`).toBe(true)
      }
      expect(h.cloud).toBeGreaterThanOrEqual(0)
      expect(h.cloud).toBeLessThanOrEqual(1)
      expect(h.precipMmH).toBeGreaterThanOrEqual(0)
      expect(h.windDirDeg).toBeGreaterThanOrEqual(0)
      expect(h.windDirDeg).toBeLessThan(360)
    }
  })

  it('суточный ряд: одна точка на день, восход раньше заката', () => {
    expect(s.daily).toHaveLength(2)
    const d0 = s.daily[0]!
    expect(d0.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(d0.tMinC).toBeLessThan(d0.tMaxC)
    expect(d0.sunrise).toBeLessThan(d0.sunset)
    expect(d0.moonPhase).not.toBeNull()
    expect(s.sunrise).toBe(1710914400)
    expect(s.sunset).toBe(1710957600)
  })

  it('локальная дата суток соответствует таймзоне локации', () => {
    const raw = JSON.parse(SAMPLE)
    raw.utc_offset_seconds = 7200
    raw.daily.time = raw.daily.time.map((t: number) => t - 7200)
    const local = parseOpenMeteo(JSON.stringify(raw), NAME)
    expect(local.daily[0]!.date).toBe('2024-03-20')
    expect(new Date(raw.daily.time[0] * 1000).getUTCDate()).toBe(19)
  })

  it('вероятность осадков берётся за текущий час', () => {
    // В current её нет вообще — только в почасовом ряду.
    expect(s.precipProb).toBeGreaterThanOrEqual(0)
    expect(s.precipProb).toBeLessThanOrEqual(1)
  })
})

describe('parseOpenMeteo: прошлые семь суток', () => {
  const hour = 3600
  const day = 24 * hour
  const offset = 6 * hour
  const todayStart = Date.parse('2026-11-01T00:00:00Z') / 1000 - offset

  it('сохраняет семь дней прогноза и привязку полей к сегодняшней дате', () => {
    const asOf = todayStart + 5 * hour + 900
    const pastStart = todayStart - 7 * day
    const time = Array.from({ length: 14 * 24 }, (_, i) => pastStart + i * hour)
    const dailyTime = Array.from({ length: 14 }, (_, i) => pastStart + i * day)
    const s = parseOpenMeteo(JSON.stringify({
      utc_offset_seconds: offset,
      current: { time: asOf, temperature_2m: 100 },
      hourly: { time, temperature_2m: time.map((_, i) => i) },
      daily: {
        time: dailyTime,
        temperature_2m_max: dailyTime.map((_, i) => i),
        sunrise: dailyTime.map(t => t + 9 * hour),
        moonrise: dailyTime.map(t => t + 19 * hour),
      },
    }), NAME)

    expect(s.hourly).toHaveLength(168)
    expect(s.hourly[0]).toMatchObject({ t: todayStart, tempC: 168 })
    expect(s.daily).toHaveLength(7)
    expect(s.daily[0]).toMatchObject({ date: '2026-11-01', tMaxC: 7, sunrise: todayStart + 9 * hour })
    expect(s.sunrise).toBe(todayStart + 9 * hour)
    expect(s.moonrise).toBe(todayStart + 19 * hour)
    expect(s.temperatureHistory).toHaveLength(168)
    expect(s.temperatureHistory!.at(0)).toEqual({ t: todayStart - 162 * hour, tempC: 6 })
    expect(s.temperatureHistory!.at(-1)).toEqual({ t: todayStart + 5 * hour, tempC: 173 })
  })

  it('сохраняет измеренный снег, включая ноль, только в историческом окне', () => {
    const time = [
      todayStart - 7 * day,
      todayStart - 7 * day + hour,
      todayStart - 3 * hour,
      todayStart - 2 * hour,
      todayStart - hour,
      todayStart,
      todayStart + hour,
    ]
    const snapshot = parseOpenMeteo(JSON.stringify({
      utc_offset_seconds: offset,
      current: { time: todayStart, temperature_2m: -4 },
      hourly: {
        time,
        temperature_2m: [-10, -9, -8, -7, -6, -5, -4],
        snowfall: [1, 0.7, null, -0.2, 0, 1.4, 2.8],
      },
    }), NAME)

    expect(snapshot.temperatureHistory).toEqual([
      { t: todayStart - 7 * day + hour, tempC: -9, snowCm: 0.7 },
      { t: todayStart - 3 * hour, tempC: -8 },
      { t: todayStart - 2 * hour, tempC: -7 },
      { t: todayStart - hour, tempC: -6, snowCm: 0 },
      { t: todayStart, tempC: -5, snowCm: 1.4 },
    ])
  })

  it('сохраняет осадки без снега и ветер без подстановки пропусков', () => {
    const time = Array.from({ length: 6 }, (_, i) => todayStart + (i - 4) * hour)
    const snapshot = parseOpenMeteo(JSON.stringify({
      utc_offset_seconds: offset,
      current: { time: todayStart, temperature_2m: 1, wind_speed_10m: 9 },
      hourly: {
        time,
        temperature_2m: [1, 2, 3, 4, 5, 6],
        precipitation: [10, 0, 0, 0, 0, 10],
        snowfall: [5.6, 0, 0, 0, 0, 5.6],
        rain: [1.25, 0, null, -1, 1, 1.25],
        showers: [0.75, 0, 1, 1, null, 0.75],
        wind_speed_10m: [5, 0, null, -2, '', 8],
      },
    }), NAME)

    expect(snapshot.temperatureHistory).toEqual([
      { t: time[0], tempC: 1, snowCm: 5.6, rainMm: 2, windMs: 5 },
      { t: time[1], tempC: 2, snowCm: 0, rainMm: 0, windMs: 0 },
      { t: time[2], tempC: 3, snowCm: 0 },
      { t: time[3], tempC: 4, snowCm: 0 },
      { t: time[4], tempC: 5, snowCm: 0 },
    ])
    expect(snapshot.hourly[0]?.windMs).toBe(9)
  })

  it('исключает значения на нижней границе, пропуски и будущие часы', () => {
    const time = [
      todayStart - 7 * day,
      todayStart - 7 * day + hour,
      todayStart - 3 * hour,
      null,
      todayStart - hour,
      todayStart,
      todayStart + hour,
    ]
    const s = parseOpenMeteo(JSON.stringify({
      utc_offset_seconds: offset,
      current: { time: todayStart, temperature_2m: 20 },
      hourly: { time, temperature_2m: [-20, -10, null, 15, 'bad', 0, 2] },
    }), NAME)
    expect(s.temperatureHistory).toEqual([
      { t: todayStart - 7 * day + hour, tempC: -10 },
      { t: todayStart, tempC: 0 },
    ])
    expect(s.hourly.map(h => h.t)).toEqual([todayStart, todayStart + hour])
  })
})

describe('parseOpenMeteo: устойчивость к неполным данным', () => {
  const base = JSON.parse(SAMPLE) as Record<string, unknown>

  it('отсутствующий snow_depth даёт null, а не 0', () => {
    const raw = structuredClone(base)
    delete (raw['current'] as Record<string, unknown>)['snow_depth']
    const s = parseOpenMeteo(JSON.stringify(raw), NAME)
    expect(s.snowDepthM).toBeNull()
  })

  it('null в dew_point заменяется расчётом из температуры и влажности', () => {
    const raw = structuredClone(base)
    ;(raw['current'] as Record<string, unknown>)['dew_point_2m'] = null
    const s = parseOpenMeteo(JSON.stringify(raw), NAME)
    expect(Number.isFinite(s.dewPointC)).toBe(true)
    // Точка росы не может превышать температуру.
    expect(s.dewPointC).toBeLessThanOrEqual(s.tempC + 0.01)
  })

  it('отсутствующий hourly не роняет парсер', () => {
    const raw = structuredClone(base)
    delete raw['hourly']
    const s = parseOpenMeteo(JSON.stringify(raw), NAME)
    expect(s.hourly).toHaveLength(0)
    expect(s.precipProb).toBe(0)
    expect(Number.isFinite(s.tempC)).toBe(true)
  })

  it('отсутствующий daily не роняет парсер, sunrise/sunset становятся null', () => {
    const raw = structuredClone(base)
    delete raw['daily']
    const s = parseOpenMeteo(JSON.stringify(raw), NAME)
    expect(s.daily).toHaveLength(0)
    expect(s.sunrise).toBeNull()
    expect(s.sunset).toBeNull()
    expect(s.moonPhase).toBeNull()
  })

  it('пустой current даёт конечные значения по умолчанию, без NaN', () => {
    const raw = structuredClone(base)
    raw['current'] = {}
    const s = parseOpenMeteo(JSON.stringify(raw), NAME)
    const values = [s.tempC, s.feelsLikeC, s.dewPointC, s.pressureHpa, s.humidity,
      s.windMs, s.gustMs, s.visibilityM, s.cloudTotal, s.precipMmH]
    for (const v of values) {
      expect(Number.isFinite(v), `NaN в результате при пустом current`).toBe(true)
    }
    // NaN в uniform'е — это чёрный экран без единой ошибки в логе,
    // поэтому защита здесь важнее точности.
    expect(s.humidity).toBeGreaterThanOrEqual(0)
    expect(s.humidity).toBeLessThanOrEqual(1)
  })

  it('отрицательные осадки и ветер отбрасываются', () => {
    const raw = structuredClone(base)
    const c = raw['current'] as Record<string, unknown>
    c['precipitation'] = -5
    c['rain'] = -3
    c['wind_speed_10m'] = -8
    c['wind_gusts_10m'] = -12
    c['visibility'] = -100
    const s = parseOpenMeteo(JSON.stringify(raw), NAME)
    expect(s.precipMmH).toBe(0)
    expect(s.rainMmH).toBe(0)
    expect(s.windMs).toBe(0)
    expect(s.gustMs).toBe(0)
    expect(s.visibilityM).toBe(0)
  })

  it('влажность вне 0..100 зажимается', () => {
    const raw = structuredClone(base)
    ;(raw['current'] as Record<string, unknown>)['relative_humidity_2m'] = 480
    expect(parseOpenMeteo(JSON.stringify(raw), NAME).humidity).toBe(1)
    ;(raw['current'] as Record<string, unknown>)['relative_humidity_2m'] = -40
    expect(parseOpenMeteo(JSON.stringify(raw), NAME).humidity).toBe(0)
  })

  it('азимут ветра нормализуется в 0..360', () => {
    const raw = structuredClone(base)
    ;(raw['current'] as Record<string, unknown>)['wind_direction_10m'] = -95
    const s = parseOpenMeteo(JSON.stringify(raw), NAME)
    expect(s.windDirDeg).toBeCloseTo(265, 5)
  })

  it('снег и дождь одновременно дают промежуточный snowMix', () => {
    const raw = structuredClone(base)
    const c = raw['current'] as Record<string, unknown>
    c['temperature_2m'] = 0.5
    c['precipitation'] = 3
    c['rain'] = 1.2
    c['snowfall'] = 1.26 // 1.8 мм водного эквивалента за интервал
    c['weather_code'] = 66
    const s = parseOpenMeteo(JSON.stringify(raw), NAME)
    expect(s.snowMix).toBeCloseTo(0.6)
    expect(s.precipMmH).toBe(12)
    expect(s.rainMmH).toBeCloseTo(4.8)
    expect(s.snowCmH).toBeCloseTo(5.04)
  })

  it('снежный код определяет долю снега при отсутствии snowfall', () => {
    const raw = structuredClone(base)
    const c = raw['current'] as Record<string, unknown>
    c['weather_code'] = 75
    c['precipitation'] = 4
    c['snowfall'] = null
    c['temperature_2m'] = -8
    const s = parseOpenMeteo(JSON.stringify(raw), NAME)
    expect(s.snowMix).toBe(1)
  })

  it('пропуск точки без метки времени не сдвигает остальные часы', () => {
    /*
     * Регрессия на конкретный дефект: timeSeries() раньше фильтровала
     * неконечные значения, а series() — нет. Из-за этого один null в
     * hourly.time сдвигал все последующие индексы, и температура начинала
     * соответствовать чужим часам — молча, без единой ошибки.
     */
    const raw = structuredClone(base)
    const h = raw['hourly'] as Record<string, unknown>
    const times = h['time'] as number[]
    const temps = h['temperature_2m'] as number[]
    times[2] = null as unknown as number
    const s = parseOpenMeteo(JSON.stringify(raw), NAME)
    // Две соседние точки вокруг пропуска обязаны сохранить своё время,
    // а не съехать на час.
    expect(s.hourly).toHaveLength(times.length - 1)
    expect(s.hourly[1]!.t).toBe(times[1])
    expect(s.hourly[2]!.t).toBe(times[3])
    // И значение температуры должно остаться привязанным к своей метке.
    expect(s.hourly[2]!.tempC).toBeCloseTo(temps[3]!, 5)
    // Шаг между соседями пропуска остаётся часовым, а не удвоенным.
    expect(s.hourly[2]!.t - s.hourly[1]!.t).toBe(7200)
  })

  it('null в почасовой температуре даёт резервное значение, а не 0 °C', () => {
    /*
     * Ловушка, найденная при починке сдвига индексов. Number(null) === 0, а
     * ноль — конечное число, поэтому наивное `Number(v)` превращало null в
     * ровно 0 °C. Это хуже исключения: виджет уверенно показывает ноль
     * градусов, и отличить его от настоящего нуля невозможно.
     */
    const raw = structuredClone(base)
    const h = raw['hourly'] as Record<string, unknown>
    const temps = h['temperature_2m'] as number[]
    temps[4] = null as unknown as number
    const s = parseOpenMeteo(JSON.stringify(raw), NAME)
    // Резерв — значение из current (1.3 °C), а не ноль.
    expect(s.hourly[4]!.tempC).toBeCloseTo(s.tempC, 5)
    expect(s.hourly[4]!.tempC).not.toBe(0)
  })

  it('undefined внутри JSON-массива приходит как null, и трактуется так же', () => {
    // Побочное наблюдение, на котором споткнулся первый вариант теста:
    // JSON.stringify заменяет undefined в массиве на null. Оба обязаны
    // означать «значения нет», а не 0.
    const raw = structuredClone(base)
    const h = raw['hourly'] as Record<string, unknown>
    const times = h['time'] as number[]
    times[5] = undefined as unknown as number
    const roundTripped = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>
    const rt = (roundTripped['hourly'] as Record<string, unknown>)['time'] as unknown[]
    expect(rt[5]).toBeNull()

    const s = parseOpenMeteo(JSON.stringify(raw), NAME)
    expect(s.hourly).toHaveLength(times.length - 1)
    for (const p of s.hourly) expect(p.t).not.toBe(0)
  })

  it('вероятность осадков привязана к концу текущего часового интервала', () => {
    const raw = structuredClone(base)
    const current = raw['current'] as Record<string, number>
    raw['hourly'] = {
      time: [current.time! - 900, current.time! + 2700],
      precipitation_probability: [20, 80],
    }
    expect(parseOpenMeteo(JSON.stringify(raw), NAME).precipProb).toBe(0.8)
  })

  it('пропускает сутки без метки и сохраняет отсутствие астрономических данных', () => {
    const raw = structuredClone(base)
    const d = raw['daily'] as Record<string, unknown>
    const times = d['time'] as number[]
    d['time'] = [times[0], null, times[1]]
    d['sunrise'] = [null, 99, 123]
    d['moon_phase'] = [null, 0.5, 0.25]
    d['moonrise'] = [null, 99, 123]
    ;(raw['current'] as Record<string, unknown>)['snow_depth'] = null
    const s = parseOpenMeteo(JSON.stringify(raw), NAME)
    expect(s.daily).toHaveLength(2)
    expect(s.daily[1]!.sunrise).toBe(123)
    expect(s.daily[1]!.moonPhase).toBe(0.25)
    expect(s.sunrise).toBeNull()
    expect(s.moonrise).toBeNull()
    expect(s.moonPhase).toBeNull()
    expect(s.snowDepthM).toBeNull()
  })

  it('полностью битый ряд времени даёт пустой hourly без NaN', () => {
    const raw = structuredClone(base)
    ;(raw['hourly'] as Record<string, unknown>)['time'] = [null, 'x', undefined]
    const s = parseOpenMeteo(JSON.stringify(raw), NAME)
    expect(s.hourly).toHaveLength(0)
    expect(s.precipProb).toBe(0)
    expect(Number.isFinite(s.tempC)).toBe(true)
  })
})

describe('parseOpenMeteo: ошибки API и битые данные', () => {
  it('невалидный JSON бросает осмысленную ошибку', () => {
    expect(() => parseOpenMeteo('{не json', NAME)).toThrow(/невалидный JSON/)
  })

  it('ответ с error/reason распознаётся как ошибка API', () => {
    const body = JSON.stringify({ error: true, reason: 'Cannot initialize WeatherAPI' })
    expect(() => parseOpenMeteo(body, NAME)).toThrow(/Open-Meteo API error/)
  })

  it('ошибка с неверными координатами не принимается за погоду', () => {
    const body = JSON.stringify({ reason: "latitude must be in range of -90 to 90" })
    expect(() => parseOpenMeteo(body, NAME)).toThrow(/latitude/)
  })
})

describe('buildOpenMeteoUrl', () => {
  const opts = { latitude: 50, longitude: 0, locationName: 'X' }

  it('запрашивает единицы, в которых работает парсер', () => {
    const u = new URL(buildOpenMeteoUrl(opts))
    expect(u.searchParams.get('temperature_unit')).toBe('celsius')
    expect(u.searchParams.get('wind_speed_unit')).toBe('ms')
    expect(u.searchParams.get('precipitation_unit')).toBe('mm')
    // unixtime устраняет неоднозначность парсинга локальных ISO-строк.
    expect(u.searchParams.get('timeformat')).toBe('unixtime')
    expect(u.searchParams.get('timezone')).toBe('auto')
  })

  it('запрашивает слоистую облачность — главную причину выбора Open-Meteo', () => {
    const u = new URL(buildOpenMeteoUrl(opts))
    const cur = u.searchParams.get('current') ?? ''
    for (const f of ['cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high']) {
      expect(cur, `в current нет ${f}`).toContain(f)
    }
    const hourly = u.searchParams.get('hourly') ?? ''
    expect(hourly).toContain('cloud_cover_low')
  })

  it('запрашивает поля, без которых сцена деградирует', () => {
    const u = new URL(buildOpenMeteoUrl(opts))
    const cur = u.searchParams.get('current') ?? ''
    for (const f of ['visibility', 'cape', 'dew_point_2m', 'shortwave_radiation',
      'freezing_level_height', 'uv_index', 'snow_depth', 'is_day']) {
      expect(cur, `в current нет ${f}`).toContain(f)
    }
  })

  it('запрашивает семь прошлых суток вместе с прогнозом', () => {
    const url = new URL(buildOpenMeteoUrl(opts))
    expect(url.searchParams.get('past_days')).toBe('7')
    expect(url.searchParams.get('hourly')?.split(',')).toEqual(
      expect.arrayContaining(['rain', 'showers', 'wind_speed_10m']),
    )
    expect(url.searchParams.get('forecast_days')).toBe('7')
  })

  it('forecast_days зажимается в 1..16', () => {
    expect(new URL(buildOpenMeteoUrl({ ...opts, forecastDays: 999 })).searchParams.get('forecast_days')).toBe('16')
    expect(new URL(buildOpenMeteoUrl({ ...opts, forecastDays: 0 })).searchParams.get('forecast_days')).toBe('1')
    expect(new URL(buildOpenMeteoUrl({ ...opts, forecastDays: -5 })).searchParams.get('forecast_days')).toBe('1')
  })

  it('не содержит ключа API — провайдер не требует регистрации', () => {
    const url = buildOpenMeteoUrl(opts)
    expect(url.toLowerCase()).not.toContain('apikey')
    expect(url.toLowerCase()).not.toContain('api_key')
    expect(url.toLowerCase()).not.toContain('appid')
  })
})
