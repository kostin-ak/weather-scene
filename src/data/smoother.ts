/**
 * Сглаживание параметров сцены.
 *
 * Это не «косметика», а обязательный механизм. Источник данных ступенчатый:
 * Open-Meteo обновляет модель раз в 15 минут, мы опрашиваем раз в 10, а
 * `precipitation` — это вообще сумма за предыдущий час. Без сглаживания
 * виджет дёргался бы на каждой границе часа, и вся идея «непрерывной сцены»
 * рассыпалась бы.
 *
 * Используется критически демпфированная пружина, а не экспоненциальное
 * сглаживание, потому что у пружины есть скорость: параметр не просто
 * подползает к цели, а имеет инерцию. Для порывов ветра и intensification
 * дождя это даёт заметно более естественное движение. При этом пружина
 * критически демпфирована, то есть НЕ перерегулирует и не колеблется —
 * overshoot у погоды выглядел бы как глитч.
 */

import { clamp } from '../core/math.ts'

/**
 * Критически демпфированная пружина, замкнутое решение.
 *
 * Огибающая затухает как exp(-ω t), где ω = 4 / tau. Коэффициент 4 выбран так,
 * чтобы `tau` означало «время до ~98% установления» — это интуитивная величина
 * при тюнинге: «небо переезжает за 8 секунд» читается прямо.
 */
export class Spring {
  private value: number
  private velocity = 0
  private target: number
  private tau: number

  constructor(initial: number, tau: number) {
    /*
     * tau зажимается и здесь, а не только в setTau.
     *
     * При tau=0 получается omega=Infinity, b = velocity + Infinity*a, и если
     * a===0 (состояние сразу после snap()) выходит 0*Infinity = NaN. Раньше
     * setTau зажимал, а конструктор — нет, и main.ts создаёт пружины напрямую
     * через конструктор, минуя setTau.
     */
    this.tau = Math.max(0.001, Number.isFinite(tau) ? tau : 0.001)
    const v0 = Number.isFinite(initial) ? initial : 0
    this.value = v0
    this.target = v0
  }

  get current(): number {
    return this.value
  }

  get goal(): number {
    return this.target
  }

  setTau(tau: number): void {
    this.tau = Math.max(0.001, tau)
  }

  /** Мгновенно установить значение без анимации (смена сценария, инициализация). */
  snap(v: number): void {
    this.value = v
    this.target = v
    this.velocity = 0
  }

  setTarget(v: number): void {
    this.target = v
  }

  /**
   * @param dt секунды с прошлого шага. Ограничивается сверху: после возврата
   *   из спячки или долгого троттлинга dt может быть огромным, и без ограничения
   *   пружина численно взорвалась бы.
   */
  update(dt: number): number {
    /*
     * NaN необратим, и это худший из возможных отказов.
     *
     * Проверка схождения ниже — |value - target| < 1e-6 — для NaN всегда
     * false, поэтому пружина никогда не сбрасывалась сама. Стоит value стать
     * NaN один раз, как каждый следующий шаг даёт NaN - finite = NaN, и
     * значение остаётся NaN даже после того, как очередной опрос вернул
     * корректную цель. Дальше оно уходит в uDensity / uCondensation / uFrost /
     * uGradeTint, а NaN в uniform'е — это чёрный экран без единой строчки
     * в логе. Разница между «один битый кадр» и «перезагружайте скин».
     */
    if (
      !Number.isFinite(this.value) ||
      !Number.isFinite(this.velocity) ||
      !Number.isFinite(this.target)
    ) {
      this.snap(Number.isFinite(this.target) ? this.target : 0)
    }

    const step = clamp(dt, 0, 0.1)
    if (step <= 0) return this.value

    const omega = 4 / this.tau
    const a = this.value - this.target
    const b = this.velocity + omega * a
    const decay = Math.exp(-omega * step)

    this.value = this.target + (a + b * step) * decay
    this.velocity = (b - omega * (a + b * step)) * decay

    // Численная защита от накопления денормалей при долгом простое.
    if (Math.abs(this.value - this.target) < 1e-6 && Math.abs(this.velocity) < 1e-6) {
      this.value = this.target
      this.velocity = 0
    }
    return this.value
  }
}

/**
 * Набор пружин с разными постоянными времени.
 *
 * Разные τ — принципиально. Небо «переезжает» за 8 секунд, потому что глаз
 * не должен замечать смену освещения; порыв ветра отрабатывает за 0.4 секунды,
 * потому что иначе он не читается как порыв. Один общий τ убил бы и то, и другое.
 */
export const SMOOTHING_TAU = {
  // Медленные: задают общую атмосферу, смена должна быть почти незаметной.
  skyTemp: 12, // температурный грейд
  cloud: 6, // облачность
  fog: 5, // дымка
  bloom: 4,
  storm: 3,
  frost: 10, // иней нарастает медленно, это физически так

  // Средние: основной характер погоды.
  precip: 2,
  wind: 1.5,
  humidity: 4,
  condensation: 6,

  // Быстрые: то, что обязано отзывчиво реагировать.
  gust: 0.4,
} as const

export type SmoothKey = keyof typeof SMOOTHING_TAU

export class SpringBank {
  private springs = new Map<string, Spring>()

  get(key: string, tau: number, initial: number): Spring {
    let s = this.springs.get(key)
    if (!s) {
      s = new Spring(initial, tau)
      this.springs.set(key, s)
    }
    return s
  }

  /** Установить цель для всех перечисленных параметров одним вызовом. */
  setTargets(values: Record<string, number>): void {
    for (const [k, v] of Object.entries(values)) {
      this.springs.get(k)?.setTarget(v)
    }
  }

  /** Протолкнуть все пружины на dt. */
  updateAll(dt: number): void {
    for (const s of this.springs.values()) s.update(dt)
  }

  value(key: string, fallback = 0): number {
    return this.springs.get(key)?.current ?? fallback
  }

  /** Мгновенно зафиксировать всё (смена сценария в dev-панели). */
  snapAll(values: Record<string, number>): void {
    for (const [k, v] of Object.entries(values)) {
      const s = this.springs.get(k)
      if (s) s.snap(v)
      else this.springs.set(k, new Spring(v, 1))
    }
  }

  /**
   * Средневзвешенное отклонение всех пружин от целей.
   * Используется, чтобы понять, «успокоилась» ли сцена, — полезно для
   * golden-image тестов и для паузы рендера в полном покое.
   */
  totalError(): number {
    let sum = 0
    for (const s of this.springs.values()) sum += Math.abs(s.current - s.goal)
    return sum
  }

  keys(): string[] {
    return [...this.springs.keys()]
  }
}
