import type { DataSourceId, DailyPoint, HourlyPoint, WeatherSnapshot } from '../types.ts'
import { clamp01, snowFraction } from '../../core/math.ts'
import { wmo } from '../wmo.ts'

/**
 * Контракт провайдера.
 *
 * Один метод и одна модель на выходе — благодаря этому Open-Meteo, OWM,
 * моки и синтетика взаимозаменяемы, а смена провайдера не касается ни сцены,
 * ни UI.
 */
export interface WeatherProvider {
  readonly id: DataSourceId
  /**
   * @param now unix-секунды UTC, на которые нужны данные
   * @throws Error при сетевой ошибке или невалидном ответе — менеджер
   *         поллинга ловит это и включает backoff, отдавая кэш.
   */
  fetch(now: number): Promise<WeatherSnapshot>
}

/** Признак «осадки есть», используется несколькими провайдерами. */
export function hasPrecip(mmPerHour: number): boolean {
  return mmPerHour > 0.02
}

export type { DailyPoint, HourlyPoint, WeatherSnapshot }

/* ------------------------------------------------------------------ */
/* Общие защитные хелперы парсинга                                     */
/* ------------------------------------------------------------------ */

/**
 * Числовое поле с дефолтом.
 *
 * Open-Meteo возвращает null для величин, которых нет у выбранной модели
 * (например snow_depth вне Европы). Без такой нормализации null протечет
 * в арифметику и даст NaN, а NaN в uniform'е — это чёрный экран без ошибки.
 */
export function num(v: unknown, fallback: number): number {
  return numOrNull(v) ?? fallback
}

export function numOrNull(v: unknown): number | null {
  const n = strictNumber(v)
  return Number.isFinite(n) ? n : null
}

export function frac(v: unknown, fallback: number): number {
  return clamp01(num(v, fallback * 100) / 100)
}

/**
 * Строгое числовое преобразование для рядов ответа API.
 *
 * `Number(v)` здесь НЕ годится, и это не педантизм: `Number(null) === 0`,
 * а ноль — конечное число. Значит null в метке времени молча превращался в
 * t = 0 (1 января 1970), а null в температуре — в ровно 0 °C вместо
 * резервного значения. Оба случая дают правдоподобные на вид данные вместо
 * сигнала о проблеме, что хуже явной ошибки.
 *
 * Числом считаются только настоящие числа и непустые числовые строки.
 * null, undefined, пустая строка и объекты дают NaN.
 */
function strictNumber(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : NaN
  }
  return NaN
}

/**
 * Открытие часового массива. Возвращает безопасный геттер:
 * если массива нет или индекс вне диапазона — fallback.
 */
export function series(obj: unknown, key: string, fallback: number): (i: number) => number {
  const rec = (obj ?? {}) as Record<string, unknown>
  const arr = rec[key]
  if (!Array.isArray(arr)) return () => fallback
  return (i: number) => {
    const n = strictNumber(arr[i])
    return Number.isFinite(n) ? n : fallback
  }
}

/**
 * Ряд меток времени.
 *
 * НЕ фильтрует неконечные значения, и это принципиально. Длина этого массива
 * задаёт границу цикла, внутри которого через series() индексируются ВСЕ
 * остальные ряды. Если отбросить один элемент, все последующие индексы
 * сдвинутся на единицу: температура и осадки начнут соответствовать чужим
 * часам — молча, без единой ошибки. Неконечное значение остаётся на своём
 * месте как NaN, а потребитель обязан пропустить такую точку.
 *
 * В реальной фикстуре Open-Meteo нулей нет (проверено по всем 17 почасовым
 * рядам), так что это защита от изменения схемы, а не от наблюдённого случая.
 */
export function timeSeries(obj: unknown): number[] {
  const rec = (obj ?? {}) as Record<string, unknown>
  const arr = rec['time']
  if (!Array.isArray(arr)) return []
  return arr.map(strictNumber)
}

/** Unix-секунды + смещение таймзоны → локальная дата YYYY-MM-DD. */
export function unixToLocalDate(unixSeconds: number, tzOffsetSec: number): string {
  const local = unixSeconds + tzOffsetSec
  const days = Math.floor(local / 86400)
  const d = new Date(days * 86400 * 1000)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * Общая сборка snowMix из трёх сигналов.
 * Вынесена сюда, потому что и Open-Meteo, и OWM дают снег в разных единицах,
 * а сцене нужен один нормированный коэффициент 0..1.
 */
export function resolveSnowMix(
  snowCmH: number | null,
  precipMmH: number,
  tempC: number,
  code: number,
): number {
  if (snowCmH === null && precipMmH > 0) return wmo(code).snow ? 1 : 0
  return snowFraction(snowCmH ?? 0, precipMmH, tempC)
}
