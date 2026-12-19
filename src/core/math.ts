/**
 * Базовая математика сцены.
 *
 * Всё, что здесь есть, намеренно дублируется в GLSL (src/scene/shaders/common.glsl):
 * сглаживание и производные параметры считаются на CPU, а шум и интерполяция
 * палитры — на GPU. Формулы обязаны совпадать, иначе тюнинг в dev-панели
 * не будет соответствовать тому, что рисуется.
 */

export const TAU = Math.PI * 2
export const DEG = Math.PI / 180

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

/** Линейная интерполяция. t НЕ ограничивается — используется и для экстраполяции палитры. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/**
 * Гладкая ступенька Эрмита, как smoothstep в GLSL.
 * Возвращает 0 при v <= edge0 и 1 при v >= edge1.
 */
export function smoothstep(edge0: number, edge1: number, v: number): number {
  if (edge1 === edge0) return v < edge0 ? 0 : 1
  const t = clamp01((v - edge0) / (edge1 - edge0))
  return t * t * (3 - 2 * t)
}

/** Перевод значения из одного диапазона в другой с ограничением результата. */
export function remap(v: number, inLo: number, inHi: number, outLo: number, outHi: number): number {
  if (inHi === inLo) return outLo
  const t = clamp01((v - inLo) / (inHi - inLo))
  return lerp(outLo, outHi, t)
}

/**
 * Нормирование интенсивности осадков.
 *
 * Линейная шкала здесь не годится: человеческое восприятие «дождь усиливается»
 * логарифмическое, и при линейном маппинге всё интересное происходит в диапазоне
 * 0-2 мм/ч, а дальше картинка уже не меняется. log1p сжимает шкалу так, что
 * морось (0.2), средний дождь (4) и ливень (20) занимают заметно разные участки.
 * Делитель log1p(5) выбран так, чтобы 10 мм/ч давало ровно 1.0 — дальше насыщение.
 */
export function precipIntensityNorm(mmPerHour: number): number {
  if (!(mmPerHour > 0)) return 0
  return clamp01(Math.log1p(mmPerHour / 2) / Math.log1p(10 / 2))
}

/** Приближённый пересчёт: 7 см свежего снега на 10 мм воды. */
export const SNOW_CM_PER_WATER_MM = 0.7

/** Доля снега, когда оба объёма известны в миллиметрах водного эквивалента. */
export function precipitationSnowShare(snowWaterMm: number, precipMm: number): number {
  return precipMm > 0 ? clamp01(snowWaterMm / precipMm) : 0
}

/** Доля снега по толщине свежего снега. Без осадков оценивает фазу по температуре. */
export function snowFraction(snowCmH: number, precipMmH: number, tempC: number): number {
  if (precipMmH <= 0) return smoothstep(2, -1, tempC)
  return precipitationSnowShare(snowCmH / SNOW_CM_PER_WATER_MM, precipMmH)
}

/** hPa → мм рт. ст. */
export function hpaToMmHg(hpa: number): number {
  return hpa * 0.7500615613031
}

/** Точка росы по формуле Магнуса, если провайдер её не отдал. */
export function dewPointFromHumidity(tempC: number, humidity01: number): number {
  const h = clamp(humidity01, 0.01, 1)
  const a = 17.625
  const b = 243.04
  const gamma = Math.log(h) + ((a * tempC) / (b + tempC))
  return (b * gamma) / (a - gamma)
}

/**
 * Насыщенность водяного пара по Магнусу, гПа.
 * Используется, чтобы отличить «туман от влажности» от «туман от плохой видимости».
 */
export function saturationVapourPressure(tempC: number): number {
  return 6.1094 * Math.exp((17.625 * tempC) / (243.04 + tempC))
}

export function fract(v: number): number {
  return v - Math.floor(v)
}

/** Угол направления ветра (метео: откуда дует) → экранный вектор сноса осадков. */
export function windVector(windDirDeg: number): { x: number; y: number } {
  // Метеонаправление: 0 = север (ветер ОТ севера, дует на юг), 90 = восток.
  // Частицы летят ПО направлению движения воздуха, то есть на 180° от метео-направления.
  const to = (windDirDeg + 180) * DEG
  return { x: Math.sin(to), y: -Math.cos(to) }
}

/* ------------------------------------------------------------------ */
/* Детерминированный ГПСЧ                                              */
/* ------------------------------------------------------------------ */

/**
 * mulberry32. Детерминированность нужна не для красоты, а для воспроизводимости:
 * состояние сцены адресуется URL-ом через `?seed=`, и один сид обязан давать
 * один и тот же кадр на любой машине. Без этого отладка «того самого кадра»
 * невозможна.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function next(): number {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* ------------------------------------------------------------------ */
/* Шум на CPU                                                          */
/* ------------------------------------------------------------------ */

function hash2i(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Гладкая кривая Перлина вместо линейной — убирает видимую сетку. */
function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10)
}

/**
 * Value noise 2D. Дешевле и проще Перлина, а для медленной эволюции облачности
 * и порывов ветра качества достаточно — основной шум всё равно живёт в GLSL.
 */
export function valueNoise2(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const tx = fade(x - xi)
  const ty = fade(y - yi)
  const n00 = hash2i(xi, yi, seed)
  const n10 = hash2i(xi + 1, yi, seed)
  const n01 = hash2i(xi, yi + 1, seed)
  const n11 = hash2i(xi + 1, yi + 1, seed)
  const nx0 = lerp(n00, n10, tx)
  const nx1 = lerp(n01, n11, tx)
  return lerp(nx0, nx1, ty)
}

/**
 * FBM (fractal Brownian motion). Возвращает 0..1.
 * Используется синтетическим драйвером для суточного хода и облачности.
 */
export function fbm2(x: number, y: number, octaves = 5, seed = 0, gain = 0.5, lacunarity = 2): number {
  let amp = 0.5
  let freq = 1
  let sum = 0
  let norm = 0
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2(x * freq, y * freq, seed + i * 101)
    norm += amp
    amp *= gain
    freq *= lacunarity
  }
  return norm > 0 ? sum / norm : 0
}

/**
 * Одномерный шум для порывов ветра.
 *
 * Порыв обязан быть непрерывным во времени и несимметричным: реальный ветер
 * нарастает быстрее, чем спадает. Асимметрия достигается возведением шума
 * в степень — это дешевле и предсказуемее, чем отдельная модель порывов.
 */
export function gustNoise(tSeconds: number, seed = 0): number {
  const base = valueNoise2(tSeconds * 0.13, 0.5, seed)
  const detail = valueNoise2(tSeconds * 0.61, 3.5, seed + 7)
  const raw = clamp01(base * 0.7 + detail * 0.3)
  return Math.pow(raw, 2.2)
}

/* ------------------------------------------------------------------ */
/* Интерполяция цветов                                                 */
/* ------------------------------------------------------------------ */

export type Rgb = [number, number, number]

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
}

export function hexToRgb(hex: string): Rgb {
  const h = hex.replace('#', '')
  const full =
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h
  const n = parseInt(full, 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/**
 * Перевод sRGB в линейное пространство.
 *
 * Обязателен перед смешиванием цветов: интерполяция в sRGB даёт грязные серые
 * переходы на закате (знаменитый «зелёный провал» между жёлтым и синим).
 * Смешиваем в линейном, возвращаем в sRGB.
 */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

export function linearToSrgb(c: number): number {
  const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
  return clamp01(v)
}

export function mixRgbLinear(a: Rgb, b: Rgb, t: number): Rgb {
  const la: Rgb = [srgbToLinear(a[0]), srgbToLinear(a[1]), srgbToLinear(a[2])]
  const lb: Rgb = [srgbToLinear(b[0]), srgbToLinear(b[1]), srgbToLinear(b[2])]
  const m = mixRgb(la, lb, clamp01(t))
  return [linearToSrgb(m[0]), linearToSrgb(m[1]), linearToSrgb(m[2])]
}

/**
 * sRGB → линейное пространство, покомпонентно.
 *
 * Обязательно перед загрузкой цвета в uniform: шейдеры работают в линейном
 * пространстве и только финальный проход кодирует обратно в sRGB. Если
 * загрузить sRGB-значения как есть, bloom и смешение с облаками дадут грязь.
 */
export function toLinearRgb(c: Rgb): Rgb {
  return [srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2])]
}

/** RGB 0..1 → массив из 3 float для uniform3fv. */
export function rgbToArray(c: Rgb): [number, number, number] {
  return [c[0], c[1], c[2]]
}
