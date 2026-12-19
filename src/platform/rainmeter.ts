import type { RainmeterApiBridge } from './rainmeter-api.d.ts'
import {
  DEFAULT_SETTINGS,
  type LogLevel,
  type PlatformAdapter,
  type WidgetSettings,
} from './adapter.ts'
import type { DataSourceId } from '../data/types.ts'
import type { OwmPlan, PressureUnit, WindUnit } from './adapter.ts'
import { diagnoseEncoding, repairUtf8FromBytes } from '../core/encoding.ts'

/**
 * Адаптер для Rainmeter + плагин WebView2 v1.0.0.
 *
 * Это ЕДИНСТВЕННЫЙ файл проекта, который знает о существовании Rainmeter.
 * Всё остальное — обычный веб-код. Благодаря этому:
 *   - разработку ведём в Chrome через `vite dev` (BrowserAdapter),
 *   - если плагин когда-нибудь сломается, достаточно написать TauriAdapter,
 *     и src/scene, src/data, src/ui переедут без единой строчки правки.
 */

/** Мера, отдающая признак заданного ключа OWM ("0"/"1"). Самого ключа JS не видит. */
const OWM_KEYSET_MEASURE = 'MeasureOwmKeySet'
const SETTINGS_RELATIVE = 'config/settings.inc'

function toDataSource(raw: string): DataSourceId {
  switch (raw.trim().toLowerCase()) {
    case 'openmeteo':
      return 'openmeteo'
    case 'owm':
      return 'owm'
    case 'synthetic':
      return 'synthetic'
    case 'mock':
      return 'mock'
    default:
      return 'mock'
  }
}

function toPressureUnit(raw: string): PressureUnit {
  return raw.trim().toLowerCase() === 'hpa' ? 'hPa' : 'mmHg'
}

function toWindUnit(raw: string): WindUnit {
  const v = raw.trim().toLowerCase()
  return v === 'kmh' ? 'kmh' : v === 'mph' ? 'mph' : 'ms'
}

function toOwmPlan(raw: string): OwmPlan {
  return raw.trim().toLowerCase() === 'onecall' ? 'onecall' : 'free'
}

function toNumber(raw: string, fallback: number): number {
  const n = Number.parseFloat(raw)
  return Number.isFinite(n) ? n : fallback
}

/** Экранирование значения для банга !WriteKeyValue: кавычка ломает синтаксис. */
function quoteForBang(value: string): string {
  return value.replace(/"/g, '')
}

export class RainmeterAdapter implements PlatformAdapter {
  readonly id = 'rainmeter' as const

  private api: RainmeterApiBridge
  private settings: WidgetSettings = { ...DEFAULT_SETTINGS }
  private externalCallbacks: Array<() => void> = []
  /** Название локации до ремонта кодировки — только для диагностики в логе. */
  private rawLocationName = ''

  constructor(api: RainmeterApiBridge) {
    this.api = api

    // Плагин зовёт эти функции из Rainmeter. Устанавливаем до init(),
    // потому что OnInitialize может прийти раньше, чем мы успеем подписаться.
    window.OnUpdate = () => {
      // Намеренно пусто: рендер живёт на requestAnimationFrame и от
      // Update=1000 не зависит. Хук нужен только как запасной такт, если
      // когда-нибудь обнаружится троттлинг rAF (в spike его не было).
    }
    window.__onProviderData = () => {
      for (const cb of this.externalCallbacks) {
        try {
          cb()
        } catch (err) {
          this.log(`onProviderData callback failed: ${String(err)}`, 'error')
        }
      }
    }
  }

  /**
   * Безопасный вызов банга.
   *
   * Двойная защита обязательна, а не параноидальна:
   *   1. try/catch — на случай синхронного исключения из моста;
   *   2. проверка, что вернулось именно thenable, — потому что `.catch()`
   *      на не-промисе бросает TypeError СИНХРОННО. А поскольку log()
   *      вызывается из обработчиков ошибок, такое исключение убило бы и
   *      диагностику: сбой выглядел бы как полная тишина в логе.
   */
  private bang(command: string): void {
    try {
      const p = this.api.Bang(command) as unknown
      if (p && typeof (p as Promise<void>).catch === 'function') {
        void (p as Promise<void>).catch(() => undefined)
      }
    } catch {
      /* мост недоступен — молча игнорируем, рендер не должен падать */
    }
  }

  async init(): Promise<void> {
    this.settings = await this.readSettings()
    this.log(`adapter ready, source=${this.settings.dataSource}`, 'info')
    // Диагностика кодировки: показывает, сработал ли ремонт на реальном
    // значении из .ini. Unit-тест доказывает алгоритм, эта строка доказывает,
    // что мост плагина ведёт себя так, как смоделировано в core/encoding.ts.
    this.log(`encoding: ${diagnoseEncoding(this.rawLocationName)}`, 'debug')
  }

  async syncVisibility(): Promise<void> {
    try {
      if ((await this.api.ReadString('VisibilityMode', 'Calc')) === 'Plugin')
        this.bang('!CommandMeasure MeasureVisibility Sync')
    } catch {
      // Older hosts can still use Page Visibility.
    }
  }

  async getSettings(): Promise<WidgetSettings> {
    return this.settings
  }

  /**
   * Чтение настроек.
   *
   * Значения берутся из переменных .ini, которые WeatherScene.ini подставляет
   * в опции нашей меры через @Include config/settings.inc. Плагин читает их
   * как user-defined options меры — поэтому ReadString, а не GetVariable:
   * так значение уже развёрнуто Rainmeter'ом.
   */
  private async readSettings(): Promise<WidgetSettings> {
    /*
     * Каждое прочитанное значение проходит через repairUtf8FromBytes.
     * Мост плагина отдаёт UTF-8 байты как однобайтовую строку, поэтому
     * «Демо» приходит мокбаем. Ремонт самовалидирующий: применяется только
     * когда байты образуют валидный UTF-8, иначе строка возвращается как есть.
     * Для ASCII и для уже корректной кириллицы это тождественное преобразование.
     */
    // Сырые (не починенные) значения — для диагностики кодировки. Храним их
    // здесь, а не отдельным чтением: раньше LocationName читался дважды, и это
    // был лишний круг trips через мост только ради строки в логе.
    const rawValues = new Map<string, string>()

    const s = async (opt: string, dflt: string): Promise<string> => {
      /*
       * Каждое чтение защищено отдельно. Без этого любой бросок моста плагина
       * отвергал readSettings -> init -> main, и виджет показывал экран
       * фатальной ошибки без единой настройки. Деградация до значения по
       * умолчанию строго лучше: остальные параметры продолжают работать.
       * (Ср. readOwmKeySet, где такие же fallback'и были с самого начала.)
       *
       * ВАЖНО: защита именно через try/catch, а не `.catch()`. Мост плагина
       * СИНХРОННЫЙ — ReadString возвращает строку, а не промис. `await` на
       * не-промисе безвреден, поэтому весь код ниже работает, но `.catch` у
       * строки отсутствует, и такая запись роняла загрузку виджета с
       * TypeError. Правило для любого вызова моста: только try/catch.
       */
      try {
        const raw = await this.api.ReadString(opt, dflt)
        rawValues.set(opt, raw)
        return repairUtf8FromBytes(raw)
      } catch (err) {
        this.log(`read "${opt}" failed, using default: ${String(err)}`, 'warning')
        return dflt
      }
    }

    const [dataSource, lat, lon, name, poll, pressure, wind, scenario, plan, keyLen] =
      await Promise.all([
        s('DataSource', DEFAULT_SETTINGS.dataSource),
        s('Latitude', String(DEFAULT_SETTINGS.latitude)),
        s('Longitude', String(DEFAULT_SETTINGS.longitude)),
        s('LocationName', DEFAULT_SETTINGS.locationName),
        s('PollMinutes', String(DEFAULT_SETTINGS.pollMinutes)),
        s('UnitsPressure', DEFAULT_SETTINGS.unitsPressure),
        s('UnitsWind', DEFAULT_SETTINGS.unitsWind),
        s('MockScenario', DEFAULT_SETTINGS.mockScenario),
        s('OwmPlan', DEFAULT_SETTINGS.owmPlan),
        // Признак ключа приходит из MeasureOwmKeySet (String + Substitute).
        // Пробуем два способа чтения: семантика доступа к чужим секциям у
        // плагина альфа, поэтому при неудаче просто считаем ключ отсутствующим.
        this.readOwmKeySet(),
      ])

    this.rawLocationName = rawValues.get('LocationName') ?? DEFAULT_SETTINGS.locationName

    return {
      dataSource: toDataSource(dataSource),
      latitude: toNumber(lat, DEFAULT_SETTINGS.latitude),
      longitude: toNumber(lon, DEFAULT_SETTINGS.longitude),
      locationName: name || DEFAULT_SETTINGS.locationName,
      pollMinutes: Math.max(1, toNumber(poll, DEFAULT_SETTINGS.pollMinutes)),
      unitsPressure: toPressureUnit(pressure),
      unitsWind: toWindUnit(wind),
      mockScenario: scenario || DEFAULT_SETTINGS.mockScenario,
      owmPlan: toOwmPlan(plan),
      owmKeyLength: keyLen,
    }
  }

  /**
   * Признак заданного ключа OWM: 1 если ключ есть, 0 если нет.
   *
   * Читается из меры MeasureOwmKeySet, которая через String+Substitute
   * превращает пустое значение в "0", а любое непустое — в "1". Сам ключ
   * в JavaScript не попадает никогда: он живёт только в .ini и подставляется
   * в URL силами Rainmeter перед вызовом curl.
   */
  private async readOwmKeySet(): Promise<number> {
    try {
      const m = await this.api.GetMeasure(OWM_KEYSET_MEASURE)
      const flag = await m?.GetString()
      if (flag === '0' || flag === '1') return Number(flag)
    } catch {
      /* fallthrough */
    }
    try {
      const v = await this.api.ReadStringFromSection(OWM_KEYSET_MEASURE, 'Value', '')
      const n = Number.parseInt(v, 10)
      if (Number.isFinite(n)) return n > 0 ? 1 : 0
    } catch {
      /* fallthrough */
    }
    return 0
  }

  async writeSettings(patch: Partial<WidgetSettings>): Promise<void> {
    // Ключ намеренно не пишем отсюда: у WidgetSettings нет поля owmApiKey.
    const map: Record<string, string> = {}
    if (patch.dataSource !== undefined) map['DataSource'] = patch.dataSource
    if (patch.latitude !== undefined) map['Latitude'] = String(patch.latitude)
    if (patch.longitude !== undefined) map['Longitude'] = String(patch.longitude)
    if (patch.locationName !== undefined) map['LocationName'] = patch.locationName
    if (patch.pollMinutes !== undefined) map['PollMinutes'] = String(patch.pollMinutes)
    if (patch.unitsPressure !== undefined) map['UnitsPressure'] = patch.unitsPressure
    if (patch.unitsWind !== undefined) map['UnitsWind'] = patch.unitsWind
    if (patch.mockScenario !== undefined) map['MockScenario'] = patch.mockScenario
    if (patch.owmPlan !== undefined) map['OwmPlan'] = patch.owmPlan

    const path = await this.resolveSettingsPath()

    for (const [key, value] of Object.entries(map)) {
      // !WriteKeyValue <секция> <ключ> <значение> <файл>
      await this.api.Bang(`!WriteKeyValue Variables ${key} "${quoteForBang(value)}" "${path}"`)
    }

    Object.assign(this.settings, patch)
  }

  /** Записать сам ключ OWM. Единственное место, где ключ проходит через JS. */
  async writeOwmApiKey(key: string): Promise<void> {
    const path = await this.resolveSettingsPath()
    try {
      await this.api.Bang(`!WriteKeyValue Variables OwmApiKey "${quoteForBang(key)}" "${path}"`)
      this.settings.owmKeyLength = key.length > 0 ? 1 : 0
    } catch {
      throw new Error('Не удалось записать ключ OWM.')
    }
  }

  private async resolveSettingsPath(): Promise<string> {
    // #@# раскрывается в <скин>\@Resources\. Плагин умеет PathToAbsolute,
    // но #@# он не раскрывает, поэтому просим Rainmeter подставить переменные.
    const expanded = await this.api.ReplaceVariables(`#@#${SETTINGS_RELATIVE}`)
    return expanded || SETTINGS_RELATIVE
  }

  async readCachedJson(fileName: string): Promise<string | null> {
    // Страница лежит в @Resources/dist/, кэш — в @Resources/cache/.
    // Виртуальный хост даёт https://<конфиг>/dist/index.html, значит
    // ../cache/<file> разрешится в тот же origin — fetch пройдёт без CORS.
    const url = new URL(`../cache/${encodeURIComponent(fileName)}`, location.href).toString()
    /*
     * Таймаут обязателен. Без него зависший fetch возвращает промис, который
     * никогда не завершается, — а это гарантированный триггер вечного
     * клинования опроса: polling остаётся true, nextPollAt остаётся Infinity,
     * и виджет до конца процесса анимирует устаревшие данные без единой
     * строчки в логе. Исключение для этого даже не нужно.
     */
    const ac = new AbortController()
    const timer = window.setTimeout(() => ac.abort(), 12000)
    try {
      const res = await fetch(url, { cache: 'no-store', signal: ac.signal })
      if (!res.ok) {
        this.log(`cache read ${fileName}: HTTP ${res.status}`, 'warning')
        return null
      }
      return await res.text()
    } catch (err) {
      this.log(`cache read ${fileName} failed: ${String(err)}`, 'debug')
      return null
    } finally {
      window.clearTimeout(timer)
    }
  }

  log(message: string, level: LogLevel = 'info'): void {
    const safe = message.replace(/["\r\n]/g, "'").slice(0, 500)
    // Двойной канал: в лог Rainmeter (читается с диска, удобно для диагностики)
    // и в консоль WebView2 (видно в DevTools по F12).
    this.bang(`!Log "[weather-scene][${level}] ${safe}"`)
    if (typeof console !== 'undefined') {
      const fn =
        level === 'error' ? console.error : level === 'warning' ? console.warn : console.log
      fn(`[weather-scene] ${message}`)
    }
  }

  onExternalData(cb: () => void): void {
    this.externalCallbacks.push(cb)
  }

  reload(): void {
    this.bang('!Refresh')
  }
}

/** Фабрика: возвращает адаптер, если мы действительно внутри плагина. */
export function tryCreateRainmeterAdapter(): RainmeterAdapter | null {
  const api = window.RainmeterAPI
  if (!api || typeof api.Bang !== 'function' || typeof api.ReadString !== 'function') {
    return null
  }
  return new RainmeterAdapter(api)
}
