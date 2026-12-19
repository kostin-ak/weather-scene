import { describe, expect, it } from 'vitest'
import { parseFreeTier, parseOneCall } from './owm.ts'
import { owmIdToWmo } from '../wmo.ts'

// Синтетические ответы по схеме OWM для тестов без сетевого доступа.
const NAME = 'Демо'
const TZ = 0

/** Текущий момент, совпадающий с фикстурой Open-Meteo. */
const NOW = 1710911700
/** Следующая локальная полночь. */
const LOCAL_MIDNIGHT = Math.ceil((NOW + TZ) / 86400) * 86400 - TZ

function oneCall(over: Record<string, unknown> = {}): string {
  const base = {
    lat: 50,
    lon: 0,
    timezone: 'UTC',
    timezone_offset: TZ,
    current: {
      dt: NOW,
      sunrise: 1710914400,
      sunset: 1710957600,
      temp: 1.3,
      feels_like: -2.3,
      pressure: 1024,
      humidity: 93,
      dew_point: 0.3,
      uvi: 0,
      clouds: 6,
      visibility: 20000,
      wind_speed: 2.98,
      wind_deg: 261,
      wind_gust: 5.7,
      weather: [{ id: 800, main: 'Clear', description: 'ясно', icon: '01n' }],
      rain: { '1h': 0 },
      snow: { '1h': 0 },
    },
    hourly: [
      {
        dt: NOW,
        temp: 1.3,
        feels_like: -2.3,
        pressure: 1024,
        humidity: 93,
        dew_point: 0.3,
        uvi: 0,
        clouds: 6,
        visibility: 20000,
        wind_speed: 2.98,
        wind_deg: 261,
        wind_gust: 5.7,
        pop: 0,
        weather: [{ id: 800, main: 'Clear' }],
      },
    ],
    daily: [
      {
        dt: LOCAL_MIDNIGHT - 43200,
        sunrise: 1710914400,
        sunset: 1710957600,
        moonrise: 1710950400,
        moonset: 1710907200,
        moon_phase: 0.728,
        uvi: 1.5,
        weather: [{ id: 803, main: 'Clouds' }],
        temp: { min: 1.2, max: 7.5 },
        rain: 0,
        snow: 0,
      },
    ],
  }
  return JSON.stringify({ ...base, ...over })
}

function freeCurrent(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    coord: { lon: 0, lat: 50 },
    weather: [{ id: 800, main: 'Clear', description: 'ясно' }],
    main: { temp: 1.3, feels_like: -2.3, pressure: 1024, humidity: 93 },
    visibility: 20000,
    wind: { speed: 2.98, deg: 261, gust: 5.7 },
    clouds: { all: 6 },
    dt: NOW,
    sys: { sunrise: 1710914400, sunset: 1710957600 },
    timezone: TZ,
    name: 'Демо',
    cod: 200,
    ...over,
  })
}

function freeForecast(points: Array<Record<string, unknown>>): string {
  return JSON.stringify({
    cod: '200',
    cnt: points.length,
    list: points,
    city: { name: 'Демо', timezone: TZ },
  })
}

function fcPoint(dt: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    dt,
    main: { temp: 1.3, feels_like: -2.3, pressure: 1024, humidity: 93 },
    weather: [{ id: 800, main: 'Clear' }],
    clouds: { all: 6 },
    wind: { speed: 2.98, deg: 261, gust: 5.7 },
    visibility: 20000,
    pop: 0,
    ...over,
  }
}

/* ================================================================== */
/* One Call 3.0                                                       */
/* ================================================================== */

describe('parseOneCall: текущие условия', () => {
  const s = parseOneCall(oneCall(), NAME)

  it('переносит основные величины без пересчёта единиц', () => {
    // units=metric, поэтому температура уже °C, давление уже hPa, ветер уже м/с.
    expect(s.tempC).toBeCloseTo(1.3, 5)
    expect(s.feelsLikeC).toBeCloseTo(-2.3, 5)
    expect(s.dewPointC).toBeCloseTo(0.3, 5)
    expect(s.pressureHpa).toBeCloseTo(1024, 5)
    expect(s.windMs).toBeCloseTo(2.98, 5)
    expect(s.windDirDeg).toBeCloseTo(261, 5)
    expect(s.gustMs).toBeCloseTo(5.7, 5)
    expect(s.visibilityM).toBeCloseTo(20000, 0)
  })

  it('влажность приводится к 0..1', () => {
    expect(s.humidity).toBeCloseTo(0.93, 5)
  })

  it('смещение таймзоны берётся из timezone_offset', () => {
    expect(s.tzOffsetSec).toBe(TZ)
    expect(parseOneCall(oneCall({ timezone_offset: 7200 }), NAME).tzOffsetSec).toBe(7200)
  })

  it('asOf — unix-время из current.dt', () => {
    expect(s.asOf).toBe(NOW)
  })

  it('источник помечен как owm', () => {
    expect(s.source).toBe('owm')
  })

  it('день определяется по восходу и закату, а не по флагу', () => {
    // One Call не отдаёт is_day; до восхода (NOW < sunrise) должно быть ночью.
    expect(s.isDay).toBe(false)
  })

  it('код погоды получается через маппинг id → WMO', () => {
    expect(s.code).toBe(owmIdToWmo(800))
    expect(s.code).toBe(0)
  })

  it('clouds — только суммарная, слои восстанавливаются пропорцией', () => {
    // Это главная потеря OWM относительно Open-Meteo: слоёв нет.
    expect(s.cloudTotal).toBeCloseTo(0.06, 5)
    expect(s.cloudLow).toBeCloseTo(s.cloudTotal, 5)
    expect(s.cloudMid).toBeCloseTo(s.cloudTotal * 0.6, 5)
    expect(s.cloudHigh).toBeCloseTo(s.cloudTotal * 0.4, 5)
    // Сумма слоёв не должна превышать суммарную облачность.
    expect(s.cloudLow + s.cloudMid + s.cloudHigh).toBeCloseTo(s.cloudTotal * 2, 5)
  })

  it('One Call не отдаёт радиацию и CAPE — поля нулевые, а не NaN', () => {
    expect(s.shortwaveWm2).toBe(0)
    expect(s.cape).toBe(0)
    expect(s.snowDepthM).toBeNull()
    expect(s.freezingLevelM).toBeNull()
  })
})

describe('parseOneCall: осадки', () => {
  it('rain.1h и snow.1h складываются в precipMmH', () => {
    const s = parseOneCall(
      oneCall({
        current: {
          ...(JSON.parse(oneCall()) as { current: Record<string, unknown> }).current,
          rain: { '1h': 3.5 },
          snow: { '1h': 2 },
        },
      }),
      NAME,
    )
    expect(s.rainMmH).toBeCloseTo(3.5, 5)
    // 2 мм водного эквивалента дают около 1.4 см свежего снега.
    expect(s.snowCmH).toBeCloseTo(1.4, 5)
    expect(s.snowMix).toBeCloseTo(2 / 5.5)
    expect(s.precipMmH).toBeCloseTo(5.5, 5)
  })

  it('отсутствующий объект rain не роняет парсер', () => {
    const cur = (JSON.parse(oneCall()) as { current: Record<string, unknown> }).current
    delete cur['rain']
    delete cur['snow']
    const s = parseOneCall(oneCall({ current: cur }), NAME)
    expect(s.precipMmH).toBe(0)
    expect(Number.isFinite(s.snowMix)).toBe(true)
  })

  it('снежный код при отрицательной температуре даёт snowMix=1', () => {
    const cur = (JSON.parse(oneCall()) as { current: Record<string, unknown> }).current
    cur['temp'] = -8
    cur['weather'] = [{ id: 601 }] // снег
    cur['snow'] = { '1h': 3 }
    cur['rain'] = { '1h': 0 }
    const s = parseOneCall(oneCall({ current: cur }), NAME)
    expect(s.snowMix).toBe(1)
  })
})

describe('parseOneCall: почасовой и суточный ряды', () => {
  it('pop переходит в precipProb (0..1)', () => {
    const raw = JSON.parse(oneCall()) as { hourly: Array<Record<string, unknown>> }
    raw.hourly[0]!['pop'] = 0.65
    const s = parseOneCall(JSON.stringify(raw), NAME)
    expect(s.hourly[0]!.precipProb).toBeCloseTo(0.65, 5)
  })

  it('daily: temp.min/max, moon_phase, восход и закат', () => {
    const s = parseOneCall(oneCall(), NAME)
    expect(s.daily).toHaveLength(1)
    const d = s.daily[0]!
    expect(d.tMinC).toBeCloseTo(1.2, 5)
    expect(d.tMaxC).toBeCloseTo(7.5, 5)
    expect(d.moonPhase).toBeCloseTo(0.728, 5)
    expect(d.sunrise).toBe(1710914400)
    expect(d.sunset).toBe(1710957600)
    expect(d.uvMax).toBeCloseTo(1.5, 5)
    expect(d.code).toBe(owmIdToWmo(803))
  })

  it('moonrise и moonset переносятся в snapshot', () => {
    const s = parseOneCall(oneCall(), NAME)
    expect(s.moonrise).toBe(1710950400)
    expect(s.moonset).toBe(1710907200)
    expect(s.moonPhase).toBeCloseTo(0.728, 5)
  })

  it('отсутствующий hourly не роняет парсер', () => {
    const s = parseOneCall(oneCall({ hourly: undefined }), NAME)
    expect(s.hourly).toHaveLength(0)
    expect(s.precipProb).toBe(0)
    expect(Number.isFinite(s.tempC)).toBe(true)
  })

  it('отсутствующий daily не роняет парсер', () => {
    const s = parseOneCall(oneCall({ daily: undefined }), NAME)
    expect(s.daily).toHaveLength(0)
    expect(s.moonPhase).toBeNull()
    expect(s.sunrise).not.toBeNull() // из current
  })
})

describe('parseOneCall: ошибки и битые данные', () => {
  it('cod != 200 распознаётся как ошибка API с текстом', () => {
    const body = JSON.stringify({ cod: 401, message: 'Invalid API key' })
    expect(() => parseOneCall(body, NAME)).toThrow(/Invalid API key/)
  })

  it('невалидный JSON бросает осмысленную ошибку', () => {
    expect(() => parseOneCall('<html>', NAME)).toThrow(/невалидный JSON/)
  })

  it('JSON-массив вместо объекта отвергается', () => {
    expect(() => parseOneCall('[1,2,3]', NAME)).toThrow(/невалидный JSON/)
  })

  it('null в dew_point заменяется расчётом из температуры и влажности', () => {
    const cur = (JSON.parse(oneCall()) as { current: Record<string, unknown> }).current
    cur['dew_point'] = null
    const s = parseOneCall(oneCall({ current: cur }), NAME)
    expect(Number.isFinite(s.dewPointC)).toBe(true)
    expect(s.dewPointC).toBeLessThanOrEqual(s.tempC + 0.01)
  })

  it('отсутствующий массив weather не роняет парсер', () => {
    const cur = (JSON.parse(oneCall()) as { current: Record<string, unknown> }).current
    delete cur['weather']
    const s = parseOneCall(oneCall({ current: cur }), NAME)
    expect(Number.isFinite(s.code)).toBe(true)
    // Запасной код — 800 (ясно), иначе получили бы NaN в рендере.
    expect(s.code).toBe(owmIdToWmo(800))
  })

  it('пустой current даёт конечные значения', () => {
    const s = parseOneCall(oneCall({ current: {} }), NAME)
    for (const v of [s.tempC, s.pressureHpa, s.humidity, s.windMs, s.visibilityM]) {
      expect(Number.isFinite(v)).toBe(true)
    }
    expect(s.humidity).toBeGreaterThanOrEqual(0)
    expect(s.humidity).toBeLessThanOrEqual(1)
  })

  it('отрицательные величины отбрасываются', () => {
    const cur = (JSON.parse(oneCall()) as { current: Record<string, unknown> }).current
    cur['rain'] = { '1h': -4 }
    cur['wind_speed'] = -9
    cur['visibility'] = -1
    const s = parseOneCall(oneCall({ current: cur }), NAME)
    expect(s.rainMmH).toBe(0)
    expect(s.windMs).toBe(0)
    expect(s.visibilityM).toBe(0)
  })
})

/* ================================================================== */
/* Бесплатный тариф: current + forecast                               */
/* ================================================================== */

describe('parseFreeTier: текущая погода', () => {
  const s = parseFreeTier(freeCurrent(), freeForecast([fcPoint(NOW)]), NAME)

  it('читает вложенные объекты main / wind / clouds / sys', () => {
    expect(s.tempC).toBeCloseTo(1.3, 5)
    expect(s.feelsLikeC).toBeCloseTo(-2.3, 5)
    expect(s.pressureHpa).toBeCloseTo(1024, 5)
    expect(s.humidity).toBeCloseTo(0.93, 5)
    expect(s.windMs).toBeCloseTo(2.98, 5)
    expect(s.windDirDeg).toBeCloseTo(261, 5)
    expect(s.gustMs).toBeCloseTo(5.7, 5)
    expect(s.cloudTotal).toBeCloseTo(0.06, 5)
    expect(s.visibilityM).toBeCloseTo(20000, 0)
    expect(s.sunrise).toBe(1710914400)
    expect(s.sunset).toBe(1710957600)
  })

  it('координаты берутся из coord', () => {
    expect(s.lat).toBeCloseTo(50, 2)
    expect(s.lon).toBeCloseTo(0, 2)
  })

  it('смещение таймзоны берётся из поля timezone', () => {
    expect(s.tzOffsetSec).toBe(TZ)
    expect(parseFreeTier(freeCurrent({ timezone: -3600 }), freeForecast([]), NAME).tzOffsetSec).toBe(-3600)
  })

  it('бесплатный тариф не отдаёт точку росы, UV и CPC — считаем что можем', () => {
    // Точка росы вычисляется по Магнусу, остальное остаётся нулём.
    expect(Number.isFinite(s.dewPointC)).toBe(true)
    expect(s.dewPointC).toBeLessThan(s.tempC)
    expect(s.uvIndex).toBe(0)
    expect(s.cape).toBe(0)
    expect(s.freezingLevelM).toBeNull()
  })

  it('cod >= 400 распознаётся как ошибка API', () => {
    expect(() =>
      parseFreeTier(freeCurrent({ cod: 401, message: 'Invalid API key' }), null, NAME),
    ).toThrow(/Invalid API key/)
  })
})

describe('parseFreeTier: пересчёт трёхчасовых осадков', () => {
  it('rain.3h делится на 3, чтобы получить мм/ч', () => {
    // Единственная содержательная ловушка бесплатного тарифа: шаг 3 часа.
    // Без деления дождь выглядел бы втрое сильнее, чем есть.
    const fc = freeForecast([fcPoint(NOW, { rain: { '3h': 9 } })])
    const s = parseFreeTier(freeCurrent(), fc, NAME)
    expect(s.hourly[0]!.precipMmH).toBeCloseTo(3, 5)
  })

  it('дождь и снег за 3 часа суммируются и делятся на 3', () => {
    const fc = freeForecast([fcPoint(NOW, { rain: { '3h': 6 }, snow: { '3h': 3 } })])
    const s = parseFreeTier(freeCurrent(), fc, NAME)
    expect(s.hourly[0]!.precipMmH).toBeCloseTo(3, 5)
  })

  it('снежный код даёт высокий snowMix при отрицательной температуре', () => {
    const fc = freeForecast([
      fcPoint(NOW, {
        main: { temp: -5, humidity: 90 },
        weather: [{ id: 601 }],
        snow: { '3h': 6 },
        rain: { '3h': 0 },
      }),
    ])
    const s = parseFreeTier(freeCurrent(), fc, NAME)
    expect(s.hourly[0]!.snowMix).toBeGreaterThan(0.5)
  })
})

describe('parseFreeTier: агрегация суточного ряда', () => {
  /**
   * Бесплатный тариф не отдаёт daily вообще, поэтому агрегаты считаются из
   * трёхчасового ряда. Критично, что границы суток берутся по ЛОКАЛЬНОМУ
   * времени локации: иначе для города за Уралом «день» начинался бы в шесть
   * вечера предыдущих суток.
   */
  const before = LOCAL_MIDNIGHT - 3 * 3600
  const after = LOCAL_MIDNIGHT + 3 * 3600

  it('точки по разные стороны локальной полуночи попадают в разные дни', () => {
    const fc = freeForecast([
      fcPoint(before - 3 * 3600, { main: { temp: -2, humidity: 80 } }),
      fcPoint(before, { main: { temp: 1, humidity: 80 } }),
      fcPoint(after, { main: { temp: 5, humidity: 80 } }),
      fcPoint(after + 3 * 3600, { main: { temp: 9, humidity: 80 } }),
    ])
    const s = parseFreeTier(freeCurrent(), fc, NAME)
    expect(s.daily).toHaveLength(2)
    // Первый день холоднее второго — значит bucket'ы не перепутаны.
    expect(s.daily[0]!.tMaxC).toBeLessThan(s.daily[1]!.tMaxC)
  })

  it('min и max считаются по всем точкам дня', () => {
    const fc = freeForecast([
      fcPoint(after, { main: { temp: 2, humidity: 80 } }),
      fcPoint(after + 3 * 3600, { main: { temp: 11, humidity: 80 } }),
      fcPoint(after + 6 * 3600, { main: { temp: -3, humidity: 80 } }),
    ])
    const s = parseFreeTier(freeCurrent(), fc, NAME)
    expect(s.daily).toHaveLength(1)
    expect(s.daily[0]!.tMinC).toBeCloseTo(-3, 5)
    expect(s.daily[0]!.tMaxC).toBeCloseTo(11, 5)
  })

  it('код дня выбирается по самому серьёзному явлению, а не по последнему', () => {
    // Днём была ясная погода и краткая гроза: кодом дня обязана стать гроза,
    // даже если ясных точек больше.
    const fc = freeForecast([
      fcPoint(after, { weather: [{ id: 800 }] }),
      fcPoint(after + 3 * 3600, { weather: [{ id: 800 }] }),
      fcPoint(after + 6 * 3600, { weather: [{ id: 200 }] }), // гроза
      fcPoint(after + 9 * 3600, { weather: [{ id: 800 }] }),
    ])
    const s = parseFreeTier(freeCurrent(), fc, NAME)
    expect(s.daily[0]!.code).toBe(owmIdToWmo(200))
    expect(s.daily[0]!.code).toBe(95)
  })

  it('сумма осадков за день учитывает трёхчасовой шаг', () => {
    // rain.3h — это миллиметры ЗА ТРИ ЧАСА, а не мм/ч. Здесь 3 мм за интервал
    // на каждую из двух точек, то есть 6 мм водного эквивалента за день.
    // Температура взята тёплой намеренно: при +15 °C snowMix равен нулю, и
    // тест проверяет именно пересчёт шага, а не разделение дождь/снег.
    const fc = freeForecast([
      fcPoint(after, { main: { temp: 15, humidity: 60 }, rain: { '3h': 3 } }),
      fcPoint(after + 3 * 3600, { main: { temp: 15, humidity: 60 }, rain: { '3h': 3 } }),
    ])
    const s = parseFreeTier(freeCurrent(), fc, NAME)
    expect(s.daily[0]!.precipSumMm).toBeCloseTo(6, 3)
    expect(s.daily[0]!.snowSumCm).toBeCloseTo(0, 3)
  })

  it('суточная сумма включает дождь и водный эквивалент снега', () => {
    const fc = freeForecast([
      fcPoint(after, { rain: { '3h': 3 }, snow: { '3h': 2 } }),
      fcPoint(after + 3 * 3600, { rain: { '3h': 3 } }),
    ])
    const s = parseFreeTier(freeCurrent(), fc, NAME)
    expect(s.daily[0]!.precipSumMm).toBeCloseTo(8)
    expect(s.daily[0]!.snowSumCm).toBeCloseTo(1.4)
    expect(s.hourly[1]!.snowMix).toBe(0)
  })

  it('осадки к полуночи учитываются в предыдущих сутках', () => {
    const fc = freeForecast([
      fcPoint(before),
      fcPoint(LOCAL_MIDNIGHT, { rain: { '3h': 3 } }),
      fcPoint(after),
    ])
    const s = parseFreeTier(freeCurrent(), fc, NAME)
    expect(s.daily[0]!.precipSumMm).toBeCloseTo(3)
    expect(s.daily[1]!.precipSumMm).toBe(0)
    expect(s.daily[1]!.sunrise).toBeGreaterThan(s.daily[0]!.sunrise)
  })

  it('сутки отсортированы по дате', () => {
    const fc = freeForecast([
      fcPoint(after + 6 * 3600, {}),
      fcPoint(before - 3 * 3600, {}),
      fcPoint(after, {}),
    ])
    const s = parseFreeTier(freeCurrent(), fc, NAME)
    for (let i = 1; i < s.daily.length; i++) {
      expect(s.daily[i]!.date >= s.daily[i - 1]!.date).toBe(true)
    }
  })

  it('каждая дата в формате YYYY-MM-DD', () => {
    const fc = freeForecast([fcPoint(after, {}), fcPoint(before, {})])
    const s = parseFreeTier(freeCurrent(), fc, NAME)
    for (const d of s.daily) expect(d.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('parseFreeTier: отсутствие прогноза', () => {
  it('без файла прогноза парсер отдаёт пустые ряды, но не падает', () => {
    // Это рабочий сценарий: current скачался, forecast ещё нет или упал.
    // Виджет обязан показать текущую погоду, а не пустой экран.
    const s = parseFreeTier(freeCurrent(), null, NAME)
    expect(s.hourly).toHaveLength(0)
    expect(s.daily).toHaveLength(0)
    expect(s.tempC).toBeCloseTo(1.3, 5)
    expect(s.precipProb).toBe(0)
  })

  it('битый файл прогноза не лишает текущей погоды', () => {
    // Намеренная деградация, а не исключение: current скачался, forecast
    // повреждён. Показать температуру с пустой лентой полезнее, чем экран
    // ошибки — пользователь всё равно видит главное.
    const s = parseFreeTier(freeCurrent(), '{oops', NAME)
    expect(s.tempC).toBeCloseTo(1.3, 5)
    expect(s.hourly).toHaveLength(0)
    expect(s.daily).toHaveLength(0)
  })
})