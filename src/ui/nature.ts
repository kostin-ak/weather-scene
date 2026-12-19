import type { Wind } from '../scene/wind.ts'
import type { Nature } from '../scene/nature.ts'
import { foliage } from './foliage.ts'

// Мелкие углубления на берегу заполняются по очереди. Светлая кромка и
// силуэты хвои остаются в том же слое, что и берег, до обновления данных.
function pools(water: number) {
  if (water < 0.04) return ''
  const pool = (x: number, y: number, w: number, depth: number) =>
    depth <= 0
      ? ''
      : `<g transform="translate(${x} ${y}) scale(${w * Math.sqrt(depth)} ${Math.sqrt(depth)})">
    <path fill="#162a3c" d="M-33 0Q-33-3-5-5L11-4Q13-2 25-2T33 1Q18 7-1 6T-33 0Z"/>
    <path fill="url(#bank-reflection)" d="M-31 0Q-27-3-8-4L12-3Q13-1 26-1T30 1Q3 9-31 0Z"/>
    <path fill="#234460" opacity=".8" d="M-24-2l5 4 2-5 7 6 2-6 2 1 6-1ZM12-2l4 4 4-3Z"/>
    <path d="M-24 2Q-8 6 10 4M6 0h12M-14-1h11" fill="none" stroke="#bfebff" stroke-width=".85"/>
    <path class="pool-light" d="M-11 1H1M-9 3H-5" stroke="#ffc674" stroke-width="1.3"/>
  </g>`
  return `<defs><linearGradient id="bank-reflection" x2="0" y2="1"><stop stop-color="#34556e"/><stop offset="1" stop-color="#8dc2dd"/></linearGradient></defs>
  <g class="pools">${pool(71, 291, 0.96, water)}${pool(312, 302, 0.88, (water - 0.14) / 0.86)}${pool(106, 300, 0.44, (water - 0.4) / 0.6)}</g>`
}

const blades = ['#ffbd54', '#e37939', '#ff9951', '#df5337']
export class NatureLayer {
  private canvas: HTMLCanvasElement
  private scenery: SVGGElement
  private reduced = matchMedia('(prefers-reduced-motion: reduce)')
  private previous?: Nature
  private key = ''
  private last = -Infinity
  private start = 0
  private active = false
  private flight = 0
  private heading = 0
  private flightClock = 0
  private lastTravel = 0
  private lastDepth = 0
  private offsets = new Float32Array(13)
  private depths = new Float32Array(13)
  private fromWest = new Uint8Array(13)
  private ages = new Float32Array(13).fill(1)
  private hadPixels = false
  constructor(private root: HTMLElement) {
    this.canvas = root.querySelector('.nature-motion')!
    this.scenery = root.querySelector('.nature-still')!
  }

  update(state: Nature, elevation: number) {
    if (this.previous !== state) {
      this.start = performance.now()
      this.last = -Infinity
      this.previous = state
      this.heading = 0
      this.ages.fill(1)
      const key = [state.bloom, state.autumn, state.litter, state.puddles]
        .map((v) => Math.round(v * 100))
        .join(':')
      if (key !== this.key) {
        this.scenery.innerHTML =
          pools(state.puddles) + foliage(Math.sqrt(state.bloom), Math.sqrt(state.autumn), state.litter)
        this.key = key
      }
    }
    const flight = elevation > 0 ? state.birds : 0
    const height = state.leafFall || state.bloom > 0.2 ? 240 : 110
    if (this.canvas.height !== height) {
      this.canvas.height = height
      this.canvas.style.height = (height / 620) * 100 + '%'
    }
    if (flight !== this.flight) {
      this.flight = flight
      this.last = -Infinity
    }
    this.active = !!(flight || state.leafFall || state.bloom > 0.2)
    this.canvas.classList.toggle('moving', this.active)
  }

  draw(timestamp: number, wind: Wind) {
    if (!this.active || this.root.dataset.theme === 'moon') return
    if (this.canvas.hidden) {
      this.start = timestamp
      return
    }
    const still = this.reduced.matches
    if (!still && this.last !== Infinity && timestamp - this.last < 48) return
    if (still && this.last === Infinity) return
    const dt = Math.max(0, Math.min(0.15, (timestamp - this.last) / 1000))
    this.last = still ? Infinity : timestamp
    const state = this.previous!
    const seconds = still ? 0 : Math.max(0, (timestamp - this.start) / 1000)
    // Не разворачиваем стаю посреди пролёта. Встречный ветер замедляет её.
    if (!this.heading || still) {
      this.heading = wind.x >= 0 ? 1 : -1
      this.flightClock = this.heading > 0 ? 8.8 : 5.4
    } else {
      if (this.flightClock > 20) this.heading = wind.x >= 0 ? 1 : -1
      this.flightClock = (this.flightClock + dt * (1 + 0.3 * Math.tanh((this.heading * wind.x) / 8))) % 36
    }
    const forward = this.heading
    const flightTime = this.flightClock
    const dx = wind.dx - this.lastTravel
    const dz = wind.dz - this.lastDepth
    this.lastTravel = wind.dx
    this.lastDepth = wind.dz
    const leaves = state.leafFall > 0
    const count = leaves
      ? Math.ceil(13 * state.leafFall)
      : state.bloom > 0.2
        ? Math.ceil(5 * state.bloom)
        : 0
    const flying = this.flight > 0 && flightTime < 17
    if (!count && !flying && !this.hadPixels) return
    const ctx = this.canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, 380, 240)
    this.hadPixels = !!(count || flying)
    if (flying) {
      const n = 3 + 2 * Math.round(this.flight * 2)
      const lead = forward > 0 ? -20 + flightTime * 33 : 400 - flightTime * 33
      for (let i = 0; i < n; i++) {
        const rank = Math.ceil(i / 2)
        const side = i % 2 ? 1 : -1
        const x = lead - forward * (rank * 19 + side * 3)
        const y = 66 + rank * side * 8 + Math.sin(seconds * 1.1 + i * 0.8) * 2 - 1.25 * flightTime
        const phase = seconds * 8.4 + i * 1.77
        const lift = (Math.sin(phase) * 0.42 + 0.39) * (0.72 + 0.28 * Math.sin(seconds * 2 + i))
        ctx.save()
        ctx.globalAlpha = Math.min(1, Math.max(0, (x - 136) / 42), Math.max(0, (356 - x) / 52))
        ctx.translate(x, y)
        ctx.scale(forward * (1.16 - rank * 0.13), 1.16 - rank * 0.13)
        ctx.lineWidth = 1.65
        ctx.strokeStyle = '#182b43'
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(-6, -5 * lift)
        ctx.quadraticCurveTo(-2.2, -5 * lift - 0.9, 0, 0)
        ctx.quadraticCurveTo(2, -5 * lift - 1.5, 6, -5 * lift)
        ctx.moveTo(-1, 0.3)
        ctx.lineTo(2, 0)
        ctx.stroke()
        ctx.restore()
      }
    }
    for (let i = 0; i < count; i++) {
      const p = (seconds * (0.117 + 0.008 * (i % 4)) + 0.618 * i) % 1
      const angle = seconds * (1.8 + (i % 3) * 0.2) + i * 4.7
      // Каждому листу нужен путь с момента отрыва от ветки.
      if (p <= this.ages[i]! || still) {
        // При боковом ветре чаще отрываются листья у наветренного края.
        this.fromWest[i] = Number(wind.x > 2 ? i % 3 !== 2 : wind.x < -2 ? i % 4 === 1 : i % 3 === 1)
        this.offsets[i] = wind.x * 18 * p
        this.depths[i] = wind.depth * 2 * p
      } else {
        this.offsets[i] = this.offsets[i]! + dx * 2.4
        this.depths[i] = this.depths[i]! + dz * 0.26
      }
      const fromLeft = this.fromWest[i] === 1
      this.ages[i] = p
      const x =
        (fromLeft ? 17 : 350) +
        (fromLeft ? 1 : -1) * (((i * 29) % 55) + p * 24) +
        Math.sin(angle) * 10 +
        this.offsets[i]!
      const y =
        (fromLeft ? 136 : 56) +
        (fromLeft ? 90 : 173) * p +
        4 * Math.sin(2 * angle) +
        this.depths[i]! * (1 - p)
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(Math.cos(angle) * 1.5 + angle * 0.45)
      ctx.scale(0.45 + 0.55 * Math.abs(Math.cos(angle)), 0.72 + (i % 3) * 0.13)
      ctx.globalAlpha = Math.min(1, p * 9, (1 - p) * 10)
      ctx.fillStyle = leaves ? blades[i % 4]! : '#ffdae1'
      ctx.beginPath()
      ctx.moveTo(-5, 0)
      ctx.quadraticCurveTo(-1, -6, 5, 0)
      ctx.quadraticCurveTo(0, 5, -5, 0)
      ctx.fill()
      if (leaves) {
        ctx.fillStyle = '#8c4624'
        ctx.fillRect(-6, -0.3, 9, 0.6)
      }
      ctx.restore()
    }
  }
}
