import { t, translate } from './i18n.ts'
import './ui/styles.css'
import { readExtensionFiles } from './platform/extensions.ts'
import { registerExtension } from './ui/custom.ts'

import {
  buildSceneFrame,
  computeUiValues,
  deriveTargetParams,
  mergeParams,
  splitParams,
  SMOOTHED_KEYS,
  SMOOTH_TAU,
  type SceneFrame,
} from './data/derive.ts'
import { SpringBank } from './data/smoother.ts'
import { WeatherPoller } from './data/poller.ts'
import { daylightFactor, solarPosition } from './data/solar.ts'
import { Wind } from './scene/wind.ts'
import { dormant } from './scene/nature.ts'
import { bare } from './scene/snow.ts'
import { lakeState, type LakeState } from './scene/lake.ts'
import type { SceneParams, WeatherSnapshot } from './data/types.ts'
import { MockProvider, allScenarios } from './data/providers/mock.ts'
import { OpenMeteoProvider } from './data/providers/openmeteo.ts'
import { OwmProvider } from './data/providers/owm.ts'
import { SyntheticProvider } from './data/providers/synthetic.ts'
import type { WeatherProvider } from './data/providers/types.ts'
import { createAdapter, type PlatformAdapter, type WidgetSettings } from './platform/index.ts'
import { SceneRenderer } from './scene/engine.ts'
import { projectBody, SUN_RADIUS } from './scene/projection.ts'
import {
  DevPanel,
  applyFrameOverrides,
  applyParamOverrides,
  bindDevHotkey,
  createDevState,
  readDevStateFromUrl,
  type DevState,
} from './ui/devpanel.ts'
import { SettingsPanel } from './ui/settings.ts'
import { updates } from './updates.ts'
import { Widget } from './ui/widget.ts'

/**
 * Маркер загрузки модуля.
 *
 * Пишется ДО вызова main(), напрямую через RainmeterAPI, минуя адаптер.
 * Нужен, чтобы отличить две совершенно разные неисправности, которые выглядят
 * одинаково («виджет не появился»):
 *   - маркера нет в логе  → загрузился старый бандл (кэш WebView2);
 *   - маркер есть, дальше тишина → падает инициализация.
 * BUILD_ID подставляется сборкой и меняется при каждой пересборке.
 */
declare const __BUILD_ID__: string
try {
  const buildId = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev'
  if (window.RainmeterAPI && typeof window.RainmeterAPI.Bang === 'function') {
    void window.RainmeterAPI.Bang(`!Log "[weather-scene] module eval, build ${buildId}"`)
  }
  if (typeof console !== 'undefined') console.log('[weather-scene] module eval', buildId)
} catch {
  /* маркер не должен уронить приложение */
}

/**
 * Точка входа.
 *
 * Два независимых такта, и их разделение принципиально:
 *   - animTime   — монотонный, из performance.now(). Движет облака, частицы,
 *                  капли, молнии. Не зависит от погоды и от заморозки времени.
 *   - weatherNow — из Date.now() (или замороженное в dev). Движет астрономию
 *                  и выбирает точку в почасовом ряду.
 *
 * Если их объединить, заморозка времени в dev-панели остановила бы и дождь,
 * и настраивать статику стало бы невозможно.
 */

interface App {
  wind: Wind
  reduced: MediaQueryList
  adapter: PlatformAdapter
  settings: WidgetSettings
  configuredSettings: WidgetSettings
  host: HTMLElement
  provider: WeatherProvider
  mock: MockProvider | null
  renderer: SceneRenderer | null
  widget: Widget
  dev: DevPanel | null
  settingsPanel: SettingsPanel | null
  devState: DevState
  springs: SpringBank
  scenarioIds: string[]

  lake: LakeState
  snapshot: WeatherSnapshot | null
  stale: boolean
  error: string | null
  direct: Partial<SceneParams>
  frame: SceneFrame | null

  startTime: number
  lastTimestamp: number
  pausedMs: number
  targetAt: number | null
  poller: WeatherPoller
  lastScale?: number
  lastUiUpdate: number
  lastCycleSwitch: number
  width: number
  height: number
}

/**
 * Прямая запись в лог Rainmeter, минуя адаптер.
 *
 * Диагностический канал: если adapter.log по какой-то причине перестаёт
 * работать, rawLog продолжает писать, и по его наличию/отсутствию видно,
 * где именно обрывается инициализация. Обрезка до 400 символов — защита от
 * стека ошибки, который в банге !Log может быть произвольной длины.
 */
function rawLog(msg: string): void {
  const safe = msg.replace(/["\r\n]/g, "'").slice(0, 400)
  try {
    const api = window.RainmeterAPI
    if (api && typeof api.Bang === 'function') {
      void api.Bang(`!Log "[ws-raw] ${safe}"`).catch(() => undefined)
    }
  } catch {
    /* канал диагностики не должен ронять приложение */
  }
  if (typeof console !== 'undefined') console.log(`[ws-raw] ${safe}`)
}

let app: App | null = null
/**
 * Адаптер на уровне модуля нужен только для того, чтобы обработчик фатальных
 * ошибок внизу файла мог писать в лог Rainmeter: к моменту сбоя локальная
 * переменная adapter из main() уже вне области видимости.
 */
let fatalAdapter: PlatformAdapter | null = null

async function main(): Promise<void> {
  const adapter = createAdapter()
  await adapter.init()
  fatalAdapter = adapter

  /*
   * Все необработанные ошибки уходят в лог Rainmeter, а не только в консоль
   * DevTools. Причина практическая: консоль WebView2 видна лишь при открытом
   * F12, а лог читается с диска. Без этого любой сбой инициализации выглядел
   * бы как «виджет молча не появился» с последней строкой «adapter ready»
   * и без единой зацепки.
   */
  /*
   * Ограничение частоты обязательно.
   *
   * Исключение внутри tick() НЕ останавливает цикл: requestAnimationFrame
   * перевыставляется в самом начале функции, поэтому ошибка повторяется каждый
   * кадр. При капе 30 fps это ~60 бангов !Log в секунду бесконечно — лог
   * Rainmeter разрастается на мегабайты в минуту и вытесняет всё полезное,
   * включая ту самую первую строку, которая объясняет причину. Пишем первое
   * вхождение и затем не чаще раза в 30 секунд, со счётчиком подавленных.
   */
  let errCount = 0
  let errLastLogged = 0
  const throttledError = (msg: string): void => {
    errCount++
    const now = Date.now()
    if (errCount > 1 && now - errLastLogged < 30000) return
    errLastLogged = now
    const suffix = errCount > 1 ? ` [всего ${String(errCount)} таких]` : ''
    rawLog(msg + suffix)
    adapter.log(msg + suffix, 'error')
  }

  window.addEventListener('error', (e) => {
    throttledError(
      `uncaught: ${e.message} at ${e.filename ?? '?'}:${String(e.lineno ?? '?')}:${String(e.colno ?? '?')}`,
    )
  })
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as unknown
    throttledError(`unhandled rejection: ${r instanceof Error ? (r.stack ?? r.message) : String(r)}`)
  })

  document.body.dataset.shell = adapter.id
  adapter.log(`shell=${adapter.id}`, 'info')

  const files = await readExtensionFiles()
  let loaded = 0
  for (const file of files) {
    try {
      registerExtension(file.data)
      loaded++
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Ошибка формата'
      adapter.log('Invalid extension: ' + file.name + ' · ' + detail.replace(/[\r\n]/g, ' ').slice(0, 160), 'warning')
    }
  }
  adapter.log('extensions loaded=' + loaded + ' parsed=' + files.length, 'info')
  const settings = { ...await adapter.getSettings() }
  const devState = readDevStateFromUrl(createDevState())

  const configuredSettings = { ...settings }
  if (devState.frozen && !devState.frozenTime) devState.frozenTime = Date.now() / 1000
  if (devState.scenario) {
    settings.dataSource = 'mock'
    settings.mockScenario = devState.scenario
  }

  const canvas = requireElement<HTMLCanvasElement>('scene')
  const host = requireElement('widget')

  const state: App = {
    wind: new Wind(),
    reduced: window.matchMedia('(prefers-reduced-motion: reduce)'),
    adapter,
    settings,
    configuredSettings,
    host,
    provider: null!,
    mock: null,
    renderer: null,
    widget: null!,
    dev: null,
    settingsPanel: null,
    devState,
    springs: new SpringBank(),
    scenarioIds: allScenarios().map((s) => s.id),
    lake: { ice: 0, hours: 0, daily: [], nature: dormant, snow: bare },
    snapshot: null,
    stale: false,
    error: null,
    direct: {},
    frame: null,
    startTime: performance.now(),
    lastTimestamp: performance.now(),
    pausedMs: 0,
    targetAt: null,
    poller: null!,
    lastUiUpdate: 0,
    lastCycleSwitch: 0,
    width: 0,
    height: 0,
  }
  app = state

  const openSettings = (): void => {
    if (!state.settingsPanel?.isOpen) state.settingsPanel?.open(state.configuredSettings)
  }
  const retry = (): void => {
    state.poller.refresh()
  }
  state.widget = new Widget(requireElement('ui'), openSettings, retry)
  state.provider = createProvider(state)
  state.poller = createPoller(state)
  state.dev = createDevPanel(state, requireElement('dev'), openSettings)
  void updates.start()
  bindScenarioHotkeys(state)

  const mq = state.reduced
  const useFallback = (): void => {
    state.renderer = null
    updateFallbackAt(state, Date.now() / 1000)
  }
  const initRenderer = (): void => {
    try {
      const renderer = new SceneRenderer(canvas)
      renderer.setReducedMotion(mq.matches)
      renderer.resize(state.width || 380, state.height || 620)
      state.renderer = renderer
      delete host.dataset.fallback
      adapter.log(
        `renderer ok: ${String(renderer.stats.renderer)} float=${String(renderer.stats.floatBuffers)}`,
        'info',
      )
    } catch (err) {
      useFallback()
      const message = err instanceof Error ? (err.stack ?? err.message) : String(err)
      adapter.log(`renderer unavailable: ${message}`, 'warning')
    }
  }
  mq.addEventListener('change', () => state.renderer?.setReducedMotion(mq.matches))
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    useFallback()
  })
  canvas.addEventListener('webglcontextrestored', initRenderer)
  observeSize(state, canvas)
  useFallback()
  window.requestAnimationFrame(initRenderer)

  // FinishAction сообщает о записи кэша OWM.
  adapter.onExternalData(() => {
    if (state.provider.id !== 'owm') return
    adapter.log('external provider data ready', 'debug')
    retry()
  })

  window.__weatherSceneReady = true
  window.__wsOpenSettings = openSettings
  window.__wsToggleDev = () => state.dev?.toggle()
  window.__wsRefresh = retry
  window.addEventListener('weatherpreview', (event) => {
    const id: unknown = (event as CustomEvent<unknown>).detail
    if (id === '') {
      backToLive(state)
    } else if (typeof id === 'string' && state.scenarioIds.includes(id)) {
      state.devState.frozen = false
      state.devState.frozenTime = 0
      state.devState.ignoreScenarioOverrides = false
      state.devState.autoCycle = false
      selectScenario(state, id)
    }
  })
  window.__wsShowHelp = () => {
    showToast(
      t('Ctrl+Shift+←/→ Weather · Ctrl+Shift+↑/↓ Time · Ctrl+Shift+0 Live · Ctrl+Shift+W Tools',
      'Ctrl+Shift+←/→ — сменить погоду · Ctrl+Shift+↑/↓ — сдвинуть время · ' +
        'Ctrl+Shift+0 — живые данные · Ctrl+Shift+W — панель'),
    )
  }

  // Диагностика по команде __wsProbe: чтение кадра синхронизирует CPU и GPU.
  const probe = (): string => {
    const renderer = state.renderer
    if (!renderer) return 'probe unavailable: WebGL2'
    const r = renderer.probe()
    const s = renderer.stats
    const f = (v: number | undefined, d = 4): string =>
      v === undefined ? 'n/a' : v.toFixed(d)
    // Параметры сцены пишутся вместе с яркостью, иначе результат
    // неоднозначен: «почти чёрный кадр» — это ошибка рендера или просто
    // ночь при ясном небе? Без solarElevation и daylight отличить нельзя.
    const fr = state.frame
    const pp = fr?.params
    const scene = pp
      ? `elev=${pp.solarElevation.toFixed(1)} az=${pp.solarAzimuth.toFixed(0)}` +
        ` day=${pp.daylight.toFixed(2)} cloud=${pp.cloudTotal.toFixed(2)}` +
        ` precip=${pp.precipNorm.toFixed(2)} moon=${pp.moonElevation.toFixed(1)}` +
        `/illum${pp.moonIllum.toFixed(2)} stars=${f(fr?.starVisibility, 2)}` +
        ` horizon=${f(fr?.horizonY, 2)} temp=${state.snapshot?.tempC.toFixed(1)}C` +
        ` code=${String(state.snapshot?.code)}`
      : 'scene=none'
    /*
     * Замер раскладки. Нужен потому, что ошибки позиционирования не видны ни
     * в логах, ни в яркости, а дважды уже случалось, что правка отступов не
     * давала эффекта по структурной причине (у обёртки .w-root не было
     * стилей, и margin-top:auto не срабатывал). gapBelow должен быть 0:
     * любое положительное значение означает пустоту под панелью.
     */
    const panelEl = document.querySelector<HTMLElement>('.w-panel')
    const uiEl = document.getElementById('ui')
    const pr = panelEl?.getBoundingClientRect()
    const ur = uiEl?.getBoundingClientRect()
    const layout =
      pr && ur
        ? `panelTop=${pr.top.toFixed(0)} panelH=${pr.height.toFixed(0)}` +
          ` uiH=${ur.height.toFixed(0)} gapBelow=${(ur.bottom - pr.bottom).toFixed(0)}`
        : 'panel=MISSING'

    /*
     * Положение солнца и признак обрезки.
     *
     * Нужно потому, что «солнце сверху» и «солнце сплющено» — жалобы про
     * композицию, а её нельзя увидеть ни в логах, ни в средней яркости. Здесь
     * видно и высоту в долях кадра, и выходит ли верх диска за кромку (на диск
     * накладывается ещё и облачный слой, который рисуется после неба, поэтому
     * CLIPPED — единственный объективный сигнал геометрической обрезки).
     */
    const sunInfo = (() => {
      // Сужение типов делается внутри IIFE: снаружи pp/fr объявлены как
      // возможно-пустые, и в замыкании TypeScript их уже не сужает.
      if (!pp || !fr) return 'sun=n/a'
      const camAzimuth = state.settings.latitude >= 0 ? 180 : 0
      const sunPos = projectBody(pp.solarElevation, pp.solarAzimuth, camAzimuth, fr.horizonY)
      const sunTop = sunPos.y + SUN_RADIUS
      return (
        `sunX=${sunPos.x.toFixed(2)} sunY=${sunPos.y.toFixed(3)}` +
        ` sunTop=${sunTop.toFixed(3)}` +
        (sunTop > 0.995 ? ' CLIPPED' : '') +
        (sunPos.y < fr.horizonY ? ' BELOW' : '')
      )
    })()

    const line = r.ok
      ? `probe ok mean=${f(r.meanLuma)} max=${f(r.maxLuma, 3)}` +
        ` nonBlack=${f((r.nonBlackFraction ?? 0) * 100, 0)}%` +
        ` top=${f(r.topLuma)} bottom=${f(r.bottomLuma)}` +
        ` fbo=${String(r.width)}x${String(r.height)}` +
        ` fps=${String(s.fps)} intervalMs=${s.frameMs.toFixed(1)} q=L${String(s.qualityLevel)}` +
        ` scale=${s.internalScale.toFixed(2)} oct=${String(s.octaves)} parts=${String(s.particles)}` +
        (r.allocError ? ` ALLOCERR="${r.allocError}"` : '') +
        ` | ${scene}` +
        ` | ${layout}` +
        ` | ${sunInfo}`
      : `probe FAILED: ${r.reason}`
    adapter.log(line, 'info')
    return line
  }
  window.__wsProbe = probe

  adapter.log('boot complete', 'info')

  state.poller.use(state.provider)
  runFrames(state)
}

/* ------------------------------------------------------------------ */
/* Провайдеры                                                          */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Всплывающая подсказка и горячие клавиши                             */
/* ------------------------------------------------------------------ */

let toastTimer = 0

/**
 * Показать подсказку по центру на пару секунд.
 *
 * Нужна, потому что переключение сценария горячей клавишей иначе неотличимо от
 * «ничего не произошло»: картинка меняется плавно, а какое состояние выбрано,
 * не видно. Постоянный индикатор занимал бы место, всплывающий — нет.
 */
function showToast(text: string): void {
  const el = document.getElementById('toast')
  if (!el) return
  el.textContent = text
  el.classList.add('is-on')
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => el.classList.remove('is-on'), 2000)
}

function scenarioLabel(id: string): string {
  return allScenarios().find((s) => s.id === id)?.label ?? id
}

/**
 * Горячие клавиши для перебора погод и времени.
 *
 * Ctrl+Shift+←/→ — предыдущий/следующий эталонный сценарий.
 * Ctrl+Shift+↑/↓ — сдвиг замороженного времени на час.
 * Ctrl+Shift+0  — вернуться к живому источнику.
 *
 * При сдвиге времени отключаются переопределения сценария
 * (ignoreScenarioOverrides). Без этого сценарий подставлял бы фиксированную
 * высоту солнца, и перевод часов не менял бы картинку вообще — а именно за
 * этим он и нужен: увидеть закат, ночь и рассвет на выбранной погоде.
 */
function bindScenarioHotkeys(state: App): void {
  window.addEventListener('keydown', (e) => {
    if (!e.ctrlKey || !e.shiftKey || state.settingsPanel?.isOpen) return

    if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
      e.preventDefault()
      stepScenario(state, e.code === 'ArrowRight' ? 1 : -1)
      return
    }
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      e.preventDefault()
      shiftFrozenTime(state, e.code === 'ArrowUp' ? 1 : -1)
      return
    }
    if (e.code === 'Digit0' || e.code === 'Numpad0') {
      e.preventDefault()
      backToLive(state)
    }
  })
}

function stepScenario(state: App, delta: number): void {
  const ids = state.scenarioIds
  if (ids.length === 0) return
  const idx = ids.indexOf(state.devState.scenario)
  const next = idx < 0 ? (delta > 0 ? 0 : ids.length - 1) : (idx + delta + ids.length) % ids.length
  const id = ids[next]!

  selectScenario(state, id)
  showToast(`${t('Scene', 'Сценарий')}: ${translate(scenarioLabel(id))}`)
}

function shiftFrozenTime(state: App, hours: number): void {
  const base = sceneTime(state)
  state.devState.frozenTime = base + hours * 3600
  state.devState.frozen = true
  // Сценарий обязан перестать подставлять свою высоту солнца, иначе часы
  // сдвигаются, а небо не меняется.
  state.devState.ignoreScenarioOverrides = true
  // Следующее обновление сцены пересчитает астрономию на выбранный час.
  const d = new Date((state.devState.frozenTime + (state.snapshot?.tzOffsetSec ?? 0)) * 1000)
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  showToast(`${t('Time shift', 'Время сдвинуто')}: ${hh}:${mm} (${t('step', 'шаг')} ${hours > 0 ? '+' : ''}${String(hours)} ${t('h', 'ч')})`)
  state.adapter.log(`frozen time shifted to ${d.toISOString()}`, 'debug')
}

function backToLive(state: App): void {
  state.devState.frozen = false
  state.devState.frozenTime = 0
  state.devState.ignoreScenarioOverrides = false
  useConfiguredSource(state)
  showToast(`${t('Source', 'Источник')}: ${state.settings.dataSource}`)
}

function useConfiguredSource(state: App): void {
  state.widget.endPreview()
  state.devState.scenario = ''
  state.devState.autoCycle = false
  Object.assign(state.settings, state.configuredSettings)
  restartProvider(state, false)
}

function selectScenario(state: App, id: string): void {
  const keepSnapshot = state.devState.autoCycle && state.provider.id === 'mock'
  state.devState.scenario = id
  state.settings.dataSource = 'mock'
  state.settings.mockScenario = id
  restartProvider(state, keepSnapshot)
}

function restartProvider(state: App, keepSnapshot: boolean): void {
  state.provider = createProvider(state)
  if (!keepSnapshot) {
    state.snapshot = null
    state.frame = null
    state.targetAt = null
    state.stale = false
    state.error = null
  }
  state.poller.use(state.provider)
}

function createProvider(state: App): WeatherProvider {
  const { settings } = state
  state.mock = null
  switch (settings.dataSource) {
    case 'openmeteo':
      return new OpenMeteoProvider({
        latitude: settings.latitude,
        longitude: settings.longitude,
        locationName: settings.locationName,
        forecastDays: 7,
      })
    case 'owm':
      return new OwmProvider({
        adapter: state.adapter,
        locationName: settings.locationName,
        plan: settings.owmPlan,
      })
    case 'synthetic':
      return new SyntheticProvider({
        latitude: settings.latitude,
        longitude: settings.longitude,
        locationName: settings.locationName,
        seed: state.devState.seed,
        timeScale: 60,
      })
    case 'mock':
    default: {
      const mock = new MockProvider({
        latitude: settings.latitude,
        longitude: settings.longitude,
        locationName: settings.locationName,
        scenarioId: settings.mockScenario,
      })
      state.mock = mock
      return mock
    }
  }
}

/* ------------------------------------------------------------------ */
/* Данные                                                              */
/* ------------------------------------------------------------------ */

function createPoller(state: App): WeatherPoller {
  return new WeatherPoller({
    intervalMinutes: () => state.settings.pollMinutes,
    onStart: () => {
      if (!state.snapshot) state.widget.showStatus(t('Loading weather…', 'Загружаем погоду…'), false)
    },
    onSnapshot: (snapshot) => {
      state.frame = null
      state.lake = lakeState(snapshot)
      state.snapshot = snapshot
      updateTargets(state, snapshot, sceneTime(state))
      state.stale = snapshot.stale
      state.error = null
      state.lastUiUpdate = -Infinity
      state.adapter.log(
        `weather ok ${snapshot.tempC.toFixed(1)}C code=${snapshot.code} src=${snapshot.source}` +
          ` hourly=${snapshot.hourly.length} daily=${snapshot.daily.length} history=${state.lake.hours} ice=${state.lake.ice.toFixed(2)}` +
          ` snowHours=${state.lake.snow.observedHours} snowCm=${state.lake.snow.snowfallCm.toFixed(1)}` +
          ` roof=${state.lake.snow.roofCm.toFixed(1)} branches=${state.lake.snow.branchesCm.toFixed(1)}` +
          ` rainHours=${state.lake.nature.rainHours} rainMm=${state.lake.nature.rainfallMm.toFixed(1)}`,
        'info',
      )
    },
    onError: (err) => {
      state.error = err instanceof Error ? err.message : String(err)
      state.stale = state.snapshot !== null
      if (state.snapshot && !state.snapshot.stale) state.snapshot = { ...state.snapshot, stale: true }
      state.lastUiUpdate = -Infinity
      if (!state.snapshot) state.widget.showStatus(t('Could not load weather', 'Не удалось загрузить погоду'), true)
      state.adapter.log(`weather fetch failed: ${state.error}`, 'error')
    },
  })
}

function sceneTime(state: App): number {
  if (state.devState.frozen && state.devState.frozenTime) return state.devState.frozenTime
  if (state.mock && state.snapshot) return state.snapshot.asOf
  return Date.now() / 1000
}

function updateTargets(state: App, snapshot: WeatherSnapshot, now: number): void {
  const target = deriveTargetParams({ snapshot, now, lat: snapshot.lat, lon: snapshot.lon })
  const { smoothed, direct } = splitParams(target)
  if (state.targetAt === null) {
    for (const key of SMOOTHED_KEYS) {
      const value = smoothed[key] ?? 0
      state.springs.get(key, SMOOTH_TAU[key], value).snap(value)
    }
  } else {
    syncSpringTargets(state, smoothed)
  }
  state.direct = direct
  state.targetAt = Math.floor(now)
}

/**
 * Направление ветра сглаживается как угол, а пружина работает с числом.
 * Без разворота цели переход 350° → 10° прокрутился бы через 180°, и ветер
 * визуально «развернулся» бы через юг. Разворачиваем цель относительно
 * текущего значения, чтобы пружина всегда шла кратчайшим путём.
 */
function syncSpringTargets(state: App, targets: Record<string, number>): void {
  for (const key of SMOOTHED_KEYS) {
    const tau = SMOOTH_TAU[key]
    const want = targets[key] ?? 0
    const spring = state.springs.get(key, tau, want)
    spring.setTau(tau)
    spring.setTarget(key === 'windDirDeg' ? unwrapAngle(spring.current, want) : want)
  }
}

function unwrapAngle(current: number, target: number): number {
  const d = ((((target - current) % 360) + 540) % 360) - 180
  return current + d
}

/* ------------------------------------------------------------------ */
/* Кадр                                                                */
/* ------------------------------------------------------------------ */

function runFrames(state: App): void {
  let frameId = 0
  let timer = 0
  let covered = false
  let pausedAt: number | null = null
  let running = false

  const tick = (now: number): void => {
    if (!running) return
    const timestamp = now - state.pausedMs
    const renderer = state.renderer
    const animate = renderer && state.snapshot && !state.settingsPanel?.isOpen
    if (animate) frameId = window.requestAnimationFrame(tick)
    else timer = window.setTimeout(() => tick(performance.now()), 250)
    if (!animate || renderer.canRender() || timestamp - state.lastUiUpdate >= 1000)
      updateFrame(state, timestamp)
  }

  const sync = (): void => {
    const active = !covered && !document.hidden
    if (active === running && (running || pausedAt !== null)) return
    running = active
    if (!active) {
      pausedAt = performance.now()
      window.cancelAnimationFrame(frameId)
      window.clearTimeout(timer)
      return
    }
    if (pausedAt !== null) {
      state.pausedMs += performance.now() - pausedAt
      pausedAt = null
      state.lastUiUpdate = -Infinity
      state.renderer?.resume()
    }
    frameId = window.requestAnimationFrame(tick)
  }
  window.__wsCover = (value) => {
    covered = value === true
    sync()
  }
  document.addEventListener('visibilitychange', sync)
  void state.adapter.syncVisibility?.()
  sync()
}

function updateFallbackAt(state: App, now: number): void {
  if (state.renderer) return
  const { latitude, longitude } = state.settings
  updateFallback(state, solarPosition(now, latitude, longitude).elevation)
}

function updateFallback(state: App, solarElevation: number): void {
  if (state.renderer) return
  const mode = solarElevation > -0.8 ? 'day' : 'night'
  if (state.host.dataset.fallback !== mode) state.host.dataset.fallback = mode
}

function updateFrame(state: App, timestamp: number): void {
  /*
   * Анимационное время заворачивается по модулю суток.
   *
   * uTime уходит в шейдеры как float32, и неограниченный рост убивает точность:
   * мантисса 24 бита, поэтому примерно через трое суток ulp превышает кадровый
   * шаг и анимация начинает stutter'ить, а через неделю хеш-сетка капель
   * вырождается в видимую регулярную решётку (сотни различимых значений вместо
   * миллионов). Для настольного виджета многодневный аптайм — штатный режим,
   * его не перезагружают, так что это не теоретическая граница, а календарь.
   *
   * Цена — один скачок фазы в сутки: облака и капли сдвигаются одномоментно.
   * Сделать заворот бесшовным нельзя принципиально: valueNoise построен на
   * hash22 и не периодичен ни по одному основанию, поэтому общего периода для
   * всех потребителей uTime не существует. Скачок раз в сутки против
   * необратимой деградации через трое — обмен оправданный.
   */
  const ANIM_PERIOD_SEC = 86400
  const animTime = ((timestamp - state.startTime) / 1000) % ANIM_PERIOD_SEC
  const rawDt = (timestamp - state.lastTimestamp) / 1000
  state.lastTimestamp = timestamp
  // Ограничение dt обязательно: после возврата из спячки или долгого
  // троттлинга dt может быть десятки секунд, и пружины численно взорвутся.
  const dt = Math.min(0.1, Math.max(0, rawDt))

  const weatherNow = sceneTime(state)

  // Auto-cycle: перебирает эталонные сценарии с кросс-фейдом. Именно этот
  // режим показывает, есть ли «прыжки» между состояниями, — главное
  // обещание виджета, которое иначе проверить невозможно.
  if (state.devState.autoCycle && state.mock && !state.settingsPanel?.isOpen) {
    if (timestamp - state.lastCycleSwitch > state.devState.cycleSeconds * 1000) {
      state.lastCycleSwitch = timestamp
      cycleScenario(state)
    }
  }

  const snapshot = state.snapshot

  if (!snapshot) {
    if (state.renderer && !state.settingsPanel?.isOpen) {
      state.frame ??= neutralFrame(state)
      state.renderer.render({
        frame: state.frame,
        wind: state.wind,
        time: animTime,
        width: state.width || 380,
        height: state.height || 620,
        latitude: state.settings.latitude,
        weatherCode: 0,
        ice: 0,
        seed: state.devState.seed,
      })
    } else {
      updateFallbackAt(state, weatherNow)
    }
    return
  }

  const frame = weatherFrame(state, snapshot, weatherNow, dt)
  const renderer = state.renderer
  if (renderer && !state.settingsPanel?.isOpen) {
    state.wind.advance(frame.params, animTime, dt, state.devState.seed, state.reduced.matches, frame.cloudSpeed)
    state.widget.animateScene(timestamp, state.wind, state.width, state.height)
    renderer.render({
      wind: state.wind,
      angleOverride: state.devState.derivedOverrides.particleAngle,
      frame,
      time: animTime,
      width: state.width || 380,
      height: state.height || 620,
      latitude: snapshot.lat,
      weatherCode: snapshot.code,
      ice: state.lake.ice,
      seed: state.devState.seed,
    })
  }
  updateFallback(state, frame.params.solarElevation)

  // Подробную статистику обновляем чаще только в панели разработчика.
  if (timestamp - state.lastUiUpdate >= (state.devState.enabled ? 250 : 1000)) {
    // WebView2 может сменить DPR без resize и без события matchMedia.
    // Проверяем при обновлении интерфейса, не в каждом кадре.
    if (renderer && state.lastScale !== window.devicePixelRatio) {
      state.lastScale = window.devicePixelRatio
      renderer.resize(state.width, state.height)
    }
    state.lastUiUpdate = timestamp
    state.widget.update({
      lake: state.lake,
      snapshot,
      ui: computeUiValues(snapshot, state.settings, weatherNow),
      frame,
      settings: state.settings,
      now: weatherNow,
      stale: state.stale,
      error: state.error,
    })
    if (renderer && state.devState.enabled) state.dev?.tick(frame, renderer.stats)
  }
}

function weatherFrame(state: App, snapshot: WeatherSnapshot, weatherNow: number, dt: number): SceneFrame {
  // После завершения перехода геометрия и палитра стабильны до следующего
  // обновления астрономии. Движение осадков, воды и облаков остаётся на GPU.
  const sameSecond = state.targetAt === Math.floor(weatherNow)
  if (state.frame && sameSecond && !state.devState.enabled &&
      state.springs.totalError() < 1e-7) return state.frame
  if (!sameSecond) updateTargets(state, snapshot, weatherNow)
  state.springs.updateAll(dt)
  const smoothed: Record<string, number> = {}
  for (const key of SMOOTHED_KEYS) {
    const v = state.springs.value(key)
    smoothed[key] = key === 'windDirDeg' ? ((v % 360) + 360) % 360 : v
  }
  const params = mergeParams(smoothed, state.direct)

  // Переопределения сценария пропускаются, если включён режим сдвига времени:
  // иначе фиксированная высота солнца из сценария перебивала бы часы, и небо
  // не менялось бы при переводе времени.
  const scenarioOverrides =
    state.mock && state.settings.dataSource === 'mock' && !state.devState.ignoreScenarioOverrides
      ? state.mock.currentOverrides()
      : undefined
  const solarElevation = params.solarElevation
  applyParamOverrides(params, scenarioOverrides, state.devState)
  const manualSunStrength = state.devState.paramOverrides.sunStrength ?? scenarioOverrides?.sunStrength
  if (manualSunStrength === undefined &&
      (params.solarElevation !== solarElevation || state.devState.ignoreScenarioOverrides)) {
    params.sunStrength = daylightFactor(params.solarElevation) * (1 - params.cloudTotal * 0.9)
  }

  const frame = buildSceneFrame({
    params,
    snapshot,
    now: weatherNow,
    lat: snapshot.lat,
    lon: snapshot.lon,
    width: state.width || 380,
    height: state.height || 620,
    quality: 1,
  })
  state.frame = frame

  // Переопределения ПРОИЗВОДНЫХ — после расчёта, как «последнее слово».
  // Вызывается всегда: внутри ещё и синхронизируется TUNING с dev-панелью.
  applyFrameOverrides(frame, state.devState)

  return frame
}

function cycleScenario(state: App): void {
  const ids = state.scenarioIds
  if (ids.length === 0) return
  const idx = ids.indexOf(state.devState.scenario)
  const next = ids[(idx + 1) % ids.length]!
  selectScenario(state, next)
}

/** Спокойная сумеречная сцена, пока данных нет. */
function neutralFrame(state: App): SceneFrame {
  const p: SceneParams = {
    solarElevation: 4,
    solarAzimuth: 250,
    moonElevation: -20,
    moonAzimuth: 0,
    moonPhase: 0.5,
    moonIllum: 0,
    daylight: 0.85,
    localHours: 18,
    cloudLow: 0.2,
    cloudMid: 0.15,
    cloudHigh: 0.1,
    cloudTotal: 0.25,
    precipNorm: 0,
    snowMix: 0,
    windNorm: 0.1,
    gustNorm: 0.05,
    windDirDeg: 240,
    fogNorm: 0,
    tempNorm: 0.55,
    coldFactor: 0,
    heatFactor: 0,
    condensation: 0.2,
    stormNorm: 0,
    sunStrength: 0.4,
    humidity: 0.6,
  }
  return buildSceneFrame({
    params: p,
    snapshot: emptySnapshot(state.settings),
    now: Date.now() / 1000,
    lat: state.settings.latitude,
    lon: state.settings.longitude,
    width: state.width || 380,
    height: state.height || 620,
    quality: 1,
  })
}

function emptySnapshot(settings: WidgetSettings): WeatherSnapshot {
  return {
    asOf: Date.now() / 1000,
    tzOffsetSec: 0,
    lat: settings.latitude,
    lon: settings.longitude,
    locationName: settings.locationName,
    source: 'mock',
    stale: false,
    tempC: 15,
    feelsLikeC: 15,
    dewPointC: 10,
    pressureHpa: 1013,
    humidity: 0.6,
    windMs: 2,
    windDirDeg: 240,
    gustMs: 3,
    visibilityM: 20000,
    uvIndex: 2,
    shortwaveWm2: 400,
    cape: 0,
    snowDepthM: null,
    freezingLevelM: null,
    cloudLow: 0.2,
    cloudMid: 0.15,
    cloudHigh: 0.1,
    cloudTotal: 0.25,
    precipMmH: 0,
    rainMmH: 0,
    snowCmH: 0,
    precipProb: 0,
    snowMix: 0,
    code: 1,
    isDay: true,
    sunrise: null,
    sunset: null,
    moonrise: null,
    moonset: null,
    moonPhase: null,
    hourly: [],
    daily: [],
  }
}

/* ------------------------------------------------------------------ */
/* Размер окна                                                         */
/* ------------------------------------------------------------------ */

function observeSize(state: App, canvas: HTMLCanvasElement): void {
  const host = document.getElementById('widget') ?? canvas
  let retry = 0
  const measure = (attempt = 0): void => {
    window.clearTimeout(retry)
    const r = host.getBoundingClientRect()
    const w = Math.max(1, Math.round(r.width))
    const h = Math.max(1, Math.round(r.height))
    if (w !== state.width || h !== state.height) {
      state.frame = null
      state.width = w
      state.height = h
    }
    if (state.renderer && !state.renderer.resize(w, h) && attempt < 2) {
      retry = window.setTimeout(() => measure(attempt + 1), 1000 * (attempt + 1))
    }
  }
  measure()
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => measure()).observe(host)
  } else {
    window.addEventListener('resize', () => measure())
  }
}

/* ------------------------------------------------------------------ */
/* Dev-панель и настройки                                              */
/* ------------------------------------------------------------------ */

function createDevPanel(state: App, host: HTMLElement, openSettings: () => void): DevPanel {
  state.settingsPanel = new SettingsPanel(
    requireElement('settings'),
    state.adapter,
    state.configuredSettings,
    (saved) => {
      state.configuredSettings = { ...saved }
      state.devState.frozen = false
      state.devState.frozenTime = 0
      state.devState.ignoreScenarioOverrides = false
      useConfiguredSource(state)
    },
  )

  const panel = new DevPanel(host, state.devState, {
    onScenarioChange(id) {
      if (id) selectScenario(state, id)
      else backToLive(state)
    },
    onToggleFree() {
      if (state.devState.frozen && state.devState.frozenTime === 0) {
        state.devState.frozenTime = sceneTime(state)
      }
      state.adapter.log(`time frozen=${String(state.devState.frozen)}`, 'debug')
    },
    onToggleAutoCycle() {
      state.lastCycleSwitch = performance.now() - state.pausedMs
      state.adapter.log(`auto-cycle=${String(state.devState.autoCycle)}`, 'debug')
    },
    onForceLightning() {
      state.renderer?.lightning.strike((performance.now() - state.pausedMs - state.startTime) / 1000)
    },
    onReset() {
      state.devState.paramOverrides = {}
      state.devState.derivedOverrides = {}
      state.devState.tuningOverrides = {}
      state.devState.frozen = false
      state.devState.autoCycle = false
      state.renderer?.resetQuality()
    },
    onSettingsOpen: openSettings,
  })

  panel.setVisible(state.devState.enabled)
  bindDevHotkey(panel)
  return panel
}

/* ------------------------------------------------------------------ */
/* Утилиты                                                             */
/* ------------------------------------------------------------------ */

function requireElement<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id)
  if (!el) throw new Error(`Не найден элемент #${id}`)
  return el as T
}

function showFatal(message: string): void {
  const ui = document.getElementById('ui')
  if (!ui) return
  const box = document.createElement('div')
  box.style.cssText =
    'position:absolute;inset:16px;padding:12px;border-radius:12px;' +
    'background:rgba(70,16,16,0.92);color:#ffd9d9;font:12px/1.45 system-ui,sans-serif;' +
    'white-space:pre-wrap;overflow:auto;z-index:50'
  box.textContent = `Weather Scene не запустился:\n\n${message}`
  ui.appendChild(box)
}

void main().catch((err: unknown) => {
  const msg = err instanceof Error ? (err.stack ?? err.message) : String(err)
  rawLog(`FATAL during boot: ${msg}`)
  // Пишем и в лог Rainmeter, и на экран: лог читается с диска и переживает
  // закрытие окна, а экранное сообщение видно сразу.
  fatalAdapter?.log(`FATAL during boot: ${msg}`, 'error')
  showFatal(msg)
  if (typeof console !== 'undefined') console.error('[weather-scene] fatal', err)
})

export { app }
