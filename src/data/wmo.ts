import { translate } from '../i18n.ts'
/**
 * WMO weather interpretation codes — стандартная таксономия, которую
 * возвращает Open-Meteo в поле `weather_code`.
 *
 * Используются вместо собственной системы кодов намеренно: это открытый
 * стандарт, он одинаков у всех моделей, и его не нужно поддерживать.
 * Для OWM коды маппятся в WMO в providers/owm.ts.
 */

export interface WmoInfo {
  /** Краткое описание для UI */
  short: string
  /** Полное описание */
  long: string
  /** Есть ли осадки — влияет на мокрый блик и брызги */
  precip: boolean
  /** Есть ли гроза — включает стохастику молний */
  thunder: boolean
  /** Туман/дымка — влияет на fogNorm независимо от visibility */
  fog: boolean
  /** Снежные осадки */
  snow: boolean
  /** Обледенение — усиливает иней на стекле */
  freezing: boolean
}

const TABLE: Record<number, WmoInfo> = {
  0: { short: 'Ясно', long: 'Чистое небо', precip: false, thunder: false, fog: false, snow: false, freezing: false },
  1: { short: 'Малооблачно', long: 'Преимущественно ясно', precip: false, thunder: false, fog: false, snow: false, freezing: false },
  2: { short: 'Переменная облачность', long: 'Переменная облачность', precip: false, thunder: false, fog: false, snow: false, freezing: false },
  3: { short: 'Пасмурно', long: 'Сплошная облачность', precip: false, thunder: false, fog: false, snow: false, freezing: false },
  45: { short: 'Туман', long: 'Туман', precip: false, thunder: false, fog: true, snow: false, freezing: false },
  48: { short: 'Изморозь', long: 'Отлагающаяся изморозь', precip: false, thunder: false, fog: true, snow: false, freezing: true },
  51: { short: 'Слабая морось', long: 'Слабая морось', precip: true, thunder: false, fog: false, snow: false, freezing: false },
  53: { short: 'Морось', long: 'Умеренная морось', precip: true, thunder: false, fog: false, snow: false, freezing: false },
  55: { short: 'Густая морось', long: 'Густая морось', precip: true, thunder: false, fog: false, snow: false, freezing: false },
  56: { short: 'Ледяная морось', long: 'Слабая переохлаждённая морось', precip: true, thunder: false, fog: false, snow: false, freezing: true },
  57: { short: 'Ледяная морось', long: 'Густая переохлаждённая морось', precip: true, thunder: false, fog: false, snow: false, freezing: true },
  61: { short: 'Слабый дождь', long: 'Слабый дождь', precip: true, thunder: false, fog: false, snow: false, freezing: false },
  63: { short: 'Дождь', long: 'Умеренный дождь', precip: true, thunder: false, fog: false, snow: false, freezing: false },
  65: { short: 'Сильный дождь', long: 'Сильный дождь', precip: true, thunder: false, fog: false, snow: false, freezing: false },
  66: { short: 'Ледяной дождь', long: 'Слабый переохлаждённый дождь', precip: true, thunder: false, fog: false, snow: false, freezing: true },
  67: { short: 'Ледяной дождь', long: 'Сильный переохлаждённый дождь', precip: true, thunder: false, fog: false, snow: false, freezing: true },
  71: { short: 'Слабый снег', long: 'Слабый снег', precip: true, thunder: false, fog: false, snow: true, freezing: false },
  73: { short: 'Снег', long: 'Умеренный снег', precip: true, thunder: false, fog: false, snow: true, freezing: false },
  75: { short: 'Сильный снег', long: 'Сильный снег', precip: true, thunder: false, fog: false, snow: true, freezing: false },
  77: { short: 'Снежная крупка', long: 'Снежные зёрна', precip: true, thunder: false, fog: false, snow: true, freezing: false },
  80: { short: 'Слабый ливень', long: 'Слабые ливневые дожди', precip: true, thunder: false, fog: false, snow: false, freezing: false },
  81: { short: 'Ливень', long: 'Умеренные ливневые дожди', precip: true, thunder: false, fog: false, snow: false, freezing: false },
  82: { short: 'Сильный ливень', long: 'Сильные ливневые дожди', precip: true, thunder: false, fog: false, snow: false, freezing: false },
  85: { short: 'Снежный ливень', long: 'Слабый снежный ливень', precip: true, thunder: false, fog: false, snow: true, freezing: false },
  86: { short: 'Снежный ливень', long: 'Сильный снежный ливень', precip: true, thunder: false, fog: false, snow: true, freezing: false },
  95: { short: 'Гроза', long: 'Гроза слабая или умеренная', precip: true, thunder: true, fog: false, snow: false, freezing: false },
  96: { short: 'Гроза с градом', long: 'Гроза со слабым градом', precip: true, thunder: true, fog: false, snow: false, freezing: false },
  99: { short: 'Гроза с градом', long: 'Гроза с сильным градом', precip: true, thunder: true, fog: false, snow: false, freezing: false },
}

const UNKNOWN: WmoInfo = {
  short: '—',
  long: 'Неизвестное состояние',
  precip: false,
  thunder: false,
  fog: false,
  snow: false,
  freezing: false,
}

for (const entry of [...Object.values(TABLE), UNKNOWN]) {
  entry.short = translate(entry.short)
  entry.long = translate(entry.long)
}

export function wmo(code: number): WmoInfo {
  return TABLE[code] ?? UNKNOWN
}

export function wmoShort(code: number): string {
  return wmo(code).short
}

export function wmoLong(code: number): string {
  return wmo(code).long
}

/**
 * Маппинг кодов OWM (`weather[0].id`, диапазоны 2xx/3xx/5xx/6xx/7xx/8xx)
 * в WMO. Нужен, чтобы один и тот же рендер работал от любого провайдера.
 */
export function owmIdToWmo(owmId: number): number {
  // OWM различает силу грозы и тип дождя. Коды этой группы не сообщают о граде.
  if (owmId >= 200 && owmId <= 232) return 95
  // 3xx — морось
  if (owmId >= 300 && owmId <= 321) return owmId >= 313 ? 55 : 51
  // 5xx — дождь
  if (owmId >= 500 && owmId <= 531) {
    if (owmId === 500) return 61
    if (owmId === 501) return 63
    if (owmId === 502 || owmId === 503) return 65
    if (owmId === 504) return 82
    if (owmId === 511) return 66 // переохлаждённый
    return 81 // ливни 520-531
  }
  // 6xx — снег
  if (owmId >= 600 && owmId <= 622) {
    if (owmId === 600) return 71
    if (owmId === 601) return 73
    if (owmId === 602) return 75
    if (owmId === 611 || owmId === 612 || owmId === 613) return 77 // снежная крупка
    if (owmId === 615 || owmId === 616) return 71 // снег с дождём
    return 85 // снежные ливни 620-622
  }
  // 7xx — взвесь: туман (741), дым/пыль/мгла/пепел/шквал. Для сцены все они
  // означают одно — ухудшенную видимость, поэтому сводим к WMO 45.
  if (owmId >= 701 && owmId <= 781) return 45
  // 8xx — облачность
  if (owmId === 800) return 0
  if (owmId === 801) return 1
  if (owmId === 802) return 2
  if (owmId === 803 || owmId === 804) return 3
  return 3
}
