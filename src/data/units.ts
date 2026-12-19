import { language, t } from '../i18n.ts'
/**
 * Форматирование значений в выбранных единицах.
 *
 * Все единицы по умолчанию — российская бытовая конвенция:
 * °C, м/с, мм рт. ст., мм/ч, км/м. Переключение на hPa/kmh/mph оставлено,
 * потому что это одна строка кода и покрывает случай, если пользователь
 * привык к другому.
 */

import { hpaToMmHg } from '../core/math.ts'
import type { PressureUnit, WindUnit } from '../platform/adapter.ts'

/** Ноль без знака, отрицательные — с минусом (типографским). */
export function fmtTemp(c: number, digits = 0): string {
  const v = digits <= 0 ? Math.round(c) : Number(c.toFixed(digits))
  const rounded = Object.is(v, -0) ? 0 : v
  return `${rounded > 0 ? '+' : ''}${rounded}`
}

export function fmtTempUnit(c: number, digits = 0): string {
  return `${fmtTemp(c, digits)}°`
}

export function fmtPressure(hpa: number, unit: PressureUnit): string {
  if (unit === 'hPa') return String(Math.round(hpa))
  return String(Math.round(hpaToMmHg(hpa)))
}

export function pressureUnitLabel(unit: PressureUnit): string {
  return unit === 'hPa' ? t('hPa', 'гПа') : t('mmHg', 'мм рт. ст.')
}

/**
 * Ветер. Один знак после запятой для м/с: разница между 3 и 4 м/с заметна,
 * а между 3.1 и 3.4 — нет. Для км/ч и mph достаточно целых.
 */
export function fmtWind(ms: number, unit: WindUnit): string {
  if (unit === 'ms') return ms.toFixed(1)
  if (unit === 'kmh') return String(Math.round(ms * 3.6))
  return String(Math.round(ms * 2.23694))
}

export function windUnitLabel(unit: WindUnit): string {
  return unit === 'ms' ? t('m/s', 'м/с') : unit === 'kmh' ? t('km/h', 'км/ч') : 'mph'
}

/**
 * Видимость. Порог 1000 м — не произвольный: ниже километра глаз читает
 * значение в метрах, выше — в километрах. Плюс шаг округления меняется.
 */
export function fmtVisibility(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '—'
  if (meters < 1000) return `${Math.round(meters / 10) * 10} ${t('m', 'м')}`
  const km = meters / 1000
  if (km < 10) return `${km.toFixed(1)} ${t('km', 'км')}`
  return `${Math.round(km)} ${t('km', 'км')}`
}

export function fmtHumidity(h01: number): string {
  return `${Math.round(h01 * 100)}%`
}

export function fmtUv(uv: number): string {
  if (!Number.isFinite(uv) || uv <= 0) return '0'
  return String(Math.round(uv))
}

/** Качественная оценка UV — важнее числа, потому что число неинтерпретируемо. */
export function uvLabel(uv: number): string {
  if (uv < 3) return t('low', 'низкий')
  if (uv < 6) return t('moderate', 'умеренный')
  if (uv < 8) return t('high', 'высокий')
  if (uv < 11) return t('very high', 'очень высокий')
  return t('extreme', 'экстремальный')
}

/**
 * Интенсивность осадков в мм/ч.
 *
 * Метеорологическая градация важнее числа: «0.3 мм/ч» ничего не говорит,
 * а «морось» — говорит. Пороги по шкале осадков (мм/ч).
 */
export function precipLabel(mmPerHour: number, snowMix: number): string {
  if (mmPerHour <= 0.02) return 'нет'
  const snow = snowMix > 0.6
  const heavy = snow ? mmPerHour > 4 : mmPerHour > 10
  const moderate = snow ? mmPerHour > 1.2 : mmPerHour > 2.5
  const light = snow ? mmPerHour > 0.35 : mmPerHour > 0.6

  if (heavy) return snow ? t('heavy snow', 'сильный снег') : t('downpour', 'ливень')
  if (moderate) return snow ? t('snow', 'снег') : t('rain', 'дождь')
  if (light) return snow ? t('light snow', 'слабый снег') : t('light rain', 'небольшой дождь')
  return snow ? t('snow pellets', 'снежная крупа') : t('drizzle', 'морось')
}

export function fmtPrecip(mmPerHour: number): string {
  if (mmPerHour <= 0.02) return '0'
  if (mmPerHour < 1) return mmPerHour.toFixed(1)
  if (mmPerHour < 10) return mmPerHour.toFixed(1)
  return String(Math.round(mmPerHour))
}

/** ЧЧ:ММ из unix-секунд и смещения локации. */
export function fmtClock(unixSeconds: number, tzOffsetSec: number): string {
  const local = unixSeconds + tzOffsetSec
  const daySeconds = ((local % 86400) + 86400) % 86400
  const h = Math.floor(daySeconds / 3600)
  const m = Math.floor((daySeconds % 3600) / 60)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function fmtHour(unixSeconds: number, tzOffsetSec: number): string {
  const local = unixSeconds + tzOffsetSec
  const h = Math.floor((((local % 86400) + 86400) % 86400) / 3600)
  return String(h).padStart(2, '0')
}

/** Короткий день недели по локальной дате. */
const WEEKDAYS = language === 'en' ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']
const WEEKDAYS_FULL = language === 'en' ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] : [
  'воскресенье',
  'понедельник',
  'вторник',
  'среда',
  'четверг',
  'пятница',
  'суббота',
]

/**
 * День недели из строки YYYY-MM-DD.
 * Парсим вручную, а не через Date: `new Date('2026-03-01')` трактуется как UTC,
 * и в отрицательных зонах день съезжает на предыдущий.
 */
export function weekdayFromDate(date: string): { short: string; full: string } {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date)
  if (!m) return { short: '—', full: '—' }
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const dt = new Date(Date.UTC(y, mo - 1, d))
  const idx = dt.getUTCDay()
  return { short: WEEKDAYS[idx] ?? '—', full: WEEKDAYS_FULL[idx] ?? '—' }
}

export function fmtDateShort(date: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(date)
  if (!m) return '—'
  return `${Number(m[2])}.${Number(m[1])}`
}

/** Направление ветра в румбах. 8 румбов — достаточно для виджета. */
const COMPASS = language === 'en' ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] : ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ']

export function windDirectionLabel(deg: number): string {
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8
  return COMPASS[idx] ?? '—'
}

/** Направление в градусах для стрелки на UI: метео → экранный поворот. */
export function windArrowRotation(deg: number): number {
  // Стрелка показывает, КУДА дует, поэтому +180° от метеонаправления.
  return (deg + 180) % 360
}

export function fmtSignedPercent(v01: number): string {
  return `${Math.round(v01 * 100)}%`
}
