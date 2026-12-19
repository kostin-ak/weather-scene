/**
 * Производный слой: WeatherSnapshot → SceneParams → SceneFrame.
 *
 * Здесь живёт главное архитектурное решение проекта. Погода НЕ маппится в
 * набор дискретных состояний. Она превращается в вектор непрерывных float'ов,
 * а рендер интерполирует между ними. Поэтому разнообразие не ограничено
 * числом пресетов — их буквально бесконечно много, и переход между любыми
 * двумя состояниями плавный.
 *
 * Три уровня:
 *   1. deriveTargetParams  — snapshot → целевые SceneParams (ступенчатые)
 *   2. SpringBank          — целевые → сглаженные SceneParams
 *   3. buildSceneFrame     — сглаженные → всё, что нужно шейдерам за кадр
 */

import {
  clamp,
  clamp01,
  hpaToMmHg,
  lerp,
  precipIntensityNorm,
  precipitationSnowShare,
  remap,
  smoothstep,
  windVector,
  type Rgb,
} from '../core/math.ts'
import {
  ambientFromSky,
  sampleSky,
  temperatureGrade,
  type SkyColors,
} from './palette.ts'
import {
  daylightFactor,
  localHoursFloat,
  moonIllumination,
  moonPhaseFromEpoch,
  moonPosition,
  solarDayProgress,
  solarPosition,
  starVisibility as computeStarVisibility,
  sunDiffusion as computeSunDiffusion,
} from './solar.ts'
import type { HourlyPoint, SceneParams, UiValues, WeatherSnapshot } from './types.ts'
import { wmo } from './wmo.ts'
import {
  fmtClock,
  fmtPrecip,
  fmtPressure,
  fmtTemp,
  fmtUv,
  fmtVisibility,
  fmtWind,
  pressureUnitLabel,
  windDirectionLabel,
} from './units.ts'
import type { WidgetSettings } from '../platform/adapter.ts'

/* ------------------------------------------------------------------ */
/* 1. Интерполяция часового ряда                                       */
/* ------------------------------------------------------------------ */

/**
 * Семплирует часовой массив в дробном моменте времени.
 *
 * Зачем: `precipitation` у Open-Meteo — это сумма за ПРЕДЫДУЩИЙ час. Величина
 * ступенчатая по построению, и на границе часа дождь «включается» мгновенно.
 * Интерполяция по дробному часу убирает ступеньку ещё до сглаживания, а
 * сглаживание убирает остаток.
 *
 * Границы: до начала массива и после конца возвращаем крайние точки (плоская
 * экстраполяция). Альтернатива — зацикливание — дала бы физически бессмысленный
 * скачок на стыке прогноза.
 */
export function sampleHourly(snapshot: WeatherSnapshot, atUnix: number): HourlyPoint | null {
  const h = snapshot.hourly
  if (h.length === 0) return null
  if (h.length === 1) return h[0]!

  const first = h[0]!
  const last = h[h.length - 1]!
  if (atUnix <= first.t) return first
  if (atUnix >= last.t) return last

  // Бинарный поиск: массив отсортирован по времени, а семплируем мы каждый кадр.
  let lo = 0
  let hi = h.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (h[mid]!.t <= atUnix) lo = mid
    else hi = mid
  }
  const a = h[lo]!
  const b = h[hi]!
  const span = b.t - a.t
  const t = span <= 0 ? 0 : clamp01((atUnix - a.t) / span)
  const precipMmH = lerp(a.precipMmH, b.precipMmH, t)
  const snowWaterMmH = lerp(a.precipMmH * a.snowMix, b.precipMmH * b.snowMix, t)

  return {
    t: atUnix,
    tempC: lerp(a.tempC, b.tempC, t),
    feelsLikeC: lerp(a.feelsLikeC, b.feelsLikeC, t),
    dewPointC: lerp(a.dewPointC, b.dewPointC, t),
    precipMmH,
    snowMix: precipMmH > 0 ? precipitationSnowShare(snowWaterMmH, precipMmH) : lerp(a.snowMix, b.snowMix, t),
    precipProb: lerp(a.precipProb, b.precipProb, t),
    cloud: lerp(a.cloud, b.cloud, t),
    visibilityM: lerp(a.visibilityM, b.visibilityM, t),
    windMs: lerp(a.windMs, b.windMs, t),
    windDirDeg: lerpAngle(a.windDirDeg, b.windDirDeg, t),
    gustMs: lerp(a.gustMs, b.gustMs, t),
    code: t < 0.5 ? a.code : b.code,
    uvIndex: lerp(a.uvIndex, b.uvIndex, t),
  }
}

/**
 * Интерполяция углов через кратчайшую дугу.
 * Напрямую lerp(350, 10, 0.5) дал бы 180 — ветер «провернулся» бы через юг.
 */
export function lerpAngle(a: number, b: number, t: number): number {
  const d = ((((b - a) % 360) + 540) % 360) - 180
  return ((a + d * t) % 360 + 360) % 360
}

/**
 * Единичный вектор дрейфа воздуха в uv-пространстве (ось y смотрит вверх).
 *
 * Метеонаправление — это ОТКУДА дует, поэтому воздух движется в обратную
 * сторону: +180°. Север в uv — это вверх, поэтому y-компонента берётся через
 * cos, а не через −cos: для ветра с севера выходит (0, −1), то есть движение
 * на юг, вниз по кадру.
 *
 * Вынесено из engine.ts в чистую функцию намеренно: знак здесь перепутать
 * очень легко (я сам сначала написал −cos), а проверяется он таблицей из
 * четырёх сторон света в тестах. В шейдере такую ошибку не видно — облака
 * просто уезжают не туда, и это легко списать на «ветер слабый».
 */
export function windDriftVector(windDirDeg: number): { x: number; y: number } {
  const to = ((windDirDeg + 180) * Math.PI) / 180
  return { x: Math.sin(to), y: Math.cos(to) }
}

/* ------------------------------------------------------------------ */
/* 2. Целевые параметры сцены                                          */
/* ------------------------------------------------------------------ */

export interface DeriveInput {
  snapshot: WeatherSnapshot
  /** Момент, на который считаем (unix sec UTC). Обычно Date.now()/1000. */
  now: number
  lat: number
  lon: number
}

/**
 * Целевые SceneParams до сглаживания.
 *
 * Астрономия считается здесь же, но сглаживаться НЕ должна: она и так
 * непрерывна, а сглаживание внесло бы отставание солнца от реального времени.
 * Поэтому SpringBank скармливается только погодной частью.
 */
export function deriveTargetParams(input: DeriveInput): SceneParams {
  const { snapshot, now, lat, lon } = input

  const sun = solarPosition(now, lat, lon)
  const moon = moonPosition(now, lat, lon)
  const moonPhase = snapshot.moonPhase ?? moonPhaseFromEpoch(now)
  const illum = moonIllumination(sun.elevation, sun.azimuth, moon.elevation, moon.azimuth)

  const { precipMmH, snowMix, windMs, gustMs, visibilityM } = snapshot
  const info = wmo(snapshot.code)
  const cloudLow = clamp01(snapshot.cloudLow)
  const cloudMid = clamp01(snapshot.cloudMid)
  const cloudHigh = clamp01(snapshot.cloudHigh)
  const cloudTotal = clamp01(snapshot.cloudTotal)

  const tempC = snapshot.tempC
  const dewPointC = snapshot.dewPointC

  // Видимость может отсутствовать у провайдера: тогда полагаемся на WMO-код.
  const visFog =
    Number.isFinite(visibilityM) && visibilityM > 0
      ? 1 - smoothstep(200, 20000, visibilityM)
      : 0
  const codeFog = info.fog ? 0.6 : 0
  const fogNorm = clamp01(Math.max(visFog, codeFog))

  // CAPE — физическая мера энергии конвекции. 2500 Дж/кг — уверенная гроза.
  const capeFactor = clamp01(Math.max(0, snapshot.cape) / 2500)
  const stormNorm = clamp01((info.thunder ? 0.5 : 0) + capeFactor * 0.5)

  // Яркость солнца. shortwave_radiation — самая физичная величина
  // (~1000 Вт/м² в ясный полдень), но есть не у всех провайдеров,
  // поэтому запасной вариант — дневной свет минус облачность.
  const sunStrength =
    snapshot.shortwaveWm2 > 0
      ? clamp01(snapshot.shortwaveWm2 / 1000)
      : clamp01(daylightFactor(sun.elevation) * (1 - cloudTotal * 0.9))

  return {
    /* --- астрономия: без сглаживания --- */
    solarElevation: sun.elevation,
    solarAzimuth: sun.azimuth,
    moonElevation: moon.elevation,
    moonAzimuth: moon.azimuth,
    moonPhase,
    moonIllum: illum,
    daylight: daylightFactor(sun.elevation),
    localHours: localHoursFloat(now, snapshot.tzOffsetSec),

    /* --- погода: уходит в SpringBank --- */
    cloudLow,
    cloudMid,
    cloudHigh,
    cloudTotal,
    // Провайдер может округлить слабые осадки до нуля. Минимум относится только к сцене.
    precipNorm: Math.max(precipIntensityNorm(precipMmH), info.precip ? .085 : 0),
    snowMix: info.snow && !snowMix ? 1 : clamp01(snowMix),
    windNorm: clamp01(windMs / 25),
    gustNorm: clamp01(gustMs / 35),
    windDirDeg: ((snapshot.windDirDeg % 360) + 360) % 360,
    fogNorm,
    tempNorm: smoothstep(-30, 45, tempC),
    coldFactor: smoothstep(2, -6, tempC),
    heatFactor: smoothstep(28, 42, tempC),
    // Чем ближе точка росы к температуре, тем сильнее конденсат на стекле.
    // Порог 6 °C — типичный перепад для «сухого» воздуха.
    condensation: clamp01(1 - (tempC - dewPointC) / 6),
    stormNorm,
    sunStrength,
    humidity: clamp01(snapshot.humidity),
  }
}

/** Ключи SceneParams, которые проходят через SpringBank. */
export const SMOOTHED_KEYS = [
  'cloudLow',
  'cloudMid',
  'cloudHigh',
  'cloudTotal',
  'precipNorm',
  'snowMix',
  'windNorm',
  'gustNorm',
  'windDirDeg',
  'fogNorm',
  'tempNorm',
  'coldFactor',
  'heatFactor',
  'condensation',
  'stormNorm',
  'sunStrength',
  'humidity',
] as const satisfies readonly (keyof SceneParams)[]

/** τ для каждого сглаживаемого параметра. */
export const SMOOTH_TAU: Record<(typeof SMOOTHED_KEYS)[number], number> = {
  cloudLow: 6,
  cloudMid: 6,
  cloudHigh: 7,
  cloudTotal: 6,
  precipNorm: 2,
  snowMix: 8,
  windNorm: 1.5,
  gustNorm: 0.4,
  // Направление ветра сглаживается медленнее скорости: резкий разворот
  // направления на 180° за секунду выглядел бы как глитч.
  windDirDeg: 6,
  fogNorm: 5,
  tempNorm: 12,
  coldFactor: 12,
  heatFactor: 12,
  condensation: 6,
  stormNorm: 3,
  sunStrength: 4,
  humidity: 4,
}

/** Разложить SceneParams на сглаживаемую и несглаживаемую части. */
export function splitParams(p: SceneParams): {
  smoothed: Record<string, number>
  direct: Partial<SceneParams>
} {
  const smoothed: Record<string, number> = {}
  for (const k of SMOOTHED_KEYS) smoothed[k] = p[k]
  return {
    smoothed,
    direct: {
      solarElevation: p.solarElevation,
      solarAzimuth: p.solarAzimuth,
      moonElevation: p.moonElevation,
      moonAzimuth: p.moonAzimuth,
      moonPhase: p.moonPhase,
      moonIllum: p.moonIllum,
      daylight: p.daylight,
      localHours: p.localHours,
    },
  }
}

/** Собрать SceneParams из сглаженных значений и прямой астрономии. */
export function mergeParams(
  smoothed: Record<string, number>,
  direct: Partial<SceneParams>,
): SceneParams {
  const v = (k: (typeof SMOOTHED_KEYS)[number]) => smoothed[k] ?? 0
  return {
    solarElevation: direct.solarElevation ?? 0,
    solarAzimuth: direct.solarAzimuth ?? 0,
    moonElevation: direct.moonElevation ?? 0,
    moonAzimuth: direct.moonAzimuth ?? 0,
    moonPhase: direct.moonPhase ?? 0,
    moonIllum: direct.moonIllum ?? 0,
    daylight: direct.daylight ?? 0,
    localHours: direct.localHours ?? 12,

    cloudLow: v('cloudLow'),
    cloudMid: v('cloudMid'),
    cloudHigh: v('cloudHigh'),
    cloudTotal: v('cloudTotal'),
    precipNorm: v('precipNorm'),
    snowMix: v('snowMix'),
    windNorm: v('windNorm'),
    gustNorm: v('gustNorm'),
    // Пружина ведёт направление ветра как развёрнутое число, чтобы всегда
    // идти кратчайшей дугой. Здесь возвращаем его в диапазон 0..360.
    windDirDeg: ((v('windDirDeg') % 360) + 360) % 360,
    fogNorm: v('fogNorm'),
    tempNorm: v('tempNorm'),
    coldFactor: v('coldFactor'),
    heatFactor: v('heatFactor'),
    condensation: v('condensation'),
    stormNorm: v('stormNorm'),
    sunStrength: v('sunStrength'),
    humidity: v('humidity'),
  }
}

/* ------------------------------------------------------------------ */
/* 3. Кадр сцены — всё, что нужно шейдерам                             */
/* ------------------------------------------------------------------ */

export interface SceneFrame {
  params: SceneParams
  sky: SkyColors
  ambient: Rgb
  gradeTint: Rgb
  gradeStrength: number

  starVisibility: number
  sunDiffusion: number
  /** Нормированная позиция солнца вдоль дневной дуги, 0..1 */
  sunArcProgress: number

  frostAmount: number
  glassWetness: number
  dropletDensity: number
  dropletSpeed: number
  condensationFilm: number

  bloomStrength: number
  shimmerStrength: number
  vignette: number
  /** Частота молний, событий в минуту */
  lightningRate: number

  particleCount: number
  particleSpeed: number
  particleLength: number
  /** Угол сноса от вертикали, радианы. Положительный = вправо. */
  particleAngle: number
  splashRate: number

  /** Скорость дрейфа каждого из трёх облачных слоёв, у.е. в секунду */
  cloudSpeed: [number, number, number]
  /** Плотность покрытия каждого слоя 0..1 */
  cloudCoverage: [number, number, number]

  /** Горизонт как доля высоты окна, 0..1 (считается от фактических размеров) */
  horizonY: number
}

export interface BuildFrameInput {
  params: SceneParams
  snapshot: WeatherSnapshot
  now: number
  lat: number
  lon: number
  /** Фактические размеры окна в CSS-пикселях */
  width: number
  height: number
  /** Множитель качества из лестницы автодеградации, 0..1 */
  quality: number
}

/**
 * Превращает сглаженные параметры в конкретные числа для uniform'ов.
 *
 * Все пороги и коэффициенты здесь — то, что тюнится в dev-панели. Они собраны
 * в одном месте намеренно: иначе магические числа расползаются по шейдерам,
 * и понять, что именно делает картинку, становится невозможно.
 */
export function buildSceneFrame(input: BuildFrameInput): SceneFrame {
  const { params, now, lat, lon, width, height, quality } = input
  const p = params

  /*
   * Согласование производных величин.
   *
   * `daylight` — чистая функция от `solarElevation`, поэтому пересчитывается
   * здесь, а не берётся из params. Иначе переопределение высоты солнца
   * (сценарием или слайдером dev-панели) оставляло сцену внутренне
   * противоречивой: солнце над горизонтом, а night=1, звёзды видны и
   * облака подсвечены как ночью. Без этой строки «золотой час» рисовался
   * почти чёрным кадром при elev=+4°.
   *
   * Пересчёт делается ДО наложения overrides из dev-панели, поэтому
   * слайдер daylight по-прежнему имеет последнее слово.
   */
  p.daylight = daylightFactor(p.solarElevation)

  const sky = sampleSky(p.solarElevation, p.cloudTotal, p.cloudHigh)
  // Восстанавливаем температуру из tempNorm, чтобы и грейд, и иней зависели от
  // сглаженного значения, а не от сырого: иначе они дёрнутся раньше неба.
  const tempC = remap(p.tempNorm, 0, 1, -30, 45)
  const grade = temperatureGrade(tempC)

  const stars = computeStarVisibility(p.solarElevation, p.cloudTotal, p.moonIllum, p.moonElevation)
  const diffusion = computeSunDiffusion(p.cloudTotal, p.cloudHigh)

  /*
   * Иней: нужен и мороз, и влага. При сухом морозе (−30 и влажность 40%)
   * инея на стекле не бывает, и рисовать его там было бы неправдой.
   *
   * deepCold — отдельный множитель, и он здесь принципиален. coldFactor это
   * smoothstep(2, −6), то есть насыщается уже к −6 °C, из-за чего иней при
   * −6 и при −30 получался одинаковым, и весь диапазон «лёгкий заморозок →
   * трескучий мороз» визуально схлопывался. Именно это и заметил пользователь
   * словами «мороз как будто ни на что не влияет». deepCold растягивает шкалу
   * от 0.55 при нуле до 1.0 к −18 °C.
   */
  const deepCold = 0.55 + 0.45 * smoothstep(0, -18, tempC)
  const frostAmount = input.snapshot.code === 48 ? 1 :
    wmo(input.snapshot.code).freezing ? .72 : clamp01(
    p.coldFactor * deepCold * (0.25 + 0.75 * p.condensation) * (0.4 + 0.6 * p.humidity),
  )

  // Мокрое стекло: определяется и осадками, и конденсатом.
  const glassWetness = clamp01(p.precipNorm * 0.85 + p.condensation * 0.35 * p.coldFactor)
  const dropletDensity = (1 - p.snowMix) * smoothstep(0, 0.56, p.precipNorm)
  // Скорость стекания зависит и от интенсивности, и от наклона от ветра.
  const dropletSpeed = lerp(0.15, 1.6, clamp01(p.precipNorm * 0.7 + p.windNorm * 0.3))
  const condensationFilm = clamp01(p.condensation * (1 - p.precipNorm * 0.6) * (0.3 + 0.7 * p.humidity))

  // Bloom сильнее, когда солнце яркое и небо контрастное. Облачность гасит.
  const bloomStrength = clamp01(
    (0.22 + 0.78 * p.sunStrength) * (1 - p.cloudTotal * 0.55) + p.stormNorm * 0.15,
  )
  const shimmerStrength = clamp01(p.heatFactor * (1 - p.cloudTotal) * (1 - p.precipNorm * 0.8))

  // Виньетка чуть сильнее ночью и в грозу — это читается как «драматичнее».
  const vignette = clamp(0.18 + 0.1 * (1 - p.daylight) + 0.12 * p.stormNorm, 0, 0.55)

  // Молнии: пуассоновский процесс. Частота растёт от stormNorm квадратично,
  // потому что слабая конвекция почти не даёт разрядов, а сильная — много.
  const lightningRate = Math.pow(clamp01(p.stormNorm), 2) * 6 // до 6 событий в минуту

  /* --- Частицы осадков --- */
  // Бюджет частиц. Базовое число подобрано под окно 380×620; при другом
  // размере масштабируем по площади, чтобы плотность дождя не зависела от окна.
  // quality=1 — ПОЛНЫЙ бюджет (900), quality=0 — минимум (220). Порядок
  // аргументов lerp здесь легко перепутать: при обратном порядке виджет
  // на максимальном качестве рисовал вчетверо меньше осадков, чем задумано.
  const areaScale = clamp((width * height) / (380 * 620), 0.35, 3)
  const maxParticles = Math.round(lerp(220, 900, quality) * areaScale)
  const particleCount = Math.round(maxParticles * smoothstep(0, 0.55, p.precipNorm))
  // Скорость падения: у снега в разы ниже, чем у дождя.
  const rainSpeed = lerp(0.9, 2.4, p.precipNorm)
  const snowSpeed = lerp(0.12, 0.3, p.precipNorm)
  const particleSpeed = lerp(rainSpeed, snowSpeed, p.snowMix)
  // Штрих дождя тем длиннее, чем сильнее дождь и ветер.
  const particleLength = lerp(
    lerp(0.02, 0.11, p.precipNorm),
    lerp(0.01, 0.02, p.precipNorm),
    p.snowMix,
  )

  const wv = windVector(p.windDirDeg)
  // Угол сноса от вертикали. Ограничен 60°, иначе дождь летит почти
  // горизонтально и перестаёт читаться как дождь.
  const slant = clamp(wv.x * (0.35 + p.windNorm * 1.1), -1.05, 1.05)
  const particleAngle = Math.atan(slant)

  const splashRate = clamp01(p.precipNorm * (1 - p.snowMix) * (0.4 + 0.6 * p.windNorm))

  /* --- Облака --- */
  // Скорость слоёв: нижний ближе и движется быстрее (параллакс), верхний
  // медленнее. Ветер масштабирует все три.
  const windSpeedFactor = 0.02 + p.windNorm * 0.28 + p.gustNorm * 0.12
  const cloudSpeed: [number, number, number] = [
    windSpeedFactor * 1.0, // low — самый быстрый и крупный
    windSpeedFactor * 0.55, // mid
    windSpeedFactor * 0.28, // high — перистые почти неподвижны
  ]
  const cloudCoverage: [number, number, number] = [p.cloudLow, p.cloudMid, p.cloudHigh]

  // В UV-координатах отсчёт идёт снизу, поэтому озеро начинается на 41% высоты от верха.
  const horizonY = 0.59

  const sunArcProgress = solarDayProgress(now, lat, lon)

  return {
    params: p,
    sky,
    ambient: ambientFromSky(sky),
    gradeTint: grade.tint,
    gradeStrength: grade.strength,
    starVisibility: stars,
    sunDiffusion: diffusion,
    sunArcProgress,
    frostAmount,
    glassWetness,
    dropletDensity,
    dropletSpeed,
    condensationFilm,
    bloomStrength,
    shimmerStrength,
    vignette,
    lightningRate,
    particleCount,
    particleSpeed,
    particleLength,
    particleAngle,
    splashRate,
    cloudSpeed,
    cloudCoverage,
    horizonY,
  }
}

/* ------------------------------------------------------------------ */
/* 4. Значения для UI                                                  */
/* ------------------------------------------------------------------ */

export function computeUiValues(
  snapshot: WeatherSnapshot,
  settings: WidgetSettings,
  now: number,
): UiValues {
  const { precipMmH, snowMix, windMs, visibilityM, code } = snapshot

  return {
    tempText: fmtTemp(snapshot.tempC),
    feelsText: `${fmtTemp(snapshot.feelsLikeC)}°`,
    pressureText: fmtPressure(snapshot.pressureHpa, settings.unitsPressure),
    windText: `${fmtWind(windMs, settings.unitsWind)} ${windDirectionLabel(snapshot.windDirDeg)}`,
    visibilityText: fmtVisibility(visibilityM),
    humidityText: `${Math.round(snapshot.humidity * 100)}%`,
    uvText: fmtUv(snapshot.uvIndex),
    dewPointText: `${fmtTemp(snapshot.dewPointC)}°`,
    precipText: `${fmtPrecip(precipMmH)} мм/ч${precipMmH > 0.02 ? ` · ${Math.round(snowMix * 100)}% снег` : ''}`,
    conditionText: wmo(code).short,
    localTimeText: fmtClock(now, snapshot.tzOffsetSec),
  }
}

/** Единицы давления для подписи. */
export function pressureLabel(settings: WidgetSettings): string {
  return pressureUnitLabel(settings.unitsPressure)
}

/** Проверка, что hPa→мм рт. ст. даёт бытовое значение (720-790 для жилья). */
export function sanityPressure(hpa: number): boolean {
  const mm = hpaToMmHg(hpa)
  return mm > 600 && mm < 850
}
