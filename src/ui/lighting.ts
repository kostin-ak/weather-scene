// Координаты ламп общие для SVG и карты света. Размер карты 380 × 320,
// она обновляется при смене состояния, независимо от частоты кадров WebGL.
export interface Lamp {
  x: number
  y: number
  color: string
}

const colors = ['#ffbe5f', '#ff7657', '#fff5b8', '#71deff']
export const wire = Array.from({ length: 23 }, (_, i) => {
  const x = 4 + i * 17
  return { x, y: 5 + 7 * Math.abs(Math.sin((x * Math.PI) / 95)), color: colors[i % 4]! }
})

export const tree: Lamp[] = []
for (let i = 0; i < 4; i++) {
  for (let j = 0; j < i + 3; j++) {
    const t = j / (i + 2)
    tree.push({
      x: 345 + (2 * t - 1) * (4 + i * 3.5),
      y: 220 + 15 * i + 3 * Math.sin(Math.PI * t) - 2 * t,
      color: colors[(i + j) % 4]!,
    })
  }
}

export class Lighting {
  private key = ''
  private map = document.createElement('canvas')

  constructor(private root: HTMLElement) {
    this.map.className = 'light-map'
    this.map.setAttribute('aria-hidden', 'true')
    this.map.width = 380
    this.map.height = 320
    root.querySelector('.w-veil')!.after(this.map)
  }

  private lastPulse = 0
  private reduced = matchMedia('(prefers-reduced-motion: reduce)')

  pulse(timestamp: number): void {
    if (this.map.hidden || this.map.style.display === 'none' || timestamp - this.lastPulse < 60) return
    this.lastPulse = timestamp
    // Обновляем вместе с кадрами погоды. Амплитуда за 1/15 с не превышает 0,015.
    const opacity = this.reduced.matches ? 1 : 0.77 - 0.23 * Math.cos((timestamp * Math.PI) / 3400)
    this.map.style.opacity = opacity.toFixed(3)
  }

  update(): void {
    const { theme } = this.root.dataset
    const state = this.root.classList
    const night = state.contains('night')
    const mist = state.contains('mist')
    const snow = state.contains('snow')
    const lit = state.contains('lit')
    const ice = state.contains('icy-shore')
    const key = [theme, night, mist, snow, lit, ice].join(':')
    if (this.key === key) return
    this.key = key
    const festive = theme === 'christmas' || theme === 'newyear'
    this.map.hidden = theme === 'moon' || (!festive && !lit)
    if (this.map.hidden) return
    // Без гирлянды вся подсветка укладывается в небольшой участок берега.
    const width = festive ? 380 : 160
    const height = festive ? 320 : 80
    if (this.map.width !== width) {
      this.map.width = width
      this.map.height = height
      this.map.style.width = width / 380 * 100 + '%'
      this.map.style.height = height / 620 * 100 + '%'
      this.map.style.top = (festive ? 0 : 232 / 620 * 100) + '%'
    }
    const ctx = this.map.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, width, height)
    if (!festive) ctx.translate(0, -232)
    const spread = (mist ? 1.52 : 1) * (night ? 1.14 : 1)
    const intensity = night ? 1 : mist ? 0.87 : 0.68
    const glow = (x: number, y: number, w: number, h: number, color: string, alpha: number) => {
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(w, h)
      const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
      gradient.addColorStop(0, color)
      gradient.addColorStop(0.22, color + '94')
      gradient.addColorStop(0.55, color + '35')
      gradient.addColorStop(1, color + '00')
      ctx.globalAlpha = alpha * intensity
      ctx.fillStyle = gradient
      ctx.fillRect(-1, -1, 2, 2)
      ctx.restore()
    }
    const gold = '#ffb34f'
    if (festive) {
      for (const { x, y, color } of wire) {
        glow(x, y, 14 * spread, 20 * spread, color, 0.69)
        glow(x, y + 3, 21, 38 * spread, color, 0.15)
      }
      tree.forEach(({ x, y, color }, i) => {
        glow(
          x,
          y,
          8 * spread,
          10 * spread,
          theme === 'christmas' ? (i % 2 ? gold : '#ff553a') : color,
          0.76,
        )
      })
      glow(345, 200, 32 * spread, 34 * spread, gold, 0.63)
      glow(345, 207, 13, 27, '#ffe6a1', 0.54)
      glow(70, 253, 40, 17, gold, 0.37)
      glow(322, 278, 46, 9, gold, snow ? 0.38 : 0.18)
      glow(302, 282, ice ? 35 : 17, ice ? 9 : 2, gold, 0.32)
      glow(297, 285, 12, 1, gold, 0.28)
    }
    if (lit) {
      for (const x of [59, 77, 84]) glow(x, 259, 12, 13, '#ffad44', 0.86)
      glow(73, 266, 49, 20, gold, snow ? 0.61 : 0.41)
      glow(101, 283, 25, 6, gold, 0.33)
      if (ice) glow(112, 285, 42, 12, gold, 0.34)
      else
        for (let i = 0; i < 7; i++)
          glow(97 + i * 2, 281 + i * 2.3, 9 + 5 * Math.sin(4 * i), 1.4, gold, 0.64 - i * 0.07)
    }
  }
}
