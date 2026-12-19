import type { WeatherSnapshot } from '../types.ts'
import { clamp01, fbm2, gustNoise, lerp, smoothstep, SNOW_CM_PER_WATER_MM } from '../../core/math.ts'
import { expandScenario, type ScenarioCurrent, type ScenarioFile } from './mock.ts'
import type { WeatherProvider } from './types.ts'

/**
 * Синтетический драйвер.
 *
 * Отличие от моков принципиальное: моки — это фиксированные эталонные кадры,
 * а синтетика ЭВОЛЮЦИОНИРУЕТ во времени. Она нужна, чтобы час смотреть на
 * живые переходы, которые руками не сочинишь: как сгущаются облака, как
 * ячейка дождя наползает и уходит, как вечером падает температура и появляется
 * конденсат.
 *
 * Именно этот режим лучше всего проверяет главное обещание виджета — что
 * transitions плавные. Любой «прыжок» в картинке здесь виден сразу.
 *
 * Реализовано как генерация `current` из шума с последующей передачей в
 * expandScenario: достройка почасовых и суточных рядов уже написана и
 * протестирована для моков, дублировать её незачем.
 */

export interface SyntheticOptions {
  latitude: number
  longitude: number
  locationName: string
  /** Детерминированный сид. Один сид = одна и та же «погода во времени». */
  seed?: number
  /**
   * Ускорение времени. 1 = реальная скорость, 60 = минута за секунду.
   * Для наблюдения переходов удобно 30-120.
   */
  timeScale?: number
}

export class SyntheticProvider implements WeatherProvider {
  readonly id = 'synthetic' as const

  constructor(private opts: SyntheticOptions) {}

  setOptions(patch: Partial<SyntheticOptions>): void {
    this.opts = { ...this.opts, ...patch }
  }

  async fetch(now: number): Promise<WeatherSnapshot> {
    return synthesize(now, this.opts)
  }
}

export function synthesize(now: number, opts: SyntheticOptions): WeatherSnapshot {
  const seed = opts.seed ?? 20260101
  const scale = opts.timeScale ?? 60
  // Приводим время к «часам симуляции». Делим на 3600, чтобы скорости шума
  // задавались в понятных единицах: 1.0 = один оборот шума за час симуляции.
  const u = (now * scale) / 3600

  const cur = synthesizeCurrent(u, seed, opts.latitude)

  const scenario: ScenarioFile = {
    id: 'synthetic',
    label: 'Синтетический драйвер',
    description: 'Погода, эволюционирующая во времени из шума',
    current: cur,
    seed,
    diurnalAmplitudeC: lerp(10, 3, Math.max(cur.cloudLow, cur.cloudMid)),
  }

  const snapshot = expandScenario(scenario, {
    lat: opts.latitude,
    lon: opts.longitude,
    locationName: opts.locationName,
    realNow: now,
  })
  return { ...snapshot, source: 'synthetic' }
}

/**
 * Генерация текущих условий.
 *
 * Все величины связаны между собой физически, а не независимо: облачность
 * гасит суточную амплитуду, влажность растёт перед дождём, CAPE появляется
 * только когда тепло и влажно. Если связи не заложить, синтетика будет
 * выдавать невозможные сочетания вроде «ливень при влажности 20%», и тюнить
 * на ней станет бессмысленно.
 */
function synthesizeCurrent(u: number, seed: number, lat: number): ScenarioCurrent {
  // --- Крупномасштабный «синоптический» ход: медленный шум, задаёт режим. ---
  const regime = fbm2(u * 0.02, 1.5, 4, seed)
  // --- Облачные слои независимы, но коррелируют через режим. ---
  const lowN = fbm2(u * 0.09, 7.3, 4, seed + 101)
  const midN = fbm2(u * 0.06, 13.7, 4, seed + 202)
  const highN = fbm2(u * 0.04, 21.1, 3, seed + 303)

  const cloudLow = clamp01(lowN * 0.7 + regime * 0.5 - 0.1)
  const cloudMid = clamp01(midN * 0.65 + regime * 0.45 - 0.15)
  const cloudHigh = clamp01(highN * 0.8 + regime * 0.2)
  const cloudTotal = clamp01(1 - (1 - cloudLow) * (1 - cloudMid) * (1 - cloudHigh))

  // --- Осадки: пороговый процесс. ---
  // Ячейка осадков существует, только когда шум превысил порог, причём порог
  // тем ниже, чем больше облачность. Это даёт редкие, но выраженные события,
  // а не постоянный слабый фон — именно так выглядит реальная погода.
  const cell = fbm2(u * 0.13, 31.9, 3, seed + 404)
  const threshold = lerp(0.82, 0.42, cloudTotal)
  const cellStrength = clamp01((cell - threshold) / (1 - threshold))
  const precipMmH = cellStrength > 0 ? Math.pow(cellStrength, 1.6) * 22 : 0

  // --- Температура: суточный ход + медленный дрейф, гасится облачностью. ---
  // Широта влияет на амплитуду: у экватора она мала, в средних широтах велика.
  const latFactor = clamp01(Math.abs(lat) / 60)
  const seasonal = Math.cos(((u / 24 / 365) * Math.PI * 2)) * (lat > 0 ? -1 : 1)
  const diurnal = -Math.cos(((u % 24) / 24) * Math.PI * 2)
  const amp = lerp(4, 12, latFactor) * (1 - 0.55 * cloudTotal)
  const tempC =
    lerp(26, -4, clamp01((seasonal + 1) / 2)) +
    diurnal * amp * 0.5 +
    (fbm2(u * 0.03, 41.2, 3, seed + 505) - 0.5) * 6

  // --- Влажность растёт перед осадками и при низких температурах. ---
  const humidity = clamp01(
    0.45 + 0.35 * cloudTotal + 0.3 * smoothstep(0, 4, precipMmH) +
      (fbm2(u * 0.05, 51.7, 3, seed + 606) - 0.5) * 0.15,
  )

  // --- Ветер. ---
  const windBase = fbm2(u * 0.07, 61.3, 4, seed + 707)
  const windMs = Math.max(0, windBase * 16 + cellStrength * 6 - 1.5)
  // Порывы эволюционируют в симулированном времени, а не в реальном: иначе при
  // timeScale=60 густы менялись бы в 60 раз медленнее всего остального,
  // и ветер выглядел бы замороженным на фоне бегущих облаков.
  const gustMs = windMs * (1.3 + gustNoise(u * 30, seed) * 0.7)
  const windDirDeg = (fbm2(u * 0.02, 71.9, 3, seed + 808) * 360 + 360) % 360

  // --- CAPE: энергия конвекции. Растёт от тепла и влажности, падает от
  //     облачности (уже отработанная конвекция) и уходит в ноль на холоде. ---
  const warmth = smoothstep(12, 30, tempC)
  const cape = Math.round(
    Math.max(0, warmth * humidity * 3200 * (1 - 0.4 * cloudHigh) - 200) *
      (precipMmH > 0.1 ? 1 : 0.4),
  )

  // --- Видимость. ---
  const visibilityM = Math.max(
    60,
    lerp(60000, 900, clamp01(cloudTotal * 0.5 + smoothstep(0, 8, precipMmH) * 0.7)) *
      (humidity > 0.96 ? 0.15 : 1),
  )

  // --- Видимость снега вместо дождя при около-нулевых и отрицательных. ---
  const snowMix = smoothstep(2, -1, tempC)
  const snowCmH = precipMmH > 0 ? precipMmH * snowMix * SNOW_CM_PER_WATER_MM : 0

  const code = pickWmoCode(precipMmH, snowMix, cloudTotal, humidity, visibilityM, cape, tempC)

  return {
    tempC,
    feelsLikeC: tempC - Math.max(0, windMs * 0.35) * (tempC < 10 ? 1 : 0) - (tempC > 26 ? humidity * 3 : 0),
    humidity,
    dewPointC: undefined,
    pressureHpa: 1013 + (1 - regime) * 22 - 8,
    windMs,
    windDirDeg,
    gustMs,
    visibilityM,
    uvIndex: Math.max(0, 10 * (1 - cloudTotal) * smoothstep(0, 0.4, Math.abs(Math.sin((u / 12) * Math.PI)))),
    shortwaveWm2: Math.max(0, 1000 * (1 - 0.78 * cloudTotal) * smoothstep(-0.05, 0.35, Math.sin(((u % 24) / 24) * Math.PI * 2))),
    cape,
    snowDepthM: snowCmH > 0 ? Math.min(0.6, snowCmH * 0.02) : null,
    freezingLevelM: Math.max(0, 2000 + tempC * 220),
    cloudLow,
    cloudMid,
    cloudHigh,
    cloudTotal,
    precipMmH,
    rainMmH: precipMmH * (1 - snowMix),
    snowCmH,
    precipProb: clamp01(cellStrength + cloudTotal * 0.2),
    snowMix,
    code,
  }
}

/**
 * Выбор WMO-кода по сгенерированным условиям.
 *
 * Синтетике нужен код, согласованный с остальными величинами, иначе UI будет
 * писать «ясно» при ливне. Логика та же, по которой человек описал бы небо.
 */
function pickWmoCode(
  precipMmH: number,
  snowMix: number,
  cloudTotal: number,
  humidity: number,
  visibilityM: number,
  cape: number,
  tempC: number,
): number {
  const thunder = cape > 1500 && precipMmH > 1
  if (thunder) return precipMmH > 8 ? 96 : 95

  if (visibilityM < 1000 && humidity > 0.93 && tempC > -2) return 45
  if (visibilityM < 1000 && tempC <= -2) return 48

  if (precipMmH > 0.05) {
    if (snowMix > 0.6) {
      if (precipMmH > 4) return 75
      if (precipMmH > 1.2) return 73
      return 71
    }
    if (snowMix > 0.25) return 66
    if (precipMmH > 10) return 82
    if (precipMmH > 2.5) return 63
    if (precipMmH > 0.6) return 61
    return 51
  }

  if (cloudTotal > 0.9) return 3
  if (cloudTotal > 0.55) return 2
  if (cloudTotal > 0.15) return 1
  return 0
}
