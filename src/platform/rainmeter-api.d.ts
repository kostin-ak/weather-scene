/**
 * Объявления для моста, который инжектит плагин NSTechBytes/WebView2 v1.0.0.
 *
 * Все методы возвращают Promise — мост работает через AddHostObjectToScript,
 * то есть асинхронно. Это важно: синхронного чтения настроек в Rainmeter-режиме
 * не существует, поэтому весь старт приложения асинхронный.
 */

export interface RainmeterMeasureProxy {
  GetString(): Promise<string>
  GetNumber(): Promise<number>
  GetOption(option: string, replaceVariables: boolean): Promise<string>
  Command(command: string): Promise<void>
  Update(): Promise<void>
}

export interface RainmeterMeterProxy {
  GetOption(option: string, replaceVariables: boolean): Promise<string>
  Update(): Promise<void>
  hidden: boolean
  x: number
  y: number
  width: number
  height: number
}

export interface RainmeterApiBridge {
  ReadString(option: string, defaultValue: string): Promise<string>
  ReadInt(option: string, defaultValue: number): Promise<number>
  ReadDouble(option: string, defaultValue: number): Promise<number>
  ReadFormula(option: string, defaultValue: number): Promise<number>
  ReadPath(option: string, defaultValue: string): Promise<string>

  ReadStringFromSection(section: string, option: string, defaultValue: string): Promise<string>
  ReadIntFromSection(section: string, option: string, defaultValue: number): Promise<number>
  ReadDoubleFromSection(section: string, option: string, defaultValue: number): Promise<number>
  ReadFormulaFromSection(section: string, option: string, defaultValue: number): Promise<number>

  ReplaceVariables(text: string): Promise<string>
  GetVariable(name: string): Promise<string>
  PathToAbsolute(path: string): Promise<string>
  Bang(command: string): Promise<void>
  Log(message: string, level: string): Promise<void>

  GetMeasure(section: string): Promise<RainmeterMeasureProxy | null>
  GetMeter(section: string): Promise<RainmeterMeterProxy | null>

  readonly MeasureName: Promise<string>
  readonly SkinName: Promise<string>
  readonly SkinWindowHandle: Promise<string>
  readonly SettingsFile: Promise<string>
}

declare global {
  interface Window {
    /** Присутствует только внутри WebView2-плагина Rainmeter. */
    RainmeterAPI?: RainmeterApiBridge
    /** Хуки, которые плагин вызывает из Rainmeter. */
    OnInitialize?: () => void
    OnUpdate?: () => void
    /**
     * Точка входа для внешних данных. Вызывается из .ini бангом
     * [!CommandMeasure MeasureWebView "Execute window.__onProviderData()"].
     */
    __onProviderData?: () => void
    /** Диагностика: пишется из spike-страницы и из dev-панели. */
    __weatherSceneReady?: boolean
    /**
     * Точки входа для контекстного меню скина. Вызываются из WeatherScene.ini
     * через [!CommandMeasure MeasureWebView "Execute window.__wsX()"].
     */
    __wsOpenSettings?: () => void
    __wsToggleDev?: () => void
    __wsRefresh?: () => void
    /**
     * Объективная проверка отрисовки: читает сетку пикселей из sceneFbo и
     * пишет статистику яркости в лог Rainmeter. Возвращает ту же строку.
     */
    __wsProbe?: () => string
    __wsCover?: (covered: boolean) => void
    /** Показывает подсказку по горячим клавишам (пункт контекстного меню). */
    __wsShowHelp?: () => void
  }
}

export {}
