/**
 * Погодные глифы для UI — инлайновый SVG, без иконочных шрифтов и без CDN.
 *
 * Намеренно линейная графика, а не цветные картинки: глиф лежит поверх
 * процедурной сцены и обязан читаться на любом фоне, от белого снега до
 * почти чёрного ночного неба. Цвет задаётся currentColor.
 */

const S = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"'

const CLOUD = 'M7.2 17.5h9.3a3.6 3.6 0 0 0 .35-7.18 5.4 5.4 0 0 0-10.3-1.2A3.9 3.9 0 0 0 7.2 17.5Z'

function svg(inner: string): string {
  return `<svg viewBox="0 0 24 24" ${S} aria-hidden="true">${inner}</svg>`
}

const SUN = svg(
  '<circle fill="#ffe19c" stroke="#ffe19c" cx="12" cy="12" r="4.1"/>' +
    '<path stroke="#ffdb85" d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4 17 7M7 17l-1.6 1.6"/>',
)

const MOON = svg('<path d="M20 14.4A8.4 8.4 0 0 1 9.6 4a8.5 8.5 0 1 0 10.4 10.4Z"/>')

const PARTLY_DAY = svg(
  '<circle fill="#ffdb85" stroke="#ffdb85" cx="9" cy="8.4" r="3.1"/>' +
    '<path stroke="#ffdb85" d="M9 2.4v1.6M3.2 8.4H4.8M4.9 4.3 6 5.4M13.1 4.3 12 5.4"/>' +
    '<path d="M8.6 19.5h8.2a3.2 3.2 0 0 0 .3-6.38 4.8 4.8 0 0 0-9.1-1.06A3.5 3.5 0 0 0 8.6 19.5Z"/>',
)

const PARTLY_NIGHT = svg(
  '<path d="M14.6 8.9A5.2 5.2 0 0 1 8.4 2.8a5.3 5.3 0 1 0 6.2 6.1Z"/>' +
    '<path d="M8.6 19.5h8.2a3.2 3.2 0 0 0 .3-6.38 4.8 4.8 0 0 0-9.1-1.06A3.5 3.5 0 0 0 8.6 19.5Z"/>',
)

const CLOUDY = svg(`<path fill="#cbe4ff" fill-opacity=".17" d="${CLOUD}"/>`)

const FOG = svg(
  '<path d="M8.4 13.4h9a3.3 3.3 0 0 0 .3-6.58 5 5 0 0 0-9.55-1.1A3.6 3.6 0 0 0 8.4 13.4Z"/>' +
    '<path d="M4 16.6h16M6.2 19.6h12.4"/>',
)

const DRIZZLE = svg(
  `<path fill="#cbe4ff" fill-opacity=".17" d="${CLOUD}"/>` + '<path d="M9.6 20.2v1.6M14.4 20.2v1.6M12 21v1.4"/>',
)

const RAIN = svg(
  `<path fill="#cbe4ff" fill-opacity=".17" d="${CLOUD}"/>` + '<path d="M8.8 19.8 8 22M12.4 19.8l-.8 2.2M16 19.8l-.8 2.2"/>',
)

const HEAVY_RAIN = svg(
  `<path fill="#cbe4ff" fill-opacity=".17" d="${CLOUD}"/>` +
    '<path d="M7.6 19.4 6.6 22M11 19.4 10 22M14.4 19.4l-1 2.6M17.8 19.4l-1 2.6"/>',
)

const SNOW = svg(
  `<path fill="#cbe4ff" fill-opacity=".17" d="${CLOUD}"/>` +
    '<path d="M9 20.6v2M8.1 21.1l1.8 1M9.9 21.1l-1.8 1M15 20.6v2M14.1 21.1l1.8 1M15.9 21.1l-1.8 1"/>',
)

const SLEET = svg(
  `<path fill="#cbe4ff" fill-opacity=".17" d="${CLOUD}"/>` + '<path d="M9 20.4 8.2 22.4M13 20.4v2M16.6 20.9v1.2M16 21.5h1.2"/>',
)

const THUNDER = svg(
  `<path fill="#cbe4ff" fill-opacity=".17" d="${CLOUD}"/>` + '<path d="M12.6 18.6 10 21.8h2.6l-.6 2.6 3-3.6h-2.5Z"/>',
)

const HAIL = svg(
  `<path fill="#cbe4ff" fill-opacity=".17" d="${CLOUD}"/>` +
    '<path d="M12.4 18.4 10.2 21h2.1l-.5 2.2 2.4-2.9h-2Z"/>' +
    '<circle cx="8" cy="21.4" r="0.9"/><circle cx="17" cy="21" r="0.9"/>',
)

const UNKNOWN = svg(`<path fill="#cbe4ff" fill-opacity=".17" d="${CLOUD}"/>`)

export type GlyphKind =
  | 'clear'
  | 'partly'
  | 'cloudy'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'heavy-rain'
  | 'snow'
  | 'sleet'
  | 'thunder'
  | 'hail'

/** Категория состояния по WMO-коду. */
export function glyphKind(code: number): GlyphKind {
  if (code === 0) return 'clear'
  if (code === 1 || code === 2) return 'partly'
  if (code === 3) return 'cloudy'
  if (code === 45 || code === 48) return 'fog'
  if (code >= 51 && code <= 55) return 'drizzle'
  if (code === 61 || code === 80) return 'rain'
  if (code === 63 || code === 65 || code === 81 || code === 82) return 'heavy-rain'
  if (code === 66 || code === 67 || code === 56 || code === 57) return 'sleet'
  if (code >= 71 && code <= 77) return 'snow'
  if (code === 85 || code === 86) return 'snow'
  if (code === 95) return 'thunder'
  if (code === 96 || code === 99) return 'hail'
  return 'cloudy'
}

/**
 * SVG-глиф. `isDay` влияет только на «ясно» и «переменную облачность»:
 * ночью там луна, а не солнце.
 */
export function weatherGlyph(code: number, isDay: boolean): string {
  const kind = glyphKind(code)
  switch (kind) {
    case 'clear':
      return isDay ? SUN : MOON
    case 'partly':
      return isDay ? PARTLY_DAY : PARTLY_NIGHT
    case 'cloudy':
      return CLOUDY
    case 'fog':
      return FOG
    case 'drizzle':
      return DRIZZLE
    case 'rain':
      return RAIN
    case 'heavy-rain':
      return HEAVY_RAIN
    case 'snow':
      return SNOW
    case 'sleet':
      return SLEET
    case 'thunder':
      return THUNDER
    case 'hail':
      return HAIL
    default:
      return UNKNOWN
  }
}
