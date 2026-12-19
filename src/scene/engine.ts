import type { SceneFrame } from '../data/derive.ts'
import { CloudLattice } from './lattice.ts'
import { Backdrop } from './backdrop.ts'
import type { Wind } from './wind.ts'
import { clamp, clamp01, gustNoise, lerp, srgbToLinear, toLinearRgb, type Rgb } from '../core/math.ts'
import {
  createFbo,
  createFullscreenTri,
  createInstancedQuads,
  deleteFbo,
  drawFullscreenTri,
  drawInstancedQuads,
  Program,
  type Fbo,
  type FullscreenTri,
  type InstancedQuads,
} from './gl.ts'
import * as S from './shaders.ts'
import { LightningSim } from './lightning.ts'
import { cameraAzimuthFor, MOON_RADIUS, projectBody, SUN_RADIUS } from './projection.ts'
import { PARTICLE_COLORS, TUNING } from './tuning.ts'

/**
 * Рендерер сцены: WebGL2, семь проходов.
 *
 * Порядок проходов принципиален:
 *   1. sky       → sceneFbo, без блендинга (непрозрачная основа)
 *   2. clouds    → sceneFbo, premultiplied alpha
 *   3. horizon   → sceneFbo
 *   4. bolt      → sceneFbo (разряд перед облаками, позади дождя)
 *   5. droplets  → dropletFbo (карта высот капель, half-res)
 *   6. bloom     → bright + blurH + blurV, quarter-res
 *   7. glass     → канвас: рефракция по карте капель, грейд, тонмаппинг,
 *                  sRGB, маска скруглённой карточки
 *
 *   8. particles → канвас, ближние осадки
 *
 * Разрешения намеренно разные: дорогие проходы (1-5) считаются в sceneFbo
 * уменьшенного размера, а дешёвый финальный (8) — в полном backing store
 * канваса. Так upscale бесплатный, а край карточки и зерно остаются резкими.
 */

export interface RenderInput {
  wind: Wind
  angleOverride?: number | undefined
  frame: SceneFrame
  /** Время анимации в секундах. Не связано с погодным временем. */
  time: number
  width: number
  height: number
  latitude: number
  weatherCode: number
  ice: number
  seed: number
}

export interface RenderStats {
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

/** Результат объективной проверки отрисовки, см. SceneRenderer.probe(). */
export interface ProbeResult {
  ok: boolean
  reason: string
  samples: number
  meanLuma?: number
  maxLuma?: number
  nonBlackFraction?: number
  bottomLuma?: number
  topLuma?: number
  width?: number
  height?: number
  qualityLevel?: number
  /**
   * Последняя неудача выделения FBO, если была. Рендерер не имеет канала
   * логирования наружу, поэтому состояние уезжает через probe — иначе
   * graceful degradation превратился бы в молчаливую потерю разрешения.
   */
  allocError?: string | null
}

interface QualityLevel {
  internalScale: number
  octaves: number
  particleBudget: number
  bloom: boolean
  fpsCap: number
}

/**
 * Лестница автодеградации.
 *
 * Ступени идут от полного качества к «работает хоть как-то». Смысл не в том,
 * чтобы спасти слабую машину, а в том, чтобы виджет никогда не начал тормозить систему: он
 * работает постоянно, часами, и незаметная просадка на ноутбуке от батареи
 * важнее максимального качества.
 */
/**
 * Минимальный интервал между сменами ступени качества, мс.
 *
 * Каждая смена уничтожает и пересоздаёт четыре FBO, а также меняет внутреннее
 * разрешение, что видно как пульсация чёткости. Кулдаун ограничивает частоту
 * этих событий даже в том случае, если условие спуска начнёт колебаться по
 * какой-то другой причине.
 */
const QUALITY_COOLDOWN_MS = 30000

const QUALITY_LEVELS: readonly QualityLevel[] = [
  { internalScale: 1.0, octaves: 5, particleBudget: 1.0, bloom: true, fpsCap: 0 },
  { internalScale: 0.75, octaves: 4, particleBudget: 0.6, bloom: true, fpsCap: 0 },
  { internalScale: 0.55, octaves: 3, particleBudget: 0.35, bloom: true, fpsCap: 0 },
  { internalScale: 0.45, octaves: 2, particleBudget: 0.2, bloom: false, fpsCap: 30 },
]

// Область за непрозрачной панелью исключаем из всех проходов и замеров.
const HIDDEN_FRACTION = 0.38
// .w-veil непрозрачна с 54% высоты. Оставляем 1% запаса в финальном
// кадре. У промежуточных текстур больше запас для рефракции и bloom.
const OUTPUT_BOTTOM = 0.45
const MAX_PARTICLES = 2400
const DPR_CAP = 1.5

/** Параметры трёх облачных слоёв. */
const RAIN_COLOR = srgbArray(PARTICLE_COLORS.rain)
const SNOW_COLOR = srgbArray(PARTICLE_COLORS.snow)
const CLOUD_SCALE = [3.2, 5.6, 9.2]
const CLOUD_LIGHT = [.92, 1.02, 1.14]
const CLOUD_WARP = [1.85, 1.5, 1.05]

export class SceneRenderer {
  readonly gl: WebGL2RenderingContext
  readonly lightning = new LightningSim()

  private prog: {
    sky: Program
    lattice: Program
    clouds: Program
    horizon: Program
    particles: Program
    bolt: Program
    droplets: Program
    bright: Program
    blur: Program
    light: Program
    glass: Program
  }

  private tri: FullscreenTri
  private quads: InstancedQuads

  private readonly lattice = new CloudLattice()
  private readonly backdrop = new Backdrop()
  private sceneFbo: Fbo | null = null
  private dropletFbo: Fbo | null = null
  private bloomA: Fbo | null = null
  private bloomB: Fbo | null = null

  private cssWidth = 0
  private cssHeight = 0
  private backingW = 0
  private backingH = 0
  private sceneW = 0
  private sceneH = 0
  private dropW = 0
  private dropH = 0
  private bloomW = 0
  private bloomH = 0

  private floatOk = false
  private lightField: Fbo | null = null
  private lightFailed = false
  private lightKey?: { glass: object; x: number; y: number; refraction: number }
  private staticGlass: { texture: WebGLTexture; frost: number; film: number; seed: number } | null = null
  private qualityLevel = 0
  private reducedMotion = false

  private frameMsAccum = 0
  private frameCount = 0
  private fps = 0
  private lastFrameMs = 0
  private rainPhase = 0
  private snowPhase = 0
  private lastParticles = 0
  private rendererName = 'unknown'
  private lastRenderStart = 0
  private stableFrames = 0
  /** Момент последней смены ступени качества; ограничивает частоту realloc. */
  private lastQualityChangeAt = 0
  /** Последняя неудача выделения FBO; всплывает в probe(), а не теряется. */
  private allocError: string | null = null
  /** DPR последнего allocate(); смена DPR без смены размера требует realloc. */
  private lastDpr = 0

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      // premultiplied обязателен: glass.frag выдаёт premultiplied alpha,
      // и только так скруглённые углы композитятся на прозрачный рабочий стол
      // без тёмной каймы.
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      // Сцена анимируется постоянно, сохранение буфера не нужно;
      // его отключение позволяет драйверу не копировать кадр.
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
      desynchronized: false,
    })
    if (!gl) {
      throw new Error(
        'WebGL2 недоступен. Нужен WebView2 Runtime с поддержкой WebGL2 ' +
          '(в Rainmeter проверьте, что не включён программный рендеринг).',
      )
    }
    this.gl = gl

    // Рендеринг в RGBA16F требует расширения. Без него откатываемся на RGBA8:
    // картинка станет чуть грубее в пересветах (bloom будет обрезаться),
    // но виджет останется работоспособным.
    this.floatOk = gl.getExtension('EXT_color_buffer_float') !== null

    const dbg = gl.getExtension('WEBGL_debug_renderer_info')
    this.rendererName = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER))

    this.prog = {
      sky: new Program(gl, S.QUAD_VERT, S.SKY_FRAG, 'sky'),
      lattice: new Program(gl, S.QUAD_VERT, S.LATTICE_FRAG, 'lattice'),
      clouds: new Program(gl, S.QUAD_VERT, S.CLOUDS_FRAG, 'clouds'),
      horizon: new Program(gl, S.QUAD_VERT, S.HORIZON_FRAG, 'horizon'),
      particles: new Program(gl, S.PARTICLES_VERT, S.PARTICLES_FRAG, 'particles'),
      bolt: new Program(gl, S.QUAD_VERT, S.BOLT_FRAG, 'bolt'),
      droplets: new Program(gl, S.QUAD_VERT, S.DROPLETS_FRAG, 'droplets'),
      bright: new Program(gl, S.QUAD_VERT, S.BRIGHT_FRAG, 'bright'),
      blur: new Program(gl, S.QUAD_VERT, S.BLUR_FRAG, 'blur'),
      light: new Program(gl, S.QUAD_VERT, S.LIGHT_FRAG, 'light'),
      glass: new Program(gl, S.QUAD_VERT, S.GLASS_FRAG, 'glass'),
    }

    this.tri = createFullscreenTri(gl)
    this.quads = createInstancedQuads(gl, MAX_PARTICLES)
    this.lightning.setSeed(20260101)
  }

  setReducedMotion(v: boolean): void {
    this.reducedMotion = v
  }

  /** Принудительно сбросить лестницу качества (после смены сценария в dev-панели). */
  resetQuality(): void {
    this.qualityLevel = 0
    this.frameMsAccum = 0
    this.frameCount = 0
  }

  get stats(): RenderStats {
    const lvl = QUALITY_LEVELS[this.qualityLevel]!
    return {
      fps: this.fps,
      frameMs: this.lastFrameMs,
      qualityLevel: this.qualityLevel,
      internalScale: lvl.internalScale,
      particles: this.lastParticles,
      octaves: lvl.octaves,
      floatBuffers: this.floatOk,
      renderer: this.rendererName,
      backingWidth: this.backingW,
      backingHeight: this.backingH,
    }
  }

  /**
   * Пересоздать FBO под новый размер.
   *
   * Вызывается из ResizeObserver, то есть потенциально часто; поэтому сначала
   * сравниваем с текущими значениями и ничего не делаем, если размер не
   * изменился. Пересоздание FBO — это выделение видеопамяти, делать его на
   * каждый пиксель ресайза нельзя.
   */
  resize(cssWidth: number, cssHeight: number): void {
    const w = Math.max(1, Math.round(cssWidth))
    const h = Math.max(1, Math.round(cssHeight))
    /*
     * DPR проверяется наравне с CSS-размером.
     *
     * uCornerRadius перечитывает devicePixelRatio КАЖДЫЙ кадр, а backing store
     * и все FBO читают его только внутри allocate(). Смена DPR без смены
     * CSS-размера — перенос окна между мониторами разной плотности или смена
     * масштаба системы — рассогласовывала их: маска скругления переставала
     * совпадать с фактическими границами карточки.
     */
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP)
    if (w === this.cssWidth && h === this.cssHeight && dpr === this.lastDpr) return
    this.cssWidth = w
    this.cssHeight = h
    this.lastDpr = dpr
    this.allocate()
  }

  private allocate(): void {
    const gl = this.gl
    const lvl = QUALITY_LEVELS[this.qualityLevel]!
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP)

    this.backingW = Math.max(1, Math.round(this.cssWidth * dpr))
    this.backingH = Math.max(1, Math.round(this.cssHeight * dpr))
    this.sceneW = Math.max(1, Math.round(this.backingW * lvl.internalScale))
    this.sceneH = Math.max(1, Math.round(this.backingH * lvl.internalScale))
    this.dropW = Math.max(1, Math.round(this.sceneW * 0.6))
    this.dropH = Math.max(1, Math.round(this.sceneH * 0.6))
    this.bloomW = Math.max(1, Math.round(this.sceneW * 0.3))
    this.bloomH = Math.max(1, Math.round(this.sceneH * 0.3))

    const canvas = gl.canvas as HTMLCanvasElement
    if (canvas.width !== this.backingW || canvas.height !== this.backingH) {
      canvas.width = this.backingW
      canvas.height = this.backingH
    }

    const fmt = this.floatOk ? 'rgba16f' : 'rgba8'

    /*
     * Все четыре FBO создаются во временные переменные и фиксируются только
     * при полном успехе; прежние удаляются ПОСЛЕ этого.
     *
     * Раньше старые удалялись до пересоздания, и если createFbo бросал
     * (framebuffer incomplete, превышен MAX_TEXTURE_SIZE при большом окне и
     * высоком internalScale, кончилась видеопамять), поля продолжали указывать
     * на УЖЕ УДАЛЁННЫЕ объекты. Проверка на null в render() их не ловила:
     * bindFramebuffer с удалённым именем переключается на default framebuffer,
     * и проходы капель с bloom рисовали прямо в канвас под чужим viewport'ом,
     * а glass.frag семплировал дефолтную чёрную текстуру. Исключение при этом
     * уходило в window.onerror и писало в лог Rainmeter каждый кадр навсегда.
     *
     * Откат размеров обязателен: cssWidth/sceneW уже перезаписаны, и если
     * оставить их при старых FBO, состояние разойдётся с реально выделенными
     * буферами — render() будет выставлять viewport по одним числам, а
     * семплить текстуры других размеров.
     */
    const prev = {
      backingW: this.backingW,
      backingH: this.backingH,
      sceneW: this.sceneW,
      sceneH: this.sceneH,
      dropW: this.dropW,
      dropH: this.dropH,
      bloomW: this.bloomW,
      bloomH: this.bloomH,
      canvasW: (gl.canvas as HTMLCanvasElement).width,
      canvasH: (gl.canvas as HTMLCanvasElement).height,
    }
    const nextScene = createFbo(gl, this.sceneW, this.sceneH, fmt, this.floatOk)
    const nextDroplet = createFbo(gl, this.dropW, this.dropH, fmt, this.floatOk)
    const nextBloomA = createFbo(gl, this.bloomW, this.bloomH, fmt, this.floatOk)
    const nextBloomB = createFbo(gl, this.bloomW, this.bloomH, fmt, this.floatOk)

    if (!nextScene || !nextDroplet || !nextBloomA || !nextBloomB) {
      // Частичный успех: освобождаем созданное, откатываем размеры и
      // продолжаем на прежнем выделении. Виджет останется живым в чуть
      // меньшем разрешении вместо чёрного экрана с вечным логом.
      deleteFbo(gl, nextScene)
      deleteFbo(gl, nextDroplet)
      deleteFbo(gl, nextBloomA)
      deleteFbo(gl, nextBloomB)
      this.backingW = prev.backingW
      this.backingH = prev.backingH
      this.sceneW = prev.sceneW
      this.sceneH = prev.sceneH
      this.dropW = prev.dropW
      this.dropH = prev.dropH
      this.bloomW = prev.bloomW
      this.bloomH = prev.bloomH
      const c = gl.canvas as HTMLCanvasElement
      c.width = prev.canvasW
      c.height = prev.canvasH
      // Не логируем напрямую: у рендерера нет канала наружу, а молчаливое
      // восстановление — это ровно тот класс дефектов, который невозможно
      // диагностировать. Поле уезжает в probe(), который main.ts и так пишет
      // в лог Rainmeter.
      this.allocError = `FBO ${String(this.sceneW)}x${String(this.sceneH)} failed, kept ${String(prev.sceneW)}x${String(prev.sceneH)}`
      return
    }
    this.allocError = null

    this.backdrop.reset(gl)
    deleteFbo(gl, this.lightField)
    this.lightField = null
    this.lightFailed = false
    this.lightKey = undefined
    deleteFbo(gl, this.sceneFbo)
    deleteFbo(gl, this.dropletFbo)
    deleteFbo(gl, this.bloomA)
    deleteFbo(gl, this.bloomB)
    this.sceneFbo = nextScene
    this.dropletFbo = nextDroplet
    this.bloomA = nextBloomA
    this.bloomB = nextBloomB
  }

  /** Пересоздать FBO при смене ступени качества. */
  private applyQuality(): void {
    this.allocate()
  }

  private fpsCap(): number {
    const cap = TUNING.fpsCap > 0 ? TUNING.fpsCap : this.effectiveFpsCap()
    return this.reducedMotion ? Math.min(cap, 15) : cap
  }

  canRender(now = performance.now(), cap = this.fpsCap()): boolean {
    return now - this.lastRenderStart >= 1000 / cap - 1.5
  }

  render(input: RenderInput): void {
    const t0 = performance.now()
    const gl = this.gl

    // Ограничение частоты кадров. Проверяется до любой работы: пропущенный
    // кадр не должен стоить ничего, кроме этой проверки.
    const cap = this.fpsCap()
    if (!this.canRender(t0, cap)) return
    const interval = t0 - this.lastRenderStart
    this.lastRenderStart = t0

    /*
     * Ленивое выделение — но НЕ при нулевом размере.
     *
     * Раньше render() до первого resize() создавал четыре FBO 1×1 и оставлял
     * cssWidth нулевым: состояние расходилось с реально выделенными буферами.
     * В текущем main.ts недостижимо (observeSize вызывает measure() синхронно,
     * а getBoundingClientRect форсирует layout до старта rAF), но защита
     * дешевле расследования, если порядок инициализации когда-нибудь изменится.
     */
    if (this.cssWidth === 0 || this.cssHeight === 0) return
    if (this.sceneW === 0) this.allocate()
    const { sceneFbo, dropletFbo, bloomA, bloomB } = this
    if (!sceneFbo || !dropletFbo || !bloomA || !bloomB) return

    const { frame, time, latitude, weatherCode, wind } = input
    const seed = input.seed % 4096
    const p = frame.params
    const lvl = QUALITY_LEVELS[this.qualityLevel]!


    const night = clamp01(1 - p.daylight * 1.15)
    const camAz = cameraAzimuthFor(latitude)

    const sun = projectBody(p.solarElevation, p.solarAzimuth, camAz, frame.horizonY)
    const moon = projectBody(p.moonElevation, p.moonAzimuth, camAz, frame.horizonY)

    const skyTop = toLinearRgb(frame.sky.top)
    const skyHorizon = toLinearRgb(frame.sky.horizon)
    const sunTint = toLinearRgb(frame.sky.sunTint)
    const haze = toLinearRgb(frame.sky.haze)
    const ambient = toLinearRgb(frame.ambient)

    // Молния. Частота из stormNorm, усиление из TUNING, чтобы dev-панель
    // могла проверить эффект, не меняя данные.
    const lt = this.lightning.update(time, frame.lightningRate * TUNING.lightningGain)

    const gustExtra = wind.gust / 35
    const windNorm = clamp01(wind.speed / 25)

    // Раскачка камеры. Слабая, но именно она делает шторм «ощутимым».
    const swayAmp = this.reducedMotion ? 0 : TUNING.sway * 0.0035 * (windNorm * 0.6 + gustExtra * 0.8)
    const swayX = Math.sin(time * 1.7) * swayAmp + gustNoise(time * 1.3, seed + 5) * swayAmp
    const swayY = Math.cos(time * 2.3) * swayAmp * 0.55

    // Неподвижное небо и суша помещаются в одном атласе. При ледоставе туда попадает и лёд.
    const bottom = Math.floor(this.sceneH * HIDDEN_FRACTION)
    const cacheLayer = this.backdrop.prepare(gl, sceneFbo, bottom, frame, latitude, seed,
      TUNING.lightPollution, input.ice, lt.flash)
    gl.enable(gl.SCISSOR_TEST)
    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.CULL_FACE)
    const mist = weatherCode === 45 || weatherCode === 48
    const hasClouds = frame.cloudCoverage.some(c => c > .002)
    const lattice = this.floatOk && frame.horizonY >= .58 && this.sceneH >= 80 && (hasClouds || mist)
      ? this.lattice.update(gl, this.prog.lattice, this.tri, wind, seed * .013, this.sceneW / this.sceneH, mist)
      : undefined
    gl.viewport(0, 0, this.sceneW, this.sceneH)
    gl.bindFramebuffer(gl.FRAMEBUFFER, cacheLayer?.dirty ? cacheLayer.atlas.fb : sceneFbo.fb)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

    if (!cacheLayer || cacheLayer.dirty) {
      const skyStart = cacheLayer?.skyStart ?? Math.max(0, Math.floor(this.sceneH * frame.horizonY) - 1)
      gl.scissor(0, skyStart, this.sceneW, this.sceneH)
      const sky = this.prog.sky
      sky.use(gl)
      sky.f2(gl, 'uResolution', this.sceneW, this.sceneH)
      sky.v3arr(gl, 'uSkyTop', skyTop)
      sky.v3arr(gl, 'uSkyHorizon', skyHorizon)
      sky.v3arr(gl, 'uSunTint', sunTint)
      sky.v3arr(gl, 'uHaze', haze)
      sky.f1(gl, 'uHorizonY', frame.horizonY)
      sky.f2(gl, 'uSunPos', sun.x, sun.y)
      sky.f1(gl, 'uSunRadius', SUN_RADIUS)
      // Интенсивность диска: падает с облачностью и растёт с яркостью солнца.
      sky.f1(gl, 'uSunIntensity', clamp01(p.sunStrength * 1.4) * (1 - p.fogNorm*.95) * clamp01((p.solarElevation + 1) / 2) * (1 - frame.sunDiffusion * 0.75))
      sky.f1(gl, 'uHaloStrength', clamp01(p.sunStrength * 0.55) * clamp01((p.solarElevation + 4) / 4) * (1 - frame.sunDiffusion * 0.5))
      sky.f1(gl, 'uSunDiffusion', frame.sunDiffusion)
      sky.f2(gl, 'uMoonPos', moon.x, moon.y)
      sky.f1(gl, 'uMoonRadius', MOON_RADIUS)
      sky.f1(gl, 'uMoonPhase', p.moonPhase)
      sky.f1(gl, 'uMoonIllum', p.moonIllum)
      sky.f1(gl, 'uMoonVisible', moon.onScreen && p.moonElevation > 0 && p.solarElevation < -2 ? 1 : 0)
      sky.f1(gl, 'uStarVis', frame.starVisibility)
      sky.f1(gl, 'uTime', time)
      sky.f1(gl, 'uSeed', seed)
      sky.f1(gl, 'uLightning', lt.flash)
      sky.f1(gl, 'uNight', night)
      sky.f1(gl, 'uCloudTotal', p.cloudTotal)
      sky.f1(gl, 'uLightPollution', TUNING.lightPollution)
      drawFullscreenTri(gl, this.tri)
    }

    // Обычный путь: облака позади гор. В атласе рельеф уже содержит
    // альфа-канал, поэтому композит выполняет сам шейдер облаков.
    if (!cacheLayer) gl.enable(gl.BLEND)
    const drawTerrain = () => {
      const horizon = this.prog.horizon
      horizon.use(gl)
      horizon.f2(gl, 'uResolution', this.sceneW, this.sceneH)
      horizon.v3arr(gl, 'uHaze', haze)
      horizon.v3arr(gl, 'uAmbient', ambient)
      horizon.f1(gl, 'uHorizonY', frame.horizonY)
      horizon.f1(gl, 'uFog', p.fogNorm)
      horizon.f1(gl, 'uNight', night)
      horizon.f1(gl, 'uSeed', seed * 0.037 + 11.5)
      horizon.f1(gl, 'uLightning', lt.flash)
      horizon.f1(gl, 'uTime', time)
      horizon.f2(gl, 'uSunPos', sun.x, sun.y)
      horizon.f1(gl, 'uCloudTotal', p.cloudTotal)
      horizon.f1(gl, 'uCold', p.coldFactor)
      horizon.f1(gl, 'uLakeIce', input.ice)
      horizon.f4(gl, 'uLakeWind', wind.x, wind.depth, wind.dx, wind.dz)
      horizon.v3arr(gl, 'uSunTint', sunTint)
      drawFullscreenTri(gl, this.tri)
    }
    if (cacheLayer?.dirty) {
      gl.viewport(0, -bottom, this.sceneW, this.sceneH)
      const first = cacheLayer.waterEnd - bottom
      gl.scissor(0, first, this.sceneW, cacheLayer.rows - first)
      drawTerrain()
    }

    if (cacheLayer) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo.fb)
      gl.viewport(0, 0, this.sceneW, this.sceneH)
      gl.scissor(0, cacheLayer.waterEnd, this.sceneW, this.sceneH)
    }
    if (hasClouds) {
      const clouds = this.prog.clouds
      clouds.use(gl)
      clouds.f2(gl, 'uResolution', this.sceneW, this.sceneH)
      clouds.v3arr(gl, 'uSkyTop', skyTop)
      clouds.v3arr(gl, 'uSkyHorizon', skyHorizon)
      clouds.v3arr(gl, 'uSunTint', sunTint)
      clouds.v3arr(gl, 'uHaze', haze)
      clouds.v3arr(gl, 'uAmbient', ambient)
      clouds.f1(gl, 'uHorizonY', frame.horizonY)
      clouds.f2(gl, 'uSunPos', sun.x, sun.y)
      clouds.v3arr(gl, 'uCloudX', wind.cloudX)
      clouds.v3arr(gl, 'uCloudY', wind.cloudY)
      clouds.f1(gl, 'uSeed', seed * 0.013)
      clouds.f1(gl, 'uNight', night)
      clouds.f1(gl, 'uLightning', lt.flash)
      clouds.f1(gl, 'uFog', p.fogNorm)
      clouds.f1(gl, 'uOctaves', lvl.octaves)
      clouds.v3arr(gl, 'uCoverage', frame.cloudCoverage)
      clouds.v3arr(gl, 'uScale', CLOUD_SCALE)
      clouds.v3arr(gl, 'uBrightness', CLOUD_LIGHT)
      clouds.v3arr(gl, 'uWarp', CLOUD_WARP)
      clouds.f2(gl, 'uShear', wind.x / 25, -wind.depth / 25)
      this.lattice.bind(gl, clouds, lattice, dropletFbo.tex, 3)
      clouds.tex(gl, 'uBackdrop', cacheLayer?.atlas.tex ?? dropletFbo.tex, 6)
      clouds.f2(gl, 'uTerrainRange', cacheLayer ? bottom : 0, cacheLayer?.rows ?? 0)
      drawFullscreenTri(gl, this.tri)
    }
    gl.enable(gl.BLEND)
    gl.scissor(0, bottom, this.sceneW, this.sceneH)

    if (!cacheLayer) drawTerrain()
    else if (cacheLayer.waterEnd > bottom) {
      gl.scissor(0, bottom, this.sceneW, cacheLayer.waterEnd - bottom)
      drawTerrain()
      gl.scissor(0, bottom, this.sceneW, this.sceneH)
    }

    // Разряд — только когда есть вспышка.
    if (lt.active && lt.boltCount >= 2) {
      const bolt = this.prog.bolt
      bolt.use(gl)
      bolt.f2(gl, 'uResolution', this.sceneW, this.sceneH)
      bolt.v2arr(gl, 'uBolt[0]', lt.bolt.subarray(0, lt.boltCount * 2))
      bolt.i1(gl, 'uBoltCount', lt.boltCount)
      bolt.f1(gl, 'uFlash', lt.flash)
      // Ширина разряда слегка «дышит» от силы вспышки.
      bolt.f1(gl, 'uWidth', 0.0035 + lt.flash * 0.004)
      bolt.v3arr(gl, 'uBoltColor', srgbArray(PARTICLE_COLORS.bolt))
      drawFullscreenTri(gl, this.tri)
    }

    /* ============ 5. Поле капель ============ */
    gl.disable(gl.BLEND)
    // При отсутствии стекающих капель иней и роса не зависят от времени и ветра.
    const cache = this.staticGlass
    const dynamic = frame.dropletDensity > .001
    if (dynamic || !cache || cache.texture !== dropletFbo.tex || cache.seed !== seed ||
        cache.frost !== frame.frostAmount || cache.film !== frame.condensationFilm) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dropletFbo.fb)
      gl.viewport(0, 0, this.dropW, this.dropH)
      gl.scissor(0, Math.floor(this.dropH * HIDDEN_FRACTION), this.dropW, this.dropH)
      const drops = this.prog.droplets
      drops.use(gl)
      drops.f2(gl, 'uResolution', this.dropW, this.dropH)
      drops.f1(gl, 'uTime', time)
      drops.f1(gl, 'uSeed', seed * 0.017)
      drops.f1(gl, 'uDensity', clamp01(frame.dropletDensity))
      drops.f1(gl, 'uSpeed', clamp(frame.dropletSpeed * TUNING.dropletSpeed, 0.05, 4))
      // Ветер отклоняет только стекающие капли, а конденсат остаётся на стекле.
      drops.f2(gl, 'uWind', clamp(wind.x / 22, -1, 1), clamp(wind.depth / 22, -1, 1))
      drops.f1(gl, 'uCondensation', clamp01(frame.condensationFilm))
      drops.f1(gl, 'uFrost', clamp01(frame.frostAmount))
      drops.f1(gl, 'uFrostSeed', seed * 0.023 + 4.7)
      drawFullscreenTri(gl, this.tri)
      this.staticGlass = dynamic ? null : {
        texture: dropletFbo.tex, seed, frost: frame.frostAmount, film: frame.condensationFilm,
      }
    }

    // Направление на источник света для спекуляра: солнце, а ночью — луна.
    const lightBody = p.daylight > 0.05 ? sun : moon
    const ldx = lightBody.x - 0.5
    const ldy = lightBody.y - 0.5
    const ldLen = Math.max(1e-4, Math.hypot(ldx, ldy))
    // Во время дождя высота капель меняется каждый кадр. Для статичного
    // стекла сохраняем преломление и освещение в разрешении экрана.
    const lightX = ldx / ldLen
    const lightY = ldy / ldLen
    const sheet = this.staticGlass
    const useLight = sheet && sheet === cache && this.floatOk && !this.lightFailed && sheet.film > 0
    if (useLight && !this.lightField) {
      try {
        this.lightField = createFbo(gl, this.backingW, this.backingH, 'rgba32f', true, false)
      } catch {
        this.lightFailed = true
      }
    }
    const field = useLight ? this.lightField : null
    const key = this.lightKey
    if (field && (!key || key.glass !== sheet || key.x !== lightX || key.y !== lightY ||
        key.refraction !== TUNING.refraction)) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, field.fb)
      gl.viewport(0, 0, field.width, field.height)
      gl.scissor(0, Math.floor(field.height * OUTPUT_BOTTOM), field.width, field.height)
      const light = this.prog.light
      light.use(gl)
      light.tex(gl, 'uDroplets', dropletFbo.tex, 1)
      light.f2(gl, 'uResolution', field.width, field.height)
      light.f2(gl, 'uDropTexel', 1 / this.dropW, 1 / this.dropH)
      light.f2(gl, 'uSunDirScreen', lightX, lightY)
      light.f1(gl, 'uRefraction', TUNING.refraction)
      drawFullscreenTri(gl, this.tri)
      this.lightKey = { glass: sheet!, x: lightX, y: lightY, refraction: TUNING.refraction }
    }

    /* ============ 6. Bloom ============ */
    if (lvl.bloom) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomA.fb)
      gl.viewport(0, 0, this.bloomW, this.bloomH)
      gl.scissor(0, Math.floor(this.bloomH * HIDDEN_FRACTION), this.bloomW, this.bloomH)
      const bright = this.prog.bright
      bright.use(gl)
      bright.tex(gl, 'uScene', sceneFbo.tex, 0)
      bright.f1(gl, 'uThreshold', TUNING.bloomThreshold)
      bright.f1(gl, 'uSoftKnee', 0.5)
      drawFullscreenTri(gl, this.tri)

      const blur = this.prog.blur
      blur.use(gl)
      // Горизонталь: A → B
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomB.fb)
      blur.tex(gl, 'uTex', bloomA.tex, 2)
      blur.f2(gl, 'uDirection', 1 / this.bloomW, 0)
      drawFullscreenTri(gl, this.tri)
      // Вертикаль: B → A (в A остаётся итог)
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomA.fb)
      blur.tex(gl, 'uTex', bloomB.tex, 5)
      blur.f2(gl, 'uDirection', 0, 1 / this.bloomH)
      drawFullscreenTri(gl, this.tri)
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, bloomA.fb)
      gl.viewport(0, 0, this.bloomW, this.bloomH)
      gl.scissor(0, Math.floor(this.bloomH * HIDDEN_FRACTION), this.bloomW, this.bloomH)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }

    /* ============ 7. Финальный композит в канвас ============ */
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.backingW, this.backingH)
    gl.scissor(0, Math.floor(this.backingH * OUTPUT_BOTTOM), this.backingW, this.backingH)
    gl.disable(gl.BLEND)
    // glass.frag всегда записывает RGBA, включая прозрачные углы.
    // Очистка этого же прямоугольника перед полной записью избыточна.

    const glass = this.prog.glass
    glass.use(gl)
    glass.tex(gl, 'uScene', sceneFbo.tex, 0)
    glass.tex(gl, 'uDroplets', dropletFbo.tex, 1)
    glass.tex(gl, 'uBloom', bloomA.tex, 2)
    glass.f2(gl, 'uResolution', this.backingW, this.backingH)
    glass.f2(gl, 'uDropTexel', 1 / this.dropW, 1 / this.dropH)
    glass.f1(gl, 'uTime', time)
    glass.f1(gl, 'uSeed', seed)
    glass.f2(gl, 'uSway', swayX, swayY)

    glass.tex(gl, 'uLightField', field?.tex ?? dropletFbo.tex, 4)
    glass.f1(gl, 'uBaked', field ? 1 : sheet?.film === 0 ? -1 : 0)
    glass.f2(gl, 'uSunDirScreen', lightX, lightY)
    glass.f1(gl, 'uSunIntensity', clamp01(p.sunStrength))
    glass.v3arr(gl, 'uSunTint', sunTint)

    glass.f1(gl, 'uRefraction', TUNING.refraction)
    glass.f1(gl, 'uSpecular', TUNING.specular)
    glass.f1(gl, 'uBloomStrength', lvl.bloom ? TUNING.bloomStrength * frame.bloomStrength : 0)
    glass.f1(gl, 'uShimmer', frame.shimmerStrength)
    glass.v3arr(gl, 'uGradeTint', frame.gradeTint)
    glass.f1(gl, 'uGradeStrength', frame.gradeStrength)
    glass.f1(gl, 'uVignette', frame.vignette)
    glass.f1(gl, 'uExposure', TUNING.exposure)
    glass.f1(gl, 'uGrain', TUNING.grain)
    glass.v3arr(gl, 'uFogColor', haze)
    glass.f1(gl, 'uFog', p.fogNorm)
    const dust = weatherCode === 45 && p.humidity < .35
    if (dust || mist) glass.f2(gl, 'uFogTravel', wind.dx * .022, -wind.dz * .019)
    this.lattice.bind(gl, glass, lattice, dropletFbo.tex, 3)
    glass.f1(gl, 'uMist', dust ? -1 : mist ? 1 : 0)
    glass.f1(gl, 'uNight', night)
    glass.f1(gl, 'uCornerRadius', TUNING.cornerRadius * Math.min(window.devicePixelRatio || 1, DPR_CAP))
    drawFullscreenTri(gl, this.tri)

    // Ближние осадки находятся перед слоем тумана.
    gl.enable(gl.BLEND)
    /* ---- 8. Осадки ---- */
    const particles = this.prog.particles
    const densityScale = lvl.particleBudget * TUNING.particleDensity * (this.reducedMotion ? 0.45 : 1)
    const total = Math.round(frame.particleCount * densityScale)
    const rainCount = Math.round(total * (1 - p.snowMix))
    const snowCount = total - rainCount
    const splashCount = Math.round(total * 0.35 * frame.splashRate)
    this.lastParticles = total
    const rainSpeed = p.snowMix > .05 ? .9 + 1.5 * p.precipNorm : frame.particleSpeed
    const snowSpeed = (.12 + .18 * p.precipNorm) * .55
    const particleDt = Math.min(interval / 1000, .12)
    this.rainPhase = (this.rainPhase + rainSpeed * particleDt) % 64
    this.snowPhase = (this.snowPhase + snowSpeed * particleDt) % 64

    if (total > 0) {
      particles.use(gl)
      particles.f2(gl, 'uResolution', this.backingW, this.backingH)
      particles.f1(gl, 'uTime', time)
      particles.f1(gl, 'uHorizonY', frame.horizonY)
      particles.f1(gl, 'uSeed', seed * 0.011)
      particles.v3arr(gl, 'uAmbient', ambient)
      particles.v3arr(gl, 'uRainColor', RAIN_COLOR)
      particles.v3arr(gl, 'uSnowColor', SNOW_COLOR)
      particles.f1(gl, 'uSplash', 0)
      const angle = input.angleOverride
      particles.f2(gl, 'uManualDir', angle === undefined ? 0 : Math.sin(angle),
        angle === undefined ? 0 : -Math.cos(angle))

      particles.f1(gl, 'uPellets', weatherCode === 77 || weatherCode === 96 || weatherCode === 99 ? 1 : 0)

      if (rainCount > 0) {
        particles.f1(gl, 'uSnow', 0)
        particles.f3(gl, 'uWindTravel', (wind.dx * .070) % 1.08, (wind.dz * .025) % 1, wind.x * .070)
        particles.f1(gl, 'uSpeed', rainSpeed)
        particles.f1(gl, 'uFallPhase', this.rainPhase)
        particles.f1(gl, 'uLength', frame.particleLength)
        particles.f1(gl, 'uWidth', TUNING.rainWidth)
        particles.f1(gl, 'uTurbulence', 0)
        // Дождь тем виднее, чем темнее небо; на ярком фоне его выбеливаем.
        particles.f1(gl, 'uOpacity', lerp(0.35, 0.75, clamp01(0.35 + p.precipNorm)) * (1 - night * 0.15))
        drawInstancedQuads(gl, this.quads, rainCount)
      }

      if (snowCount > 0) {
        particles.f1(gl, 'uSnow', 1)
        particles.f3(gl, 'uWindTravel', (wind.dx * .085) % 1.08, (wind.dz * .038) % 1, wind.x * .085)
        // Снег падает медленнее, и его «скорость» задаёт другую шкалу длины.
        particles.f1(gl, 'uSpeed', snowSpeed)
        particles.f1(gl, 'uFallPhase', this.snowPhase)
        particles.f1(gl, 'uLength', TUNING.snowSize)
        particles.f1(gl, 'uWidth', TUNING.snowSize)
        particles.f1(gl, 'uTurbulence', 0.6 + windNorm * 0.9)
        particles.f1(gl, 'uOpacity', lerp(0.5, 0.95, clamp01(p.precipNorm * 1.2)))
        drawInstancedQuads(gl, this.quads, snowCount)
      }

      if (splashCount > 0) {
        particles.f1(gl, 'uSplash', 1)
        // У брызг своя ветка в обоих шейдерах. Сохраняем параметры
        // последнего прохода осадков для следующего кадра.
        particles.f1(gl, 'uSplashRate', clamp01(frame.splashRate))
        drawInstancedQuads(gl, this.quads, splashCount)
      }
    }

    gl.disable(gl.BLEND)
    gl.disable(gl.SCISSOR_TEST)

    /* ---- Бюджет кадра и лестница качества ----
       Измеряем ИНТЕРВАЛ между кадрами, а не время внутри render().
       Причина принципиальна: все вызовы drawArrays лишь складывают команды
       в очередь, реальная работа идёт на GPU асинхронно, поэтому замер
       «вокруг draw calls» давал ~0.1 мс и fps=10000 — лестница деградации
       не срабатывала никогда. Интервал между кадрами ограничен vsync и
       капом, и если он растягивается — значит GPU не успевает. */
    if (interval > 0.5 && interval < 500) {
      this.frameMsAccum += interval
      this.frameCount++
    }
    if (this.frameCount >= 30) {
      const avg = this.frameMsAccum / this.frameCount
      this.lastFrameMs = avg
      this.fps = Math.round(1000 / Math.max(0.001, avg))
      this.frameMsAccum = 0
      this.frameCount = 0
      this.evaluateQuality(avg, cap)
    }
  }

  /**
   * Ограничение частоты, если в TUNING стоит 0 (без ограничения).
   * На последней ступени качества принудительно режем до 30 fps: если сцена
   * не тянет даже на пониженных настройках, гнать 60 кадров смысла нет.
   */
  private effectiveFpsCap(): number {
    const lvl = QUALITY_LEVELS[this.qualityLevel]!
    return lvl.fpsCap > 0 ? lvl.fpsCap : 60
  }

  /**
   * Объективная проверка того, что сцена действительно рисуется.
   *
   * Нужна потому, что «виджет работает» по логам и «виджет показывает
   * картинку» — разные утверждения, а экрана разработчик может и не видеть.
   * Читаем сетку 8×8 пикселей из sceneFbo и возвращаем статистику. Полностью
   * чёрный результат означает сломанный конвейер; верх ярче низа — градиент
   * неба на месте.
   */
  probe(): ProbeResult {
    const gl = this.gl
    const fbo = this.sceneFbo
    if (!fbo) {
      return { ok: false, reason: 'sceneFbo не создан', samples: 0 }
    }

    const cols = 8
    const rows = 8
    const lumas: number[] = []
    const rowSums: number[] = new Array<number>(rows).fill(0)
    let nonBlack = 0

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.fb)
    const px: Float32Array | Uint8Array = this.floatOk
      ? new Float32Array(4)
      : new Uint8Array(4)
    const type = this.floatOk ? gl.FLOAT : gl.UNSIGNED_BYTE
    const scale = this.floatOk ? 1 : 1 / 255

    for (let ry = 0; ry < rows; ry++) {
      for (let cx = 0; cx < cols; cx++) {
        const x = Math.min(fbo.width - 1, Math.floor(((cx + 0.5) / cols) * fbo.width))
        const y = Math.min(fbo.height - 1, Math.floor((HIDDEN_FRACTION + (1 - HIDDEN_FRACTION) * (ry + .5) / rows) * fbo.height))
        gl.readPixels(x, y, 1, 1, gl.RGBA, type, px)
        // readPixels отдаёт строки снизу вверх, поэтому ry=0 — это НИЗ кадра.
        const l = (0.2126 * px[0]! + 0.7152 * px[1]! + 0.0722 * px[2]!) * scale
        lumas.push(l)
        rowSums[ry] = (rowSums[ry] ?? 0) + l
        if (l > 0.01) nonBlack++
      }
    }
    const err = gl.getError()
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)

    if (err !== gl.NO_ERROR) {
      return { ok: false, reason: `glError 0x${err.toString(16)}`, samples: lumas.length }
    }

    const total = lumas.length || 1
    let sum = 0
    let max = 0
    for (const l of lumas) {
      sum += l
      if (l > max) max = l
    }

    return {
      ok: true,
      reason: '',
      samples: total,
      meanLuma: sum / total,
      maxLuma: max,
      nonBlackFraction: nonBlack / total,
      bottomLuma: (rowSums[0] ?? 0) / cols,
      topLuma: (rowSums[rows - 1] ?? 0) / cols,
      width: fbo.width,
      height: fbo.height,
      qualityLevel: this.qualityLevel,
      allocError: this.allocError,
    }
  }

  /**
   * Лестница качества с гистерезисом.
   *
   * Критерий — средний интервал между кадрами относительно целевого
   * (1000/cap). Если интервал заметно больше целевого, GPU не успевает.
    * Спуск быстрый (30 кадров), подъём медленный и только при доказанном
    * запасе.
    *
    * ВАЖНО про порог подъёма. Раньше он был `target * 1.18`, и лестница не
    * могла установиться ВООБЩЕ: avgIntervalMs измеряется по меткам rAF, а
    * троттлинг гарантирует interval >= target, поэтому любой уровень, который
    * GPU тянет, давал avg ≈ target и проходил тест на подъём. Симметрия
    * «30 кадров вниз / 10 окон вверх» не спасала — она лишь растягивала
    * пилообразный цикл до ~12 секунд, за полчаса набегало около трёхсот
    * пересозданий FBO с пульсацией разрешения между 1.0× и 0.75×.
    *
    * Измеряемая величина обрезана капом, значит различить «есть запас» и
    * «упёрлись в кап» по ней невозможно в принципе. Поэтому под капом подъём
    * разрешён только когда кадр приходит БЫСТРЕЕ целевого интервала, чего
    * троттлинг не допускает, — то есть фактически запрещён. Это не костыль, а
    * правильная семантика: если уровень 1 выдаёт те же 30 fps, цель капа
    * достигнута, и повышать качество, сжигая вдвое больше GPU ради того же
    * результата, незачем. Без капа (fpsCap=0) cap берётся из уровня, target
    * становится 16.7 мс, и лестница работает как задумано.
    *
    * Дополнительно введён кулдаун: он ограничивает частоту пересозданий FBO
    * даже в том случае, если логика спуска начнёт колебаться по другой
    * причине.
    */
  private evaluateQuality(avgIntervalMs: number, cap: number): void {
    const target = 1000 / Math.max(1, cap)
    const now = performance.now()
    if (now - this.lastQualityChangeAt < QUALITY_COOLDOWN_MS) return

    if (avgIntervalMs > target * 1.55 && this.qualityLevel < QUALITY_LEVELS.length - 1) {
      this.qualityLevel++
      this.stableFrames = 0
      this.lastQualityChangeAt = now
      this.applyQuality()
      return
    }
    if (avgIntervalMs < target * 0.9 && this.qualityLevel > 0) {
      this.stableFrames++
      if (this.stableFrames >= 10) {
        this.qualityLevel--
        this.stableFrames = 0
        this.lastQualityChangeAt = now
        this.applyQuality()
      }
      return
    }
    this.stableFrames = 0
  }

  dispose(): void {
    const gl = this.gl
    this.backdrop.reset(gl)
    deleteFbo(gl, this.lightField)
    this.lightField = null
    this.lightFailed = false
    this.lightKey = undefined
    deleteFbo(gl, this.sceneFbo)
    deleteFbo(gl, this.dropletFbo)
    deleteFbo(gl, this.bloomA)
    deleteFbo(gl, this.bloomB)
    this.sceneFbo = this.dropletFbo = this.bloomA = this.bloomB = null
    this.lattice.dispose(gl)
    for (const p of Object.values(this.prog)) p.dispose(gl)
  }
}

/** '#rrggbb' → линейный RGB-массив для uniform3fv. */
function srgbArray(hex: string): Rgb {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16)
  return [
    srgbToLinear(((n >> 16) & 255) / 255),
    srgbToLinear(((n >> 8) & 255) / 255),
    srgbToLinear((n & 255) / 255),
  ]
}
