import type { PlatformAdapter } from './adapter.ts'
import { BrowserAdapter } from './browser.ts'
import { tryCreateRainmeterAdapter } from './rainmeter.ts'

export type { PlatformAdapter, WidgetSettings, LogLevel, PressureUnit, WindUnit } from './adapter.ts'
export { DEFAULT_SETTINGS } from './adapter.ts'
export { BrowserAdapter } from './browser.ts'
export { RainmeterAdapter } from './rainmeter.ts'

/**
 * Выбор адаптера по факту наличия моста.
 *
 * Определяем не по user-agent и не по протоколу, а по presence самого объекта
 * RainmeterAPI с нужными методами: плагин инжектит его асинхронно, поэтому
 * проверка делается в момент вызова, а не на этапе загрузки модуля.
 */
export function createAdapter(): PlatformAdapter {
  return tryCreateRainmeterAdapter() ?? new BrowserAdapter()
}

export function isRainmeter(): boolean {
  const api = window.RainmeterAPI
  return Boolean(api && typeof api.Bang === 'function' && typeof api.ReadString === 'function')
}
