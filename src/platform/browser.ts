import {
  DEFAULT_SETTINGS,
  type LogLevel,
  type PlatformAdapter,
  type WidgetSettings,
} from './adapter.ts'
import type { DataSourceId } from '../data/types.ts'
import type { OwmPlan, WindUnit } from './adapter.ts'

/**
 * Адаптер для разработки в обычном браузере.
 *
 * Это не заглушка, а полноценный рабочий режим: 95% времени сцена пишется
 * и тюнится здесь, через `vite dev` в Chrome, с нормальным DevTools и HMR.
 * В Rainmeter заходим только проверить интеграцию.
 *
 * Настройки берутся из query-параметров (приоритет), затем из localStorage,
 * затем дефолты. Query-приоритет — это и есть «состояние адресуемо URL-ом»:
 * любой кадр воспроизводится ссылкой.
 */

const STORAGE_KEY = 'weather-scene:settings'

const QUERY_ALIASES: Record<string, keyof WidgetSettings> = {
  source: 'dataSource',
  datasource: 'dataSource',
  lat: 'latitude',
  latitude: 'latitude',
  lon: 'longitude',
  longitude: 'longitude',
  name: 'locationName',
  location: 'locationName',
  poll: 'pollMinutes',
  pressure: 'unitsPressure',
  wind: 'unitsWind',
  scenario: 'mockScenario',
  owmplan: 'owmPlan',
}

function coerce(key: keyof WidgetSettings, raw: string, fallback: WidgetSettings): unknown {
  switch (key) {
    case 'latitude':
    case 'longitude': {
      const n = Number.parseFloat(raw)
      return Number.isFinite(n) ? n : fallback[key]
    }
    case 'pollMinutes': {
      const n = Number.parseInt(raw, 10)
      return Number.isFinite(n) && n >= 1 ? n : fallback[key]
    }
    case 'dataSource': {
      const v = raw.toLowerCase()
      const valid: DataSourceId[] = ['mock', 'synthetic', 'openmeteo', 'owm']
      return (valid as string[]).includes(v) ? (v as DataSourceId) : fallback[key]
    }
    case 'unitsPressure':
      return raw.toLowerCase() === 'hpa' ? 'hPa' : raw.toLowerCase() === 'mmhg' ? 'mmHg' : fallback[key]
    case 'unitsWind': {
      const v = raw.toLowerCase()
      return v === 'ms' || v === 'kmh' || v === 'mph' ? (v as WindUnit) : fallback[key]
    }
    case 'owmPlan':
      return raw.toLowerCase() === 'onecall' ? 'onecall' : raw.toLowerCase() === 'free' ? 'free' : (fallback[key] as OwmPlan)
    case 'locationName':
    case 'mockScenario':
      return raw
    case 'owmKeyLength':
      return fallback[key]
    default:
      return raw
  }
}

function readStorage(): Partial<WidgetSettings> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Partial<WidgetSettings>) : {}
  } catch {
    return {}
  }
}

export class BrowserAdapter implements PlatformAdapter {
  readonly id = 'browser' as const

  private settings: WidgetSettings = { ...DEFAULT_SETTINGS }
  private externalCallbacks: Array<() => void> = []
  private storageCache: Partial<WidgetSettings> = {}

  async init(): Promise<void> {
    this.storageCache = readStorage()
    const merged: WidgetSettings = { ...DEFAULT_SETTINGS, ...this.storageCache }

    const params = new URLSearchParams(location.search)
    for (const [rawKey, rawValue] of params.entries()) {
      const key = QUERY_ALIASES[rawKey.toLowerCase()]
      if (!key) continue
      ;(merged as unknown as Record<string, unknown>)[key] = coerce(key, rawValue, DEFAULT_SETTINGS)
    }

    this.settings = merged
    this.log(`browser adapter ready, source=${merged.dataSource} scenario=${merged.mockScenario}`)
  }

  async getSettings(): Promise<WidgetSettings> {
    return this.settings
  }

  async writeSettings(patch: Partial<WidgetSettings>): Promise<void> {
    const nextStorage = { ...this.storageCache, ...patch }
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, ...nextStorage }))
    this.storageCache = nextStorage
    Object.assign(this.settings, patch)
  }

  async readCachedJson(fileName: string): Promise<string | null> {
    // В dev это public/cache/<file>, в собранном виде — dist/cache/<file>.
    // Оба случая отдаются относительно корня страницы.
    const url = new URL(`./cache/${encodeURIComponent(fileName)}`, location.href).toString()
    try {
      const res = await fetch(url, { cache: 'no-store' })
      if (!res.ok) return null
      return await res.text()
    } catch {
      return null
    }
  }

  log(message: string, level: LogLevel = 'info'): void {
    if (typeof console === 'undefined') return
    const fn = level === 'error' ? console.error : level === 'warning' ? console.warn : console.log
    fn(`[weather-scene] ${message}`)
  }

  onExternalData(cb: () => void): void {
    this.externalCallbacks.push(cb)
  }

  /** Ручной триггер: в браузере нет RunCommand, поэтому дёргаем сами из dev-панели. */
  triggerExternalData(): void {
    for (const cb of this.externalCallbacks) cb()
  }

  reload(): void {
    location.reload()
  }
}
