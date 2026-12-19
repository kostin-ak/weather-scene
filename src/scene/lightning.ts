import { clamp01, mulberry32 } from '../core/math.ts'

/**
 * Стохастический процесс молний.
 *
 * Две вещи здесь важнее, чем кажутся.
 *
 * Первая — огибающая. Реальный разряд это НЕ одна вспышка, а серия из 2-4
 * повторных импульсов за ~150-200 мс (это видно на любой замедленной съёмке).
 * Одиночная вспышка с плавным затуханием выглядит как стробоскоп и сразу
 * читается как подделка. Поэтому каждый удар — сумма нескольких импульсов
 * с быстрым фронтом (~6 мс) и более медленным спадом (~55 мс).
 *
 * Вторая — форма разряда фиксирована на время жизни вспышки. Если
 * пересчитывать ломаную каждый кадр, молния «кипит» и не воспринимается как
 * объект. Поэтому путь генерируется один раз в момент удара.
 */

export const MAX_BOLT_POINTS = 16

export interface LightningState {
  /** Мгновенная яркость 0..1, подаётся во все проходы как uLightning. */
  flash: number
  /** Точки разряда в uv-координатах (0..1), x2 на точку. */
  bolt: Float32Array
  boltCount: number
  /** Идёт ли сейчас удар — для отладки и HUD. */
  active: boolean
}

interface SubFlash {
  at: number
  amp: number
}

const ATTACK = 0.006
const DECAY = 0.055

export class LightningSim {
  private bolt = new Float32Array(MAX_BOLT_POINTS * 2)
  private boltCount = 0
  private nextStrike = 0
  private strikeStart = -1
  /** До этого момента принудительный удар считается активным. */
  private forcedUntil = -1
  private subFlashes: SubFlash[] = []
  private rand: () => number
  private state: LightningState

  constructor(seed = 20260101) {
    this.rand = mulberry32(seed)
    this.state = {
      flash: 0,
      bolt: this.bolt,
      boltCount: 0,
      active: false,
    }
    // Первый удар не сразу: даём сцене «успокоиться» после загрузки.
    this.nextStrike = 2
  }

  setSeed(seed: number): void {
    this.rand = mulberry32(seed)
  }

  /**
   * @param timeSeconds время анимации (не погода), монотонно растёт
   * @param ratePerMinute ожидаемое число ударов в минуту из SceneFrame
   */
  update(timeSeconds: number, ratePerMinute: number): LightningState {
    const rate = Math.max(0, ratePerMinute)

    /*
     * Принудительный удар переживает ранний выход.
     *
     * Без этого forceStrike() из dev-панели был гарантированным no-op'ом при
     * ясной погоде: strike() выставлял strikeStart и subFlashes, но следующий
     * же update() при rate=0 входил в эту ветку и стирал их ДО того, как
     * огибающая успевала посчитаться. Пользователь нажимал кнопку и делал
     * вывод, что молнии не работают, хотя они работали в грозу.
     */
    const forced = timeSeconds < this.forcedUntil

    if (rate <= 0.0001 && !forced) {
      // Грозы нет: сбрасываем планировщик, но даём текущей вспышке догореть.
      this.nextStrike = timeSeconds + 1
      this.strikeStart = -1
      this.subFlashes = []
      this.state.flash = 0
      this.state.active = false
      this.state.boltCount = 0
      this.state.bolt = this.bolt
      return this.state
    }

    // Пуассоновский процесс: интервал между событиями экспоненциален.
    // -ln(U)/λ. Без этого разряды шли бы ровно через равные промежутки,
    // и глаз моментально ловил бы периодичность.
    if (timeSeconds >= this.nextStrike) {
      const meanInterval = 60 / rate
      const interval = -Math.log(Math.max(1e-6, this.rand())) * meanInterval
      this.nextStrike = timeSeconds + Math.max(0.35, Math.min(interval, meanInterval * 6))
      this.startStrike(timeSeconds)
    }

    let flash = 0
    if (this.strikeStart >= 0) {
      const t = timeSeconds
      for (const sf of this.subFlashes) {
        const dt = t - sf.at
        if (dt < 0) continue
        // Быстрый фронт и экспоненциальный спад.
        flash += sf.amp * Math.exp(-dt / DECAY) * (1 - Math.exp(-dt / ATTACK))
      }
      // Весь удар закончился — чистим состояние.
      if (t - this.strikeStart > 0.9) {
        this.strikeStart = -1
        this.subFlashes = []
      }
    }

    this.state.flash = clamp01(flash)
    this.state.active = this.state.flash > 0.01
    this.state.bolt = this.bolt
    // Одно присваивание: раньше строка выше дополнительно обнуляла boltCount
    // при !active, и её тут же затирало это выражение. Работало, но читалось
    // как два противоречивых намерения.
    this.state.boltCount = this.state.active ? this.boltCount : 0
    return this.state
  }

  /** Принудительный удар — для кнопки «молния» в dev-панели. */
  strike(timeSeconds: number): void {
    this.startStrike(timeSeconds)
    this.nextStrike = Math.max(this.nextStrike, timeSeconds + 1.5)
    // Окно, в течение которого update() обязан просчитать огибающую, даже
    // если текущая погода молний не предполагает. 2 с покрывают все
    // суб-вспышки (их 2..4, разнесённые на доли секунды).
    this.forcedUntil = timeSeconds + 2
  }

  private startStrike(timeSeconds: number): void {
    this.strikeStart = timeSeconds
    this.subFlashes = []

    const count = 2 + Math.floor(this.rand() * 3) // 2..4 импульса
    let t = timeSeconds
    let amp = 0.75 + this.rand() * 0.25
    for (let i = 0; i < count; i++) {
      this.subFlashes.push({ at: t, amp })
      // Каждый следующий импульс слабее и через неравный промежуток.
      t += 0.035 + this.rand() * 0.09
      amp *= 0.45 + this.rand() * 0.3
    }

    this.generateBolt()
  }

  /**
   * Фрактальная ломаная разряда.
   *
   * Метод смещения середины (midpoint displacement): рекурсивно добавляем
   * точки посередине каждого сегмента со случайным перпендикулярным
   * смещением, уменьшающимся с каждым уровнем. Это даёт самоподобную
   * форму, похожую на настоящий лидерный канал, а не на случайную ломаную.
   */
  private generateBolt(): void {
    const pts: Array<[number, number]> = []

    const startX = 0.12 + this.rand() * 0.76
    const endX = startX + (this.rand() - 0.5) * 0.45
    // Разряд не обязан доходить до низа кадра: часто он обрывается в облаках.
    const endY = 0.18 + this.rand() * 0.42
    pts.push([startX, 1.02])
    pts.push([clampX(endX), endY])

    const depth = 4
    let amplitude = 0.075
    for (let level = 0; level < depth; level++) {
      const next: Array<[number, number]> = []
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!
        const b = pts[i + 1]!
        next.push(a)
        const mx = (a[0] + b[0]) * 0.5
        const my = (a[1] + b[1]) * 0.5
        const dx = b[0] - a[0]
        const dy = b[1] - a[1]
        const len = Math.max(1e-5, Math.hypot(dx, dy))
        // Перпендикуляр к сегменту.
        const nx = -dy / len
        const ny = dx / len
        const off = (this.rand() - 0.5) * 2 * amplitude
        next.push([clampX(mx + nx * off), my + ny * off])
      }
      next.push(pts[pts.length - 1]!)
      pts.length = 0
      pts.push(...next)
      amplitude *= 0.52
      if (pts.length >= MAX_BOLT_POINTS) break
    }

    const n = Math.min(pts.length, MAX_BOLT_POINTS)
    for (let i = 0; i < n; i++) {
      this.bolt[i * 2] = pts[i]![0]
      this.bolt[i * 2 + 1] = pts[i]![1]
    }
    this.boltCount = n
  }
}

function clampX(v: number): number {
  return v < 0.02 ? 0.02 : v > 0.98 ? 0.98 : v
}
