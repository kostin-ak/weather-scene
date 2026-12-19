import { t, translate } from '../i18n.ts'
import type { SceneParams } from '../data/types.ts'
import type { SceneFrame } from '../data/derive.ts'
import type { Tuning } from '../scene/tuning.ts'
import { TUNING } from '../scene/tuning.ts'
import { allScenarios } from '../data/providers/mock.ts'
import './devpanel.css'

/**
 * Dev-панель: скраббер всех параметров сцены.
 *
 * Это самый важный инструмент в проекте, а не «отладочная мелочь».
 * Процедурную сцену невозможно тюнить, наблюдая её на реальных данных:
 * чтобы настроить порог инея, нужно выставить −14 °C и влажность 88%, а не
 * ждать зимы. Панель даёт прямой доступ к каждому параметру, и состояние
 * адресуется URL-ом — то есть любой кадр воспроизводится ссылкой.
 *
 * Открывается: Ctrl+Shift+W или ?dev=1.
 */

export interface DevState {
  enabled: boolean
  /** Время погоды заморожено (анимация при этом идёт). */
  frozen: boolean
  frozenTime: number
  seed: number
  autoCycle: boolean
  cycleSeconds: number
  scenario: string
  paramOverrides: Partial<SceneParams>
  derivedOverrides: Partial<SceneFrame>
  tuningOverrides: Partial<Tuning>
  /**
   * Не применять переопределения самого сценария (солнце, луна).
   *
   * Включается при сдвиге времени горячими клавишами: сценарии фиксируют
   * высоту солнца ради воспроизводимости, и без этого флага перевод часов не
   * менял бы небо — а именно за этим он и нужен.
   */
  ignoreScenarioOverrides: boolean
}

interface SliderDef {
  key: string
  label: string
  min: number
  max: number
  step: number
}

/**
 * Слайдеры по SceneParams — то, что обычно приходит из погоды.
 * Переопределение здесь отрывает параметр от данных: сцену можно крутить,
 * оставив источник как есть.
 */
const PARAM_SLIDERS: readonly SliderDef[] = [
  { key: 'solarElevation', label: 'солнце выс.', min: -25, max: 75, step: 0.25 },
  { key: 'solarAzimuth', label: 'солнце азим.', min: 0, max: 360, step: 1 },
  { key: 'moonElevation', label: 'луна выс.', min: -30, max: 80, step: 0.5 },
  { key: 'moonAzimuth', label: 'луна азим.', min: 0, max: 360, step: 1 },
  { key: 'moonPhase', label: 'фаза луны', min: 0, max: 1, step: 0.005 },
  { key: 'moonIllum', label: 'свет луны', min: 0, max: 1, step: 0.01 },
  { key: 'daylight', label: 'день', min: 0, max: 1, step: 0.01 },
  { key: 'cloudLow', label: 'обл. нижн.', min: 0, max: 1, step: 0.01 },
  { key: 'cloudMid', label: 'обл. средн.', min: 0, max: 1, step: 0.01 },
  { key: 'cloudHigh', label: 'обл. верхн.', min: 0, max: 1, step: 0.01 },
  { key: 'cloudTotal', label: 'обл. всего', min: 0, max: 1, step: 0.01 },
  { key: 'precipNorm', label: 'осадки', min: 0, max: 1, step: 0.005 },
  { key: 'snowMix', label: 'доля снега', min: 0, max: 1, step: 0.01 },
  { key: 'windNorm', label: 'ветер', min: 0, max: 1, step: 0.005 },
  { key: 'gustNorm', label: 'порывы', min: 0, max: 1, step: 0.005 },
  { key: 'windDirDeg', label: 'напр. ветра', min: 0, max: 360, step: 1 },
  { key: 'fogNorm', label: 'дымка', min: 0, max: 1, step: 0.01 },
  { key: 'tempNorm', label: 'темп. норм.', min: 0, max: 1, step: 0.005 },
  { key: 'coldFactor', label: 'мороз', min: 0, max: 1, step: 0.01 },
  { key: 'heatFactor', label: 'жара', min: 0, max: 1, step: 0.01 },
  { key: 'condensation', label: 'конденсат', min: 0, max: 1, step: 0.01 },
  { key: 'stormNorm', label: 'гроза', min: 0, max: 1, step: 0.01 },
  { key: 'sunStrength', label: 'яркость солн.', min: 0, max: 1, step: 0.01 },
  { key: 'humidity', label: 'влажность', min: 0, max: 1, step: 0.01 },
  { key: 'localHours', label: 'местное вр.', min: 0, max: 24, step: 0.05 },
]

/**
 * Слайдеры по производным величинам кадра.
 * Нужны отдельно от параметров: frostAmount и dropletDensity — это функции
 * нескольких параметров, и чтобы настроить именно стекло, удобнее двигать
 * результат, а не подбирать комбинацию входов.
 */
const DERIVED_SLIDERS: readonly SliderDef[] = [
  { key: 'frostAmount', label: 'иней', min: 0, max: 1, step: 0.01 },
  { key: 'glassWetness', label: 'мокрота стекла', min: 0, max: 1, step: 0.01 },
  { key: 'dropletDensity', label: 'плотность капель', min: 0, max: 1, step: 0.01 },
  // Подпись обязана отличаться от tuning-ползунка с тем же именем: это разные
  // пространства переопределения (d_ против t_) и разные смыслы. С одинаковой
  // подписью панель показывала два ползунка «скорость капель» с разными
  // пределами (0..2 и 0..3), и было невозможно понять, какой за что отвечает.
  { key: 'dropletSpeed', label: 'скорость капель: значение', min: 0, max: 2, step: 0.01 },
  { key: 'condensationFilm', label: 'плёнка', min: 0, max: 1, step: 0.01 },
  { key: 'starVisibility', label: 'звёзды', min: 0, max: 1, step: 0.01 },
  { key: 'sunDiffusion', label: 'диффузия солнца', min: 0, max: 1, step: 0.01 },
  { key: 'bloomStrength', label: 'bloom (кадр)', min: 0, max: 2, step: 0.01 },
  { key: 'shimmerStrength', label: 'марево', min: 0, max: 1, step: 0.01 },
  { key: 'vignette', label: 'виньетка', min: 0, max: 0.6, step: 0.005 },
  { key: 'lightningRate', label: 'молний/мин', min: 0, max: 12, step: 0.1 },
  { key: 'horizonY', label: 'горизонт', min: 0.35, max: 0.95, step: 0.005 },
  { key: 'particleCount', label: 'частиц', min: 0, max: 2400, step: 10 },
  { key: 'particleSpeed', label: 'скорость частиц', min: 0, max: 3, step: 0.01 },
  { key: 'particleLength', label: 'длина штриха', min: 0, max: 0.3, step: 0.002 },
  { key: 'particleAngle', label: 'угол сноса', min: -1.2, max: 1.2, step: 0.01 },
  { key: 'splashRate', label: 'брызги', min: 0, max: 1, step: 0.01 },
  { key: 'gradeStrength', label: 'сила грейда', min: 0, max: 1, step: 0.01 },
]

const TUNING_SLIDERS: readonly SliderDef[] = [
  { key: 'refraction', label: 'рефракция', min: 0, max: 0.25, step: 0.001 },
  { key: 'specular', label: 'блик', min: 0, max: 3, step: 0.01 },
  { key: 'bloomThreshold', label: 'bloom порог', min: 0, max: 1.6, step: 0.01 },
  { key: 'bloomStrength', label: 'bloom сила', min: 0, max: 3, step: 0.01 },
  { key: 'exposure', label: 'экспозиция', min: 0.4, max: 2, step: 0.01 },
  { key: 'grain', label: 'зерно', min: 0, max: 0.06, step: 0.001 },
  { key: 'cornerRadius', label: 'скругление', min: 0, max: 60, step: 1 },
  { key: 'sway', label: 'раскачка', min: 0, max: 4, step: 0.05 },
  { key: 'dropletSpeed', label: 'скорость капель: множитель', min: 0, max: 3, step: 0.01 },
  { key: 'particleDensity', label: 'плотность частиц', min: 0, max: 2, step: 0.01 },
  { key: 'rainWidth', label: 'толщина дождя', min: 0.001, max: 0.03, step: 0.0005 },
  { key: 'snowSize', label: 'размер снега', min: 0.004, max: 0.05, step: 0.001 },
  { key: 'lightningGain', label: 'усиление молний', min: 0, max: 4, step: 0.05 },
  { key: 'lightPollution', label: 'засветка неба', min: 0, max: 1.2, step: 0.01 },
  { key: 'fpsCap', label: 'кап fps (0=нет)', min: 0, max: 60, step: 1 },
]

export function createDevState(): DevState {
  return {
    enabled: false,
    frozen: false,
    frozenTime: 0,
    seed: 20260101,
    autoCycle: false,
    cycleSeconds: 8,
    scenario: '',
    paramOverrides: {},
    derivedOverrides: {},
    tuningOverrides: {},
    ignoreScenarioOverrides: false,
  }
}

/**
 * Чтение состояния из URL.
 *
 * Приоритет query-параметров над всем остальным — это то, что делает кадр
 * воспроизводимым ссылкой. Формат:
 *   ?dev=1&scenario=blizzard&seed=42&fz=1&p_precipNorm=0.8&d_frostAmount=0.5&t_exposure=1.1
 */
export function readDevStateFromUrl(base: DevState): DevState {
  const q = new URLSearchParams(location.search)
  const s: DevState = {
    ...base,
    paramOverrides: { ...base.paramOverrides },
    derivedOverrides: { ...base.derivedOverrides },
    tuningOverrides: { ...base.tuningOverrides },
  }

  s.enabled = q.get('dev') === '1' || q.get('dev') === 'true'
  s.frozen = q.get('fz') === '1'
  s.autoCycle = q.get('ac') === '1'

  const scenario = q.get('scenario') ?? q.get('sc')
  if (scenario) s.scenario = scenario

  const seed = Number(q.get('seed'))
  if (q.has('seed') && Number.isFinite(seed)) s.seed = seed

  const cycle = Number(q.get('cycle'))
  if (Number.isFinite(cycle) && cycle > 0) s.cycleSeconds = cycle

  /*
   * Значения из URL зажимаются в те же границы, что и ползунки.
   *
   * `<input type="range">` клампит сам, поэтому при интерактивной настройке
   * проблема не возникает. Но ссылка вида ?seed=&scenario= — поддерживаемый
   * способ поделиться кадром, и вписать туда можно что угодно. Конкретный
   * разбор: ?t_fpsCap=0.001 попадает в throttle engine.ts как «интервал
   * < 999998 мс», render() начинает выходить по раннему возврату, и виджет
   * замирает примерно на 16.7 минуты — без единой ошибки в логе. Аналогично
   * ?t_exposure=1e30 и ?p_condensation=1e6 выходят за смысл параметра.
   */
  type SliderDef = (typeof PARAM_SLIDERS)[number]
  const clamped = (list: readonly SliderDef[], key: string, v: number): number => {
    const d = list.find((x) => x.key === key)
    if (!d) return v
    return Math.min(d.max, Math.max(d.min, v))
  }

  for (const [rawKey, rawVal] of q.entries()) {
    const v = Number(rawVal)
    if (!Number.isFinite(v)) continue
    if (rawKey.startsWith('p_')) {
      const k = rawKey.slice(2)
      if (PARAM_SLIDERS.some((d) => d.key === k)) {
        ;(s.paramOverrides as Record<string, number>)[k] = clamped(PARAM_SLIDERS, k, v)
      }
    } else if (rawKey.startsWith('d_')) {
      const k = rawKey.slice(2)
      if (DERIVED_SLIDERS.some((d) => d.key === k)) {
        ;(s.derivedOverrides as Record<string, number>)[k] = clamped(DERIVED_SLIDERS, k, v)
      }
    } else if (rawKey.startsWith('t_')) {
      const k = rawKey.slice(2)
      if (TUNING_SLIDERS.some((d) => d.key === k)) {
        ;(s.tuningOverrides as Record<string, number>)[k] = clamped(TUNING_SLIDERS, k, v)
      }
    }
  }
  return s
}

/**
 * Переопределения ПАРАМЕТРОВ: применяются к SceneParams ДО buildSceneFrame.
 *
 * Порядок принципиален. `daylight`, `starVisibility`, `horizonY`, `night`
 * и прочие производные величины вычисляются из параметров внутри
 * buildSceneFrame. Если подменять solarElevation уже в готовом кадре, сцена
 * станет внутренне противоречивой: солнце над горизонтом, но night=1, звёзды
 * видны и облака подсвечены как ночью.
 *
 * @param extra переопределения сценария (из MockProvider.currentOverrides)
 */
export function applyParamOverrides(
  params: SceneParams,
  extra: Partial<SceneParams> | undefined,
  s: DevState,
): void {
  if (extra) Object.assign(params, extra)
  for (const [k, v] of Object.entries(s.paramOverrides)) {
    if (typeof v === 'number' && k in params) {
      ;(params as unknown as Record<string, number>)[k] = v
    }
  }
}

/**
 * Переопределения ПРОИЗВОДНЫХ величин кадра: применяются ПОСЛЕ buildSceneFrame.
 *
 * Здесь порядок обратный намеренно: это «последнее слово» поверх расчёта,
 * чтобы можно было настраивать, например, плотность капель на стекле, не
 * подбирая комбинацию температуры, влажности и осадков.
 */
export function applyFrameOverrides(frame: SceneFrame, s: DevState): void {
  for (const [k, v] of Object.entries(s.derivedOverrides)) {
    if (typeof v === 'number' && k in frame) {
      ;(frame as unknown as Record<string, number>)[k] = v
    }
  }
  Object.assign(TUNING, s.tuningOverrides)
}

/** Сериализация состояния в query-строку для поля «ссылка на кадр». */
export function devStateToQuery(s: DevState): string {
  const q = new URLSearchParams()
  q.set('dev', '1')
  if (s.scenario) q.set('scenario', s.scenario)
  q.set('seed', String(s.seed))
  if (s.frozen) q.set('fz', '1')
  if (s.autoCycle) {
    q.set('ac', '1')
    q.set('cycle', String(s.cycleSeconds))
  }
  for (const [k, v] of Object.entries(s.paramOverrides)) q.set(`p_${k}`, String(v))
  for (const [k, v] of Object.entries(s.derivedOverrides)) q.set(`d_${k}`, String(v))
  for (const [k, v] of Object.entries(s.tuningOverrides)) q.set(`t_${k}`, String(v))
  return q.toString()
}

export interface DevPanelHooks {
  onScenarioChange(id: string): void
  onToggleFree(): void
  onToggleAutoCycle(): void
  onForceLightning(): void
  onReset(): void
  onSettingsOpen(): void
}

interface Stats {
  fps: number
  frameMs: number
  qualityLevel: number
  internalScale: number
  particles: number
  octaves: number
  floatBuffers: boolean
  renderer: string
  backingWidth: number
  backingHeight: number
}

export class DevPanel {
  private root: HTMLElement
  private body: HTMLElement
  private statsEl: HTMLElement
  private urlEl: HTMLInputElement
  private rows = new Map<string, { input: HTMLInputElement; out: HTMLElement; row: HTMLElement }>()
  private activeTab: 'params' | 'derived' | 'tuning' = 'params'

  constructor(
    container: HTMLElement,
    private state: DevState,
    private hooks: DevPanelHooks,
  ) {
    this.root = document.createElement('div')
    this.root.className = 'dp'
    this.root.style.display = 'none'
    this.root.innerHTML = `
      <div class="dp-head">
        <span>Dev</span>
        <span class="dp-spacer"></span>
        <button class="dp-btn" data-act="settings">${t('settings', 'настройки')}</button>
        <button class="dp-btn" data-act="close">✕</button>
      </div>
      <div class="dp-tabs">
        <button class="dp-tab is-active" data-tab="params">${t('controls', 'параметры')}</button>
        <button class="dp-tab" data-tab="derived">${t('frame', 'кадр')}</button>
        <button class="dp-tab" data-tab="tuning">${t('render', 'рендер')}</button>
      </div>
      <div class="dp-body"></div>
      <div class="dp-stats"></div>
      <div class="dp-url"><input type="text" readonly spellcheck="false"></div>
    `
    container.appendChild(this.root)

    this.body = this.root.querySelector('.dp-body')!
    this.statsEl = this.root.querySelector('.dp-stats')!
    this.urlEl = this.root.querySelector('.dp-url input')!

    this.root.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act
      if (!act) return
      if (act === 'close') this.setVisible(false)
      if (act === 'settings') this.hooks.onSettingsOpen()
    })

    this.root.querySelectorAll<HTMLElement>('.dp-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.activeTab = tab.dataset.tab as typeof this.activeTab
        this.root.querySelectorAll('.dp-tab').forEach((t) => t.classList.toggle('is-active', t === tab))
        this.build()
      })
    })

    this.urlEl.addEventListener('click', () => this.urlEl.select())

    this.build()
  }

  setVisible(v: boolean): void {
    if (!v && this.state.enabled) {
      const current = new URL(location.href)
      current.searchParams.delete('dev')
      try { history.replaceState(null, '', current) } catch { /* Restricted WebView. */ }
    }
    this.state.enabled = v
    this.root.style.display = v ? 'flex' : 'none'
  }

  toggle(): void {
    this.setVisible(!this.state.enabled)
  }

  private build(): void {
    this.body.textContent = ''
    this.rows.clear()

    if (this.activeTab === 'params') this.buildParamsTab()
    else if (this.activeTab === 'derived')
      this.buildSliders(DERIVED_SLIDERS, this.state.derivedOverrides as unknown as Record<string, unknown>, 'd')
    else this.buildSliders(TUNING_SLIDERS, this.state.tuningOverrides as unknown as Record<string, unknown>, 't')

    this.syncUrl()
  }

  private buildParamsTab(): void {
    // Выбор сценария и режимы — только на первой вкладке.
    const scenarios = allScenarios()
    const sel = document.createElement('select')
    sel.className = 'dp-select'
    const placeholder = document.createElement('option')
    placeholder.value = ''
    placeholder.textContent = t('Provider data', '— данные из провайдера —')
    sel.appendChild(placeholder)
    for (const s of scenarios) {
      const o = document.createElement('option')
      o.value = s.id
      o.textContent = translate(s.label ?? s.id)
      sel.appendChild(o)
    }
    sel.value = this.state.scenario
    sel.addEventListener('change', () => {
      this.state.scenario = sel.value
      this.hooks.onScenarioChange(sel.value)
      this.syncUrl()
    })
    this.body.appendChild(sel)

    const btns = document.createElement('div')
    btns.className = 'dp-buttons'
    btns.appendChild(this.button(t('time', 'время'), () => {
      this.state.frozen = !this.state.frozen
      this.hooks.onToggleFree()
      this.markButtonState(btns)
      this.syncUrl()
    }, this.state.frozen))
    btns.appendChild(this.button('auto-cycle', () => {
      this.state.autoCycle = !this.state.autoCycle
      this.hooks.onToggleAutoCycle()
      this.markButtonState(btns)
      this.syncUrl()
    }, this.state.autoCycle))
    btns.appendChild(this.button(t('lightning', 'молния'), () => this.hooks.onForceLightning(), false))
    btns.appendChild(this.button(t('reset', 'сброс'), () => {
      this.hooks.onReset()
      this.build()
    }, false))
    this.body.appendChild(btns)

    const sep = document.createElement('div')
    sep.className = 'dp-sep'
    this.body.appendChild(sep)

    this.buildSliders(PARAM_SLIDERS, this.state.paramOverrides as unknown as Record<string, unknown>, 'p')
  }

  private markButtonState(container: HTMLElement): void {
    const [freeze, cycle] = Array.from(container.querySelectorAll<HTMLButtonElement>('.dp-btn'))
    if (freeze) freeze.classList.toggle('is-on', this.state.frozen)
    if (cycle) cycle.classList.toggle('is-on', this.state.autoCycle)
  }

  private button(label: string, onClick: () => void, on: boolean): HTMLButtonElement {
    const b = document.createElement('button')
    b.className = 'dp-btn' + (on ? ' is-on' : '')
    b.textContent = label
    b.addEventListener('click', onClick)
    return b
  }

  /**
   * @param overrides хранилище переопределений. Тип ослаблен до
   *   Record<string, unknown>, потому что Partial<SceneParams> и
   *   Partial<SceneFrame> — интерфейсы без индексной сигнатуры, и TS не даёт
   *   привести их к Record неявно. Значения всё равно только числовые.
   */
  private buildSliders(
    defs: readonly SliderDef[],
    overrides: Record<string, unknown>,
    prefix: 'p' | 'd' | 't',
  ): void {
    const title = document.createElement('div')
    title.className = 'dp-title'
    title.textContent =
      prefix === 'p' ? t('Scene parameters', 'Параметры сцены') : prefix === 'd' ? t('Frame values', 'Производные кадра') : t('Rendering', 'Настройки рендера')
    this.body.appendChild(title)

    for (const d of defs) {
      const row = document.createElement('div')
      row.className = 'dp-row'
      row.innerHTML =
        `<label for="dp-${prefix}-${d.key}">${t(d.key.replace(/([A-Z])/g, ' $1').toLowerCase(), d.label)}</label>` +
        `<input type="range" id="dp-${prefix}-${d.key}" min="${d.min}" max="${d.max}" step="${d.step}">` +
        `<output></output>`
      this.body.appendChild(row)

      const input = row.querySelector('input')!
      const out = row.querySelector('output')!
      this.rows.set(`${prefix}_${d.key}`, { input, out, row })

      const raw = overrides[d.key]
      const current = typeof raw === 'number' ? raw : undefined
      input.value = String(current ?? this.liveValue(prefix, d.key))
      out.textContent = Number(input.value).toFixed(d.step < 0.01 ? 3 : d.step < 1 ? 2 : 0)
      row.classList.toggle('is-over', current !== undefined)

      input.addEventListener('input', () => {
        const v = Number(input.value)
        out.textContent = v.toFixed(d.step < 0.01 ? 3 : d.step < 1 ? 2 : 0)
        overrides[d.key] = v
        row.classList.add('is-over')
        if (prefix === 't') Object.assign(TUNING, this.state.tuningOverrides)
        this.syncUrl()
      })

      // Двойной клик по слайдеру снимает переопределение и возвращает
      // параметр под управление данных.
      input.addEventListener('dblclick', () => {
        delete overrides[d.key]
        row.classList.remove('is-over')
        input.value = String(this.liveValue(prefix, d.key))
        out.textContent = Number(input.value).toFixed(d.step < 0.01 ? 3 : d.step < 1 ? 2 : 0)
        if (prefix === 't') Object.assign(TUNING, this.state.tuningOverrides)
        this.syncUrl()
      })
    }
  }

  /** Текущее «живое» значение параметра, чтобы слайдер стартовал не с нуля. */
  private liveValue(prefix: 'p' | 'd' | 't', key: string): number {
    if (prefix === 't') return (TUNING as unknown as Record<string, number>)[key] ?? 0
    return this.snapshotValue(prefix, key)
  }

  private snapshotValue(prefix: 'p' | 'd', key: string): number {
    const f = this.lastFrame
    if (!f) return 0
    const src = prefix === 'p' ? f.params : f
    return (src as unknown as Record<string, number>)[key] ?? 0
  }

  private lastFrame: SceneFrame | null = null

  /**
   * Обновление HUD и подтягивание «живых» значений в непереопределённые
   * слайдеры. Вызывается каждый кадр, но DOM трогает только при изменении.
   */
  tick(frame: SceneFrame | null, stats: Stats): void {
    this.lastFrame = frame

    if (this.statsEl.childElementCount === 0) {
      this.statsEl.innerHTML =
        '<span>fps <b class="s-fps"></b></span>' +
        t('<span>frame <b class="s-ms"></b> ms</span>', '<span>кадр <b class="s-ms"></b> мс</span>') +
        t('<span>quality <b class="s-q"></b></span>', '<span>качество <b class="s-q"></b></span>') +
        t('<span>scale <b class="s-scale"></b></span>', '<span>масштаб <b class="s-scale"></b></span>') +
        t('<span>particles <b class="s-p"></b></span>', '<span>частиц <b class="s-p"></b></span>') +
        t('<span>octaves <b class="s-o"></b></span>', '<span>октав <b class="s-o"></b></span>') +
        '<span class="s-r" style="grid-column:1/-1"></span>'
    }
    set(this.statsEl, '.s-fps', String(stats.fps))
    set(this.statsEl, '.s-ms', stats.frameMs.toFixed(1))
    set(this.statsEl, '.s-q', `L${stats.qualityLevel}`)
    set(this.statsEl, '.s-scale', stats.internalScale.toFixed(2))
    set(this.statsEl, '.s-p', String(stats.particles))
    set(this.statsEl, '.s-o', String(stats.octaves))
    set(
      this.statsEl,
      '.s-r',
      `${stats.backingWidth}×${stats.backingHeight} · ${stats.floatBuffers ? 'RGBA16F' : 'RGBA8'} · ${stats.renderer}`,
    )

    // Подтягиваем живые значения только для непереопределённых слайдеров:
    // трогать переопределённые значит сбивать то, что пользователь выставил.
    if (this.state.enabled) {
      const prefix = this.activeTab === 'params' ? 'p' : this.activeTab === 'derived' ? 'd' : 't'
      const overrides = (
        prefix === 'p'
          ? this.state.paramOverrides
          : prefix === 'd'
            ? this.state.derivedOverrides
            : this.state.tuningOverrides
      ) as unknown as Record<string, unknown>
      const defs =
        prefix === 'p' ? PARAM_SLIDERS : prefix === 'd' ? DERIVED_SLIDERS : TUNING_SLIDERS
      for (const d of defs) {
        if (overrides[d.key] !== undefined) continue
        const r = this.rows.get(`${prefix}_${d.key}`)
        if (!r) continue
        const v = this.liveValue(prefix, d.key)
        if (Math.abs(Number(r.input.value) - v) > d.step * 0.5) {
          r.input.value = String(v)
          r.out.textContent = v.toFixed(d.step < 0.01 ? 3 : d.step < 1 ? 2 : 0)
        }
      }
    }
  }

  private syncUrl(): void {
    const qs = devStateToQuery(this.state)
    const url = `${location.pathname}?${qs}`
    if (this.urlEl.value !== url) this.urlEl.value = url
    if (!this.state.enabled) return
    // history.replaceState, а не push: иначе каждое движение слайдера
    // добавляло бы запись в историю и «назад» перестал бы работать.
    try {
      history.replaceState(null, '', url)
    } catch {
      // В некоторых контекстах (file://, ограниченный WebView) может бросать.
    }
  }
}

function set(parent: HTMLElement, selector: string, text: string): void {
  const el = parent.querySelector(selector)
  if (el && el.textContent !== text) el.textContent = text
}

/** Хоткей открытия панели. */
export function bindDevHotkey(panel: DevPanel): void {
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && (e.key === 'W' || e.key === 'w' || e.code === 'KeyW')) {
      e.preventDefault()
      panel.toggle()
    }
  })
}
