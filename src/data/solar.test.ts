import { describe, expect, it } from 'vitest'
import {
  angularSeparationDeg,
  daylightFactor,
  localHoursFloat,
  moonIllumination,
  moonPhaseFromEpoch,
  moonPosition,
  solarDayProgress,
  solarPosition,
  starVisibility,
  sunTimes,
  toJulianDay,
} from './solar.ts'

/**
 * Тесты привязаны к величинам, которые выводятся аналитически, а не к
 * «числам из другого калькулятора». Поэтому они ловят настоящие ошибки
 * (например, неверный перевод уравнения времени в минуты, который сдвигает
 * часовой угол на 4°), а не расхождения между реализациями.
 *
 * Опорные точки:
 *   Высота солнца в солнечный полдень = 90 - |широта| + склонение.
 *   В день летнего солнцестояния склонение = +23.44°, зимнего = -23.44°,
 *   в равноденствие ≈ 0°.
 */

const LAT = 55
const UTC = (iso: string): number => Math.floor(Date.parse(iso) / 1000)

/** Момент, близкий к солнечному полудню на гринвичском меридиане. */
const NOON = '12:00:00Z'

describe('solarPosition', () => {
  it('в равноденствие на экваторе в полдень солнце почти в зените', () => {
    const p = solarPosition(UTC(`2026-03-20T${NOON}`), 0, 0)
    expect(p.elevation).toBeGreaterThan(88)
    expect(p.elevation).toBeLessThanOrEqual(90)
  })

  it('в летнее солнцестояние на 55° с.ш. высота ≈ 90 - 55 + 23.44', () => {
    const p = solarPosition(UTC(`2026-06-21T${NOON}`), LAT, 0)
    expect(p.elevation).toBeCloseTo(58.44, 0)
    expect(Math.abs(p.elevation - 58.44)).toBeLessThan(1.5)
  })

  it('в зимнее солнцестояние на 55° с.ш. высота ≈ 90 - 55 - 23.44', () => {
    const p = solarPosition(UTC(`2026-12-21T${NOON}`), LAT, 0)
    expect(Math.abs(p.elevation - 11.56)).toBeLessThan(1.5)
  })

  it('склонение в солнцестояния близко к ±23.44°', () => {
    const jun = solarPosition(UTC(`2026-06-21T${NOON}`), LAT, 0)
    const dec = solarPosition(UTC(`2026-12-21T${NOON}`), LAT, 0)
    expect(Math.abs(jun.declination - 23.44)).toBeLessThan(0.2)
    expect(Math.abs(dec.declination + 23.44)).toBeLessThan(0.2)
  })

  it('в полдень в северном полушарии солнце на юге (азимут ≈ 180°)', () => {
    const p = solarPosition(UTC(`2026-06-21T${NOON}`), LAT, 0)
    expect(Math.abs(p.azimuth - 180)).toBeLessThan(3)
  })

  it('утром азимут восточный, вечером западный', () => {
    const morning = solarPosition(UTC('2026-06-21T06:00:00Z'), LAT, 0)
    const evening = solarPosition(UTC('2026-06-21T18:00:00Z'), LAT, 0)
    expect(morning.azimuth).toBeGreaterThan(30)
    expect(morning.azimuth).toBeLessThan(150)
    expect(evening.azimuth).toBeGreaterThan(210)
    expect(evening.azimuth).toBeLessThan(330)
  })

  it('ночью солнце под горизонтом', () => {
    const p = solarPosition(UTC('2026-06-21T00:00:00Z'), LAT, 0)
    expect(p.elevation).toBeLessThan(0)
  })

  it('долгота сдвигает солнечный полдень: 4 минуты на градус', () => {
    // В lon=+30 солнечный полдень наступает на 2 часа раньше по UTC.
    const atGreenwich = solarPosition(UTC(`2026-06-21T${NOON}`), LAT, 0)
    const atEast30 = solarPosition(UTC('2026-06-21T10:00:00Z'), LAT, 30)
    expect(Math.abs(atEast30.elevation - atGreenwich.elevation)).toBeLessThan(1)
  })

  it('рефракция поднимает солнце у горизонта и почти не влияет в зените', () => {
    const p = solarPosition(UTC(`2026-06-21T${NOON}`), LAT, 0)
    expect(Math.abs(p.elevation - p.rawElevation)).toBeLessThan(0.01)

    // У самого горизонта поправка порядка половины градуса.
    const horizon = solarPosition(UTC('2026-06-21T01:30:00Z'), 70, 0)
    if (Math.abs(horizon.rawElevation) < 5) {
      expect(horizon.elevation - horizon.rawElevation).toBeGreaterThan(0.1)
    }
  })

  it('уравнение времени ограничено ±17 минут и достигает реальных экстремумов', () => {
    // Проверяем не «не ноль» (EoT законно проходит через ноль четырежды
    // в год), а размах: максимум около +16.4 мин в начале ноября, минимум
    // около -14.2 мин в середине февраля. Если перевод радиан в минуты
    // ошибочен (4 вместо 4/DEG), размах окажется ~0.3 мин вместо ~30.
    let max = -Infinity
    let min = Infinity
    for (let day = 0; day < 366; day++) {
      const t = UTC('2026-01-01T12:00:00Z') + day * 86400
      const v = solarPosition(t, LAT, 0).equationOfTime
      expect(Math.abs(v)).toBeLessThan(17)
      if (v > max) max = v
      if (v < min) min = v
    }
    expect(max).toBeGreaterThan(12)
    expect(max).toBeLessThan(17)
    expect(min).toBeLessThan(-12)
    expect(min).toBeGreaterThan(-17)
  })
})

describe('sunTimes', () => {
  it('UTC-полночь не меняет восход и закат текущих солнечных суток к востоку от Гринвича', () => {
    const before = sunTimes(UTC('2026-06-21T23:59:00Z'), 50, 60)
    const after = sunTimes(UTC('2026-06-22T00:01:00Z'), 50, 60)
    expect(before).toEqual(after)
  })

  it('на 55° с.ш. в июне день длиннее ночи', () => {
    const t = sunTimes(UTC('2026-06-21T12:00:00Z'), LAT, 0)
    expect(t.sunrise).not.toBeNull()
    expect(t.sunset).not.toBeNull()
    expect(t.dayLength).not.toBeNull()
    const hours = (t.dayLength as number) / 3600
    expect(hours).toBeGreaterThan(16)
    expect(hours).toBeLessThan(18)
  })

  it('на 55° с.ш. в декабре день короче ночи', () => {
    const t = sunTimes(UTC('2026-12-21T12:00:00Z'), LAT, 0)
    const hours = (t.dayLength as number) / 3600
    expect(hours).toBeGreaterThan(6)
    expect(hours).toBeLessThan(8)
  })

  it('в равноденствие день ≈ 12 часов на любой широте', () => {
    for (const lat of [0, 30, 55, -45]) {
      const t = sunTimes(UTC('2026-03-20T12:00:00Z'), lat, 0)
      const hours = (t.dayLength as number) / 3600
      expect(Math.abs(hours - 12)).toBeLessThan(0.4)
    }
  })

  it('за полярным кругом летом полярный день, зимой полярная ночь', () => {
    const summer = sunTimes(UTC('2026-06-21T12:00:00Z'), 78, 15)
    expect(summer.polarDay).toBe(true)
    expect(summer.sunrise).toBeNull()

    const winter = sunTimes(UTC('2026-12-21T12:00:00Z'), 78, 15)
    expect(winter.polarNight).toBe(true)
    expect(winter.sunset).toBeNull()
  })

  it('восход раньше заката, оба вокруг солнечного полдня', () => {
    const t = sunTimes(UTC('2026-06-21T12:00:00Z'), LAT, 0)
    expect(t.sunrise as number).toBeLessThan(t.sunset as number)
    expect(t.sunrise as number).toBeLessThan(t.solarNoon)
    expect(t.sunset as number).toBeGreaterThan(t.solarNoon)
  })

  it('солнечный полдень на гринвиче около 12:00 UTC с поправкой на уравнение времени', () => {
    const t = sunTimes(UTC('2026-06-21T12:00:00Z'), LAT, 0)
    const hourUtc = (t.solarNoon % 86400) / 3600
    expect(Math.abs(hourUtc - 12)).toBeLessThan(0.35)
  })
})

describe('moonPosition и фаза', () => {
  it('фаза в эпоху новолуния равна нулю', () => {
    // Эпоха: JD 2451550.1 = 2000-01-06 18:14 UTC
    const epochUnix = (2451550.1 - 2440587.5) * 86400
    expect(moonPhaseFromEpoch(epochUnix)).toBeCloseTo(0, 2)
  })

  it('через половину синодического месяца фаза ≈ 0.5', () => {
    const epochUnix = (2451550.1 - 2440587.5) * 86400
    const half = epochUnix + (29.530588853 / 2) * 86400
    const phase = moonPhaseFromEpoch(half)
    expect(Math.min(phase, 1 - phase)).toBeCloseTo(0.5, 1)
  })

  it('фаза всегда в диапазоне 0..1', () => {
    const start = UTC('2026-01-01T00:00:00Z')
    for (let i = 0; i < 400; i++) {
      const phase = moonPhaseFromEpoch(start + i * 3600)
      expect(phase).toBeGreaterThanOrEqual(0)
      expect(phase).toBeLessThan(1)
    }
  })

  it('луна возвращается примерно на то же место за сидерический месяц', () => {
    const t0 = UTC('2026-06-01T00:00:00Z')
    const a = moonPosition(t0, LAT, 0)
    const b = moonPosition(t0 + 27.321661 * 86400, LAT, 0)
    // Долгота меняется на полный оборот, поэтому сравниваем широту и расстояние.
    expect(Math.abs(a.eclipticLatitude - b.eclipticLatitude)).toBeLessThan(3)
    expect(Math.abs(a.distanceKm - b.distanceKm)).toBeLessThan(20000)
  })

  it('расстояние до луны в пределах 356..407 тыс. км', () => {
    const start = UTC('2026-01-01T00:00:00Z')
    for (let i = 0; i < 700; i += 7) {
      const m = moonPosition(start + i * 3600, LAT, 0)
      expect(m.distanceKm).toBeGreaterThan(356000)
      expect(m.distanceKm).toBeLessThan(407000)
    }
  })

  it('высота луны всегда в -90..90', () => {
    const start = UTC('2026-03-01T00:00:00Z')
    for (let i = 0; i < 500; i += 5) {
      const m = moonPosition(start + i * 3600, 40, 20)
      expect(m.elevation).toBeGreaterThanOrEqual(-90)
      expect(m.elevation).toBeLessThanOrEqual(90)
    }
  })
})

describe('moonIllumination и угловое расстояние', () => {
  it('тела в одной точке → освещённость 0 (новолуние)', () => {
    expect(moonIllumination(20, 180, 20, 180)).toBeCloseTo(0, 5)
  })

  it('тела в противоположных точках сферы → освещённость 1 (полнолуние)', () => {
    // Антипод точки (elev 20, az 180) — это (elev -20, az 0), а не (20, 0):
    // две точки на одной высоте и в противоположных азимутах разделены
    // лишь 140°, а не 180°.
    expect(moonIllumination(20, 180, -20, 0)).toBeCloseTo(1, 5)
    expect(moonIllumination(-30, 90, 30, 270)).toBeCloseTo(1, 5)
  })

  it('разделение на 140° даёт освещённость (1-cos140°)/2', () => {
    const v = moonIllumination(20, 180, 20, 0)
    expect(v).toBeCloseTo((1 - Math.cos((140 * Math.PI) / 180)) / 2, 4)
  })

  it('квадратура (90°) → освещённость 0.5', () => {
    expect(moonIllumination(0, 180, 0, 270)).toBeCloseTo(0.5, 5)
  })

  it('угловое расстояние симметрично и равно 180 для антиподов', () => {
    expect(angularSeparationDeg(10, 20, 10, 20)).toBeCloseTo(0, 5)
    expect(angularSeparationDeg(0, 0, 0, 180)).toBeCloseTo(180, 3)
    expect(angularSeparationDeg(30, 40, 30, 40)).toBeCloseTo(0, 5)
  })

  it('освещённость луны в реальную дату согласуется с календарной фазой', () => {
    // Грубая проверка согласованности двух независимых оценок фазы:
    // геометрической (через положение тел) и календарной (через эпоху).
    // Расходиться могут, но обе обязаны быть в 0..1 и не противоречить
    // друг другу грубо — в полнолуние обе около 1, в новолуние около 0.
    const start = UTC('2026-01-01T00:00:00Z')
    let mismatches = 0
    let samples = 0
    // Экватор и часовой шаг: на 55° с.ш. оба тела одновременно над горизонтом
    // бывают редко, и выборка вышла бы слишком маленькой для статистики.
    for (let i = 0; i < 24 * 90; i++) {
      const t = start + i * 3600
      const sun = solarPosition(t, 0, 0)
      const moon = moonPosition(t, 0, 0)
      // Сравниваем только когда оба тела над горизонтом, иначе геометрия
      // не даёт информации о фазе.
      if (sun.elevation < 0 || moon.elevation < 0) continue
      const geo = moonIllumination(sun.elevation, sun.azimuth, moon.elevation, moon.azimuth)
      const cal = moonPhaseFromEpoch(t)
      // Календарная фаза 0/1 = новолуние, 0.5 = полнолуние.
      const calIllum = (1 - Math.cos(cal * 2 * Math.PI)) / 2
      samples++
      if (Math.abs(geo - calIllum) > 0.45) mismatches++
    }
    expect(samples).toBeGreaterThan(100)
    expect(mismatches / samples).toBeLessThan(0.15)
  })
})

describe('производные величины для сцены', () => {
  it('daylightFactor: ночь 0, день 1, сумерки между', () => {
    expect(daylightFactor(-10)).toBe(0)
    expect(daylightFactor(10)).toBe(1)
    const twilight = daylightFactor(-2)
    expect(twilight).toBeGreaterThan(0)
    expect(twilight).toBeLessThan(1)
  })

  it('daylightFactor монотонно растёт', () => {
    let prev = daylightFactor(-8)
    for (let e = -7; e <= 4; e += 0.5) {
      const cur = daylightFactor(e)
      expect(cur).toBeGreaterThanOrEqual(prev)
      prev = cur
    }
  })

  it('звёзды видны только ночью и только в ясную погоду', () => {
    expect(starVisibility(-20, 0, 0, -30)).toBeCloseTo(1, 5)
    expect(starVisibility(10, 0, 0, -30)).toBe(0)
    // Сплошная облачность гасит звёзды полностью.
    expect(starVisibility(-20, 1, 0, -30)).toBeCloseTo(0, 5)
  })

  it('полная луна вымывает звёзды, но не полностью', () => {
    const noMoon = starVisibility(-20, 0, 0, -30)
    const fullMoonUp = starVisibility(-20, 0, 1, 60)
    expect(fullMoonUp).toBeLessThan(noMoon)
    expect(fullMoonUp).toBeGreaterThan(noMoon * 0.2)
  })

  it('луна под горизонтом не мешает звёздам', () => {
    expect(starVisibility(-20, 0, 1, -30)).toBeCloseTo(1, 5)
  })

  it('localHoursFloat учитывает смещение таймзоны', () => {
    const t = UTC('2026-06-21T12:00:00Z')
    expect(localHoursFloat(t, 0)).toBeCloseTo(12, 5)
    expect(localHoursFloat(t, 3 * 3600)).toBeCloseTo(15, 5)
    expect(localHoursFloat(t, -5 * 3600)).toBeCloseTo(7, 5)
    // Переход через полночь.
    expect(localHoursFloat(t, 13 * 3600)).toBeCloseTo(1, 5)
    expect(localHoursFloat(t, -13 * 3600)).toBeCloseTo(23, 5)
  })

  it('solarDayProgress: 0 на восходе, 0.5 в полдень, 1 на закате', () => {
    const t = UTC('2026-06-21T12:00:00Z')
    const st = sunTimes(t, LAT, 0)
    expect(solarDayProgress(st.sunrise as number, LAT, 0)).toBeCloseTo(0, 3)
    expect(solarDayProgress(st.sunset as number, LAT, 0)).toBeCloseTo(1, 3)
    expect(solarDayProgress(st.solarNoon, LAT, 0)).toBeCloseTo(0.5, 2)
  })

  it('toJulianDay согласуется с известной эпохой J2000', () => {
    // 2000-01-01 12:00 TT ≈ 12:00 UTC для наших целей, JD = 2451545.0
    expect(toJulianDay(Date.parse('2000-01-01T12:00:00Z') / 1000)).toBeCloseTo(2451545.0, 4)
  })
})
