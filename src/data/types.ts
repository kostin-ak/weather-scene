/**
 * Контракт данных.
 *
 * Главный принцип: `WeatherSnapshot` НЕ содержит полей, которые гарантированно
 * есть только у одного провайдера. Всё, чего провайдер не отдал, — null, и
 * derive.ts обязан это заместить вычислением. Именно поэтому OWM One Call,
 * бесплатный OWM, Open-Meteo и моки сходятся в одну модель.
 */

export type DataSourceId = 'mock' | 'synthetic' | 'openmeteo' | 'owm'

export interface HourlyPoint {
  /** Unix-секунды UTC. Локальное время = instant + tzOffsetSec. */
  t: number
  tempC: number
  feelsLikeC: number
  dewPointC: number
  /** мм водного эквивалента за час */
  precipMmH: number
  /** 0 = весь дождь, 1 = весь снег */
  snowMix: number
  /** вероятность осадков 0..1 */
  precipProb: number
  cloud: number
  visibilityM: number
  windMs: number
  windDirDeg: number
  gustMs: number
  /** WMO weather code */
  code: number
  uvIndex: number
}

export interface DailyPoint {
  /** Локальная дата в формате YYYY-MM-DD */
  date: string
  code: number
  tMinC: number
  tMaxC: number
  uvMax: number
  precipSumMm: number
  snowSumCm: number
  sunrise: number
  sunset: number
  /** 0 = новолуние, 0.5 = полнолуние, 1 = снова новолуние */
  moonPhase: number | null
}

export interface WeatherSnapshot {
  /** Момент, на который актуальны данные (unix sec UTC) */
  asOf: number
  temperatureHistory?: Array<{
    t: number
    tempC: number
    /** Сумма свежего снега за час перед t, см. */
    snowCm?: number
    /** Сумма дождя и ливневых осадков за час перед t, мм воды. */
    rainMm?: number
    /** Скорость ветра на высоте 10 м, м/с. */
    windMs?: number
  }>
  /** Смещение локации от UTC в секундах, из ответа API */
  tzOffsetSec: number
  lat: number
  lon: number
  locationName: string
  source: DataSourceId
  /** true, если данные отдаются из кэша после неудачного обновления */
  stale: boolean

  /* --- Текущие условия --- */
  tempC: number
  feelsLikeC: number
  dewPointC: number
  pressureHpa: number
  /** 0..1 */
  humidity: number
  windMs: number
  windDirDeg: number
  gustMs: number
  visibilityM: number
  uvIndex: number
  shortwaveWm2: number
  /** J/kg, драйвер интенсивности грозы */
  cape: number
  snowDepthM: number | null
  freezingLevelM: number | null

  /* --- Облачность: три слоя — это не украшение, а данные Open-Meteo.
         Именно они дают честный параллакс вместо одной «ваты». --- */
  cloudLow: number
  cloudMid: number
  cloudHigh: number
  cloudTotal: number

  /* --- Осадки --- */
  precipMmH: number
  rainMmH: number
  snowCmH: number
  precipProb: number
  snowMix: number

  code: number
  isDay: boolean

  /* --- Астрономия от провайдера (может отсутствовать) --- */
  sunrise: number | null
  sunset: number | null
  moonrise: number | null
  moonset: number | null
  moonPhase: number | null

  hourly: HourlyPoint[]
  daily: DailyPoint[]
}

/**
 * Непрерывный вектор параметров сцены.
 *
 * Принципиальное решение: здесь нет enum'ов и «режимов погоды». Каждое поле —
 * float, и рендер интерполирует между состояниями, а не переключает пресеты.
 * Именно это даёт бесконечное разнообразие вместо десяти иконок.
 *
 * Поля разделены на две группы:
 *   - астрономия: пересчитывается КАЖДЫЙ КАДР от стенных часов, потому что
 *     солнце должно двигаться плавно между опросами API;
 *   - погода: приходит из snapshot и проходит через SceneParamSmoother.
 */
export interface SceneParams {
  /* --- Астрономия (не сглаживается — и так непрерывна) --- */
  solarElevation: number
  solarAzimuth: number
  moonElevation: number
  moonAzimuth: number
  moonPhase: number
  /** 0..1, доля освещённого диска */
  moonIllum: number
  /** 0 = астрономическая ночь, 1 = полный день */
  daylight: number
  /** Локальные часы как float, для UI и для суточных эффектов */
  localHours: number

  /* --- Погода (сглаживается) --- */
  cloudLow: number
  cloudMid: number
  cloudHigh: number
  cloudTotal: number
  precipNorm: number
  snowMix: number
  windNorm: number
  gustNorm: number
  windDirDeg: number
  fogNorm: number
  tempNorm: number
  coldFactor: number
  heatFactor: number
  /** 0..1, насколько близко точка росы к температуре — конденсат на стекле */
  condensation: number
  stormNorm: number
  /** 0..1, яркость солнца с учётом радиации и UV */
  sunStrength: number
  humidity: number
}

/**
 * Значения, которые нужно показать в UI, уже в выбранных единицах.
 * Отдельный тип, чтобы перевод единиц не расползался по коду отрисовки.
 */
export interface UiValues {
  tempText: string
  feelsText: string
  pressureText: string
  windText: string
  visibilityText: string
  humidityText: string
  uvText: string
  dewPointText: string
  precipText: string
  conditionText: string
  localTimeText: string
}
