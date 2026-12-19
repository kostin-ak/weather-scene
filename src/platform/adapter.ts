import type { DataSourceId } from '../data/types'

export type PressureUnit = 'mmHg' | 'hPa'
export type WindUnit = 'ms' | 'kmh' | 'mph'
export type LogLevel = 'debug' | 'info' | 'warning' | 'error'
export type OwmPlan = 'free' | 'onecall'

export interface WidgetSettings {
  dataSource: DataSourceId
  latitude: number
  longitude: number
  locationName: string
  pollMinutes: number
  unitsPressure: PressureUnit
  unitsWind: WindUnit
  mockScenario: string
  owmPlan: OwmPlan
  /**
   * Признак заданного ключа OWM: 1 — ключ есть, 0 — нет.
   *
   * Это принципиально признак, а не сам ключ: ключ собирается в URL внутри
   * WeatherScene.ini подстановкой #OwmApiKey# и уходит в curl силами
   * Rainmeter. В JS-рантайм он не попадает никогда, поэтому в DevTools →
   * Network его не видно и в консоль он не утечёт. Это же снижает остроту
   * issue #18 плагина, где RainmeterAPI.Bang умеет запускать процессы.
   */
  owmKeyLength: number
}

export interface PlatformAdapter {
  readonly id: 'rainmeter' | 'browser'

  /** Асинхронная инициализация: чтение настроек, установка хуков. */
  init(): Promise<void>
  syncVisibility?(): void

  getSettings(): Promise<WidgetSettings>

  /**
   * Записать настройки через !WriteKeyValue в Rainmeter или localStorage в браузере.
   */
  writeSettings(patch: Partial<WidgetSettings>): Promise<void>

  /** Записать ключ OWM через оболочку, если она поддерживает эту операцию. */
  writeOwmApiKey?(key: string): Promise<void>

  /**
   * Прочитать JSON, который положил внешний процесс.
   * В Rainmeter это @Resources/cache/<file> (пишет RunCommand+curl),
   * в браузере — dist/cache/<file> из папки public/.
   * Возвращает null, если файла нет или он не читается.
   */
  readCachedJson(fileName: string): Promise<string | null>

  log(message: string, level?: LogLevel): void

  /**
   * Подписка на событие «внешние данные обновились».
   * В Rainmeter триггерится из FinishAction меры RunCommand через
   * [!CommandMeasure MeasureWebView "Execute window.__onProviderData()"].
   */
  onExternalData(cb: () => void): void

  /** Перезагрузить оболочку после записи настроек. */
  reload(): void
}

export const DEFAULT_SETTINGS: WidgetSettings = {
  dataSource: 'mock',
  latitude: 50,
  longitude: 0,
  locationName: 'Демо',
  pollMinutes: 10,
  unitsPressure: 'mmHg',
  unitsWind: 'ms',
  mockScenario: 'overcast-drizzle-cold',
  owmPlan: 'free',
  owmKeyLength: 0,
}
