// Анимируем только группы деревьев. Изменение переменных на всём SVG
// заставляло пересчитывать стили сотен неподвижных элементов.
export class TreeSway {
  private last = -Infinity
  private transforms: string[] = []
  private layers: (HTMLElement | SVGGElement)[] = []
  private scenery: Element | null = null
  constructor(private root: HTMLElement) {
    this.refresh()
  }

  refresh() {
    const scenery = this.root.querySelector('.nature-still')?.firstElementChild ?? null
    if (this.layers.length && this.scenery === scenery) return
    this.transforms.length = 0
    this.scenery = scenery
    this.layers = Array.from(this.root.querySelectorAll<HTMLElement | SVGGElement>('.conifer-sway, .foliage-sway'))
    this.last = -Infinity
  }

  draw(x: number, depth: number, time: number, width: number, height: number) {
    if (time - this.last < 0.048) return
    this.last = time
    const force = Math.min(1, Math.hypot(x, depth) / 16)
    const aspect = height ? (width * 620) / (height * 380) : 1
    for (let i = 0; i < this.layers.length; i++) {
      const layer = this.layers[i]!
      const far = i < 2
      const pulse = Math.sin(time * 2.1 + i * 0.72)
      const bend = x * 0.13 + force * (0.55 * pulse + 0.22 * Math.sin(time * 3.9 - i))
      const scale = 1 - (depth * 0.0013 + force * 0.003 * pulse) * (far ? 0.55 : 1)
      const angle = bend * (far ? -0.55 : i < 4 ? -1 : 0.85)
      // После выноса елей из SVG сохраняем масштаб исходного viewBox.
      const degrees = i < 4 && aspect !== 1
        ? Math.atan(Math.tan(angle * Math.PI / 180) * aspect) * 180 / Math.PI
        : angle
      const transform = !force
        ? ''
        : `${i < 4 ? 'skewX' : 'rotate'}(${degrees.toFixed(2)}deg) scaleY(${scale.toFixed(4)})`
      if (this.transforms[i] !== transform) {
        this.transforms[i] = transform
        layer.style.transform = transform
      }
    }
  }
}
