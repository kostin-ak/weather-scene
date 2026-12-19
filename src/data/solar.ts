/**
 * Астрономия: положение Солнца и Луны, фаза Луны, восход/закат.
 *
 * Почему это считается локально, а не берётся из API:
 *   1. Опрос погоды раз в 10 минут, а солнце должно ехать каждый кадр.
 *   2. Расчёт идёт от (lat, lon, UTC-момент), поэтому не зависит ни от
 *      часового пояса ОС, ни от того, что вернул провайдер. Если на машине
 *      выставлен неверный пояс, солнце всё равно окажется там, где надо.
 *   3. Это же даёт корректный дневной ход в моках: сценарий «golden hour»
 *      выглядит как золотой час в любой день, а не только в день записи.
 *
 * Алгоритм Солнца — NOAA Solar Calculator (тот же, что на spreadsheet
 * NOAA), включая атмосферную рефракцию. Рефракция у горизонта обязательна:
 * без неё восход и закат уезжают на ~0.5°, а на закате это заметно глазом.
 */

import { DEG, clamp, clamp01, fract, smoothstep } from '../core/math.ts'

export interface HorizontalCoords {
  /** Угол над горизонтом в градусах. Отрицательный = под горизонтом. */
  elevation: number
  /** Азимут в градусах от севера по часовой стрелке. */
  azimuth: number
}

export interface SolarPosition extends HorizontalCoords {
  /** Высота без поправки на рефракцию, для отладки. */
  rawElevation: number
  /** Склонение Солнца, градусы. */
  declination: number
  /** Уравнение времени, минуты. */
  equationOfTime: number
}

/** Julian Day из unix-секунд UTC. */
export function toJulianDay(unixSeconds: number): number {
  return unixSeconds / 86400 + 2440587.5
}

/** Julian Century от J2000.0 */
function toJulianCentury(jd: number): number {
  return (jd - 2451545) / 36525
}

function sinDeg(d: number): number {
  return Math.sin(d * DEG)
}
function cosDeg(d: number): number {
  return Math.cos(d * DEG)
}
function tanDeg(d: number): number {
  return Math.tan(d * DEG)
}
function acosDeg(v: number): number {
  return Math.acos(clamp(v, -1, 1)) / DEG
}
function asinDeg(v: number): number {
  return Math.asin(clamp(v, -1, 1)) / DEG
}
function atan2Deg(y: number, x: number): number {
  return Math.atan2(y, x) / DEG
}

/**
 * Положение Солнца для момента и точки.
 * @param unixSeconds момент в UTC
 * @param lat широта, градусы (север положительный)
 * @param lon долгота, градусы (восток положительный)
 */
export function solarPosition(unixSeconds: number, lat: number, lon: number): SolarPosition {
  const jd = toJulianDay(unixSeconds)
  const T = toJulianCentury(jd)

  // Геометрическая средняя долгота Солнца
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360
  // Средняя аномалия
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T)
  // Эксцентриситет земной орбиты
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T)

  // Уравнение центра
  const C =
    sinDeg(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    sinDeg(2 * M) * (0.019993 - 0.000101 * T) +
    sinDeg(3 * M) * 0.000289

  const trueLong = L0 + C
  // Видимая долгота (с поправкой на нутацию и аберрацию)
  const omega = 125.04 - 1934.136 * T
  const lambda = trueLong - 0.00569 - 0.00478 * sinDeg(omega)

  // Наклон эклиптики
  const eps0 =
    23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60
  const eps = eps0 + 0.00256 * cosDeg(omega)

  const declination = asinDeg(sinDeg(eps) * sinDeg(lambda))

  // Уравнение времени, минуты.
  // Скобка безразмерна (результат синусов), поэтому перевод в минуты времени
  // это 4 × (180/π) = 4/DEG ≈ 229.18, а не просто 4: один градус часового угла
  // равен 4 минутам времени. Ошибка здесь сдвигает часовой угол на 4°, что
  // на закате видно невооружённым глазом.
  const y = tanDeg(eps / 2) ** 2
  const eqTime =
    (4 *
      (y * sinDeg(2 * L0) -
        2 * e * sinDeg(M) +
        4 * e * y * sinDeg(M) * cosDeg(2 * L0) -
        0.5 * y * y * sinDeg(4 * L0) -
        1.25 * e * e * sinDeg(2 * M))) /
    DEG

  // Истинное солнечное время и часовой угол
  const minutesUtc = (((unixSeconds % 86400) + 86400) % 86400) / 60
  let trueSolarTime = (minutesUtc + eqTime + 4 * lon) % 1440
  if (trueSolarTime < 0) trueSolarTime += 1440
  const hourAngle = trueSolarTime / 4 < 0 ? trueSolarTime / 4 + 180 : trueSolarTime / 4 - 180

  const zenithCos =
    sinDeg(lat) * sinDeg(declination) + cosDeg(lat) * cosDeg(declination) * cosDeg(hourAngle)
  const zenith = acosDeg(zenithCos)
  const rawElevation = 90 - zenith

  // Азимут по NOAA
  let azimuth: number
  const azDenom = cosDeg(lat) * sinDeg(zenith)
  if (Math.abs(azDenom) > 0.001) {
    let azRad = (sinDeg(lat) * cosDeg(zenith) - sinDeg(declination)) / azDenom
    azRad = clamp(azRad, -1, 1)
    azimuth = 180 - acosDeg(azRad)
    if (hourAngle > 0) azimuth = -azimuth
  } else {
    azimuth = lat > 0 ? 180 : 0
  }
  if (azimuth < 0) azimuth += 360

  return {
    elevation: rawElevation + refractionDeg(rawElevation),
    rawElevation,
    azimuth,
    declination,
    equationOfTime: eqTime,
  }
}

/**
 * Атмосферная рефракция, градусы.
 * Сильнее всего у горизонта (~0.57°), что как раз там и важно: без поправки
 * солнечный диск на закате «уходит» под горизонт на полдиаметра раньше.
 */
export function refractionDeg(elevationDeg: number): number {
  const te = elevationDeg
  let r: number
  if (te > 85) {
    r = 0
  } else {
    const t = tanDeg(te)
    if (te > 5) {
      r = 58.1 / t - 0.07 / t ** 3 + 0.000086 / t ** 5
    } else if (te > -0.575) {
      r = 1735 + te * (-518.2 + te * (103.4 + te * (-12.79 + te * 0.711)))
    } else {
      r = -20.772 / t
    }
  }
  return r / 3600
}

/**
 * Восход и закат.
 * Зенит 90.833° — стандарт NOAA: учитывает и рефракцию, и угловой радиус диска.
 * Возвращает null для полярной ночи / полярного дня.
 */
export interface SunTimes {
  sunrise: number | null
  sunset: number | null
  /** Unix-секунды UTC местного солнечного полдня. */
  solarNoon: number
  /** Продолжительность светового дня в секундах, null если солнце не заходит/не встаёт. */
  dayLength: number | null
  /** true, если в эти сутки солнце не заходит (полярный день). */
  polarDay: boolean
  /** true, если в эти сутки солнце не встаёт (полярная ночь). */
  polarNight: boolean
}

export function sunTimes(unixSeconds: number, lat: number, lon: number): SunTimes {
  // Местная дата по среднему солнечному времени. Эфемериды считаем в полдень этой даты.
  const longitudeOffsetSec = lon * 240
  const dayStartUtc = Math.floor((unixSeconds + longitudeOffsetSec) / 86400) * 86400
  const jd = toJulianDay(dayStartUtc + 43200 - longitudeOffsetSec)
  const T = toJulianCentury(jd)
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T)
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T)
  const C =
    sinDeg(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    sinDeg(2 * M) * (0.019993 - 0.000101 * T) +
    sinDeg(3 * M) * 0.000289
  const lambda = L0 + C - 0.00569 - 0.00478 * sinDeg(125.04 - 1934.136 * T)
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60
  const eps = eps0 + 0.00256 * cosDeg(125.04 - 1934.136 * T)
  const decl = asinDeg(sinDeg(eps) * sinDeg(lambda))
  const y = tanDeg(eps / 2) ** 2
  const eqTime =
    (4 *
      (y * sinDeg(2 * L0) -
        2 * e * sinDeg(M) +
        4 * e * y * sinDeg(M) * cosDeg(2 * L0) -
        0.5 * y * y * sinDeg(4 * L0) -
        1.25 * e * e * sinDeg(2 * M))) /
    DEG

  const cosH = cosDeg(90.833) / (cosDeg(lat) * cosDeg(decl)) - tanDeg(lat) * tanDeg(decl)

  // Солнечный полдень в минутах UTC
  const noonMinutes = 720 - 4 * lon - eqTime
  const solarNoon = dayStartUtc + (noonMinutes * 60)

  if (cosH > 1) {
    return {
      sunrise: null,
      sunset: null,
      solarNoon,
      dayLength: null,
      polarDay: false,
      polarNight: true,
    }
  }
  if (cosH < -1) {
    return {
      sunrise: null,
      sunset: null,
      solarNoon,
      dayLength: null,
      polarDay: true,
      polarNight: false,
    }
  }

  const halfDayMinutes = acosDeg(cosH) * 4
  return {
    sunrise: solarNoon - halfDayMinutes * 60,
    sunset: solarNoon + halfDayMinutes * 60,
    solarNoon,
    dayLength: halfDayMinutes * 2 * 60,
    polarDay: false,
    polarNight: false,
  }
}

/* ------------------------------------------------------------------ */
/* Луна                                                                */
/* ------------------------------------------------------------------ */

export interface MoonPosition extends HorizontalCoords {
  /** Расстояние до Луны, км. */
  distanceKm: number
  /** Эклиптическая долгота, градусы. */
  eclipticLongitude: number
  /** Эклиптическая широта, градусы. */
  eclipticLatitude: number
}

/**
 * Низкоточное положение Луны (Astronomical Almanac), точность ~0.3° по долготе.
 * Для декоративного диска этого более чем достаточно: видимый диаметр Луны 0.5°,
 * то есть ошибка меньше диаметра.
 */
export function moonPosition(unixSeconds: number, lat: number, lon: number): MoonPosition {
  const jd = toJulianDay(unixSeconds)
  const d = jd - 2451545.0

  const Lp = 218.316 + 13.176396 * d // средняя долгота Луны
  const Mp = 134.963 + 13.064993 * d // средняя аномалия Луны
  const F = 93.272 + 13.22935 * d // средняя дистанция Луны

  const lambda = Lp + 6.289 * sinDeg(Mp) // эклиптическая долгота
  const beta = 5.128 * sinDeg(F) // эклиптическая широта
  const distanceKm = 385001 - 20905 * cosDeg(Mp)

  // Наклон эклиптики
  const T = toJulianCentury(jd)
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60

  // Эклиптические → экваториальные.
  //   RA  = atan2( sin λ · cos ε − tan β · sin ε , cos λ )
  //   Dec = asin ( sin β · cos ε + cos β · sin ε · sin λ )
  const raDeg = atan2Deg(
    sinDeg(lambda) * cosDeg(eps0) - tanDeg(beta) * sinDeg(eps0),
    cosDeg(lambda),
  )
  const decDeg = asinDeg(sinDeg(beta) * cosDeg(eps0) + cosDeg(beta) * sinDeg(eps0) * sinDeg(lambda))

  // Экваториальные → горизонтальные
  const gmst = (280.46061837 + 360.98564736629 * d) % 360
  const lst = (gmst + lon + 360) % 360
  const haDeg = ((lst - raDeg + 540) % 360) - 180

  const sinElev = sinDeg(lat) * sinDeg(decDeg) + cosDeg(lat) * cosDeg(decDeg) * cosDeg(haDeg)
  const elevation = asinDeg(sinElev)
  let azimuth = atan2Deg(
    sinDeg(haDeg),
    cosDeg(haDeg) * sinDeg(lat) - tanDeg(decDeg) * cosDeg(lat),
  )
  azimuth = (azimuth + 180 + 360) % 360

  return {
    elevation,
    azimuth,
    distanceKm,
    eclipticLongitude: ((lambda % 360) + 360) % 360,
    eclipticLatitude: beta,
  }
}

/**
 * Фаза Луны по синодическому месяцу.
 * Эпоха: новолуние 2000-01-06 18:14 UTC (JD 2451550.1).
 * @returns 0 = новолуние, 0.25 = первая четверть, 0.5 = полнолуние, 0.75 = последняя.
 */
export function moonPhaseFromEpoch(unixSeconds: number): number {
  const SYNODIC = 29.530588853
  const jd = toJulianDay(unixSeconds)
  return fract((jd - 2451550.1) / SYNODIC)
}

/**
 * Освещённая доля диска 0..1.
 *
 * Считается из реального углового расстояния между Солнцем и Луной, а не из
 * календарной фазы: это точнее и не расходится с положением тел на небе.
 * E = 0 → новолуние (0), E = 180° → полнолуние (1).
 */
export function moonIllumination(sunElev: number, sunAz: number, moonElev: number, moonAz: number): number {
  const elong = angularSeparationDeg(sunElev, sunAz, moonElev, moonAz)
  return clamp01((1 - Math.cos(elong * DEG)) / 2)
}

/** Угловое расстояние между двумя точками небесной сферы, градусы. */
export function angularSeparationDeg(
  elev1: number,
  az1: number,
  elev2: number,
  az2: number,
): number {
  const cosD =
    sinDeg(elev1) * sinDeg(elev2) +
    cosDeg(elev1) * cosDeg(elev2) * cosDeg(az1 - az2)
  return acosDeg(cosD)
}

/* ------------------------------------------------------------------ */
/* Производные величины для сцены                                      */
/* ------------------------------------------------------------------ */

/**
 * Фактор дневного света 0..1.
 *
 * Пороги выбраны по гражданским сумеркам: -6° — конец гражданских сумерек,
 * +2° — диск полностью поднялся. Именно в этом диапазоне небо меняется
 * быстрее всего, и здесь нужна самая плотная интерполяция палитры.
 */
export function daylightFactor(solarElevationDeg: number): number {
  return smoothstep(-6, 2, solarElevationDeg)
}

/**
 * Видимость звёзд 0..1.
 *
 * Три независимых множителя:
 *   - темнота неба (солнце ниже -4° — начинают появляться яркие звёзды,
 *     ниже -14° — видно всё);
 *   - облачность: степенная, потому что звёзды пропадают непропорционально
 *     быстро — при 50% облачности их уже почти нет;
 *   - засветка Луной: полная Луна вымывает слабые звёзды, но не все.
 */
export function starVisibility(
  solarElevationDeg: number,
  cloudTotal01: number,
  moonIllum01: number,
  moonElevationDeg: number,
): number {
  const darkness = smoothstep(-4, -14, solarElevationDeg)
  const clouds = 1 - Math.pow(clamp01(cloudTotal01), 1.5)
  // Луна мешает только когда она над горизонтом.
  const moonUp = smoothstep(-5, 10, moonElevationDeg)
  const moonWash = 1 - 0.65 * moonIllum01 * moonUp
  return clamp01(darkness * clouds * moonWash)
}

/**
 * Насколько «размытым» выглядит солнечный диск сквозь облака.
 * 0 = чистое небо, резкий диск с halo; 1 = сплошная облачность, диска нет,
 * остаётся только общее светлое пятно.
 */
export function sunDiffusion(cloudTotal01: number, cloudHigh01: number): number {
  // Перистые облака размывают диск, но оставляют яркое пятно, поэтому
  // вклад upper-слоя меньше, чем суммарный.
  return clamp01(cloudTotal01 * 0.75 + cloudHigh01 * 0.25)
}

/** Нормированная угловая позиция солнца вдоль дневной дуги, 0..1 (для UI-дуги). */
export function solarDayProgress(unixSeconds: number, lat: number, lon: number): number {
  const t = sunTimes(unixSeconds, lat, lon)
  if (t.sunrise === null || t.sunset === null) return 0.5
  return clamp01((unixSeconds - t.sunrise) / Math.max(1, t.sunset - t.sunrise))
}

/** Локальные часы как float из unix-секунд и смещения таймзоны. */
export function localHoursFloat(unixSeconds: number, tzOffsetSec: number): number {
  const local = unixSeconds + tzOffsetSec
  return (((local % 86400) + 86400) % 86400) / 3600
}
