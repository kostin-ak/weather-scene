import { createFbo, deleteFbo, type Fbo } from './gl.ts'
import type { SceneFrame } from '../data/derive.ts'

// Верх атласа содержит небо в исходных координатах. В свободных нижних
// строках лежат лёд и рельеф со сдвигом на целое число пикселей.
// За y=.28 ширины horizon.frag.glsl уже полностью прозрачен.
export function backdropLayout(width: number, height: number, horizon: number, bottom: number) {
  const skyStart = Math.max(0, Math.floor(height * horizon) - 1)
  const terrainEnd = Math.min(height, Math.ceil(height * horizon + 0.28 * width) + 1)
  const rows = terrainEnd - bottom
  return bottom > 0 && rows > 0 && rows <= skyStart ? { skyStart, rows } : null
}

export class Backdrop {
  private atlas: Fbo | null = null
  private failed = false
  private last?: SceneFrame
  private baked?: SceneFrame
  private latitude = 0
  private seed = 0
  private pollution = 0
  private frozen = false

  reset(gl: WebGL2RenderingContext) {
    deleteFbo(gl, this.atlas)
    this.atlas = null
    this.failed = false
    this.last = this.baked = undefined
  }

  prepare(
    gl: WebGL2RenderingContext,
    scene: Fbo,
    bottom: number,
    frame: SceneFrame,
    latitude: number,
    seed: number,
    pollution: number,
    ice: number,
    flash: number,
  ) {
    // weatherFrame повторно отдаёт тот же объект только после затухания
    // перехода. В переходе и при однократном кадре рисуем обычным способом.
    const stable = this.last === frame
    this.last = frame
    if (
      !stable ||
      this.failed ||
      flash !== 0 ||
      frame.starVisibility > 0.003 ||
      !frame.cloudCoverage.some((c) => c > 0.002)
    )
      return null
    const layout = backdropLayout(scene.width, scene.height, frame.horizonY, bottom)
    if (!layout) return null
    if (!this.atlas) {
      try {
        this.atlas = createFbo(gl, scene.width, scene.height, scene.format, true, false)
      } catch {
        this.failed = true
        return null
      }
    }
    const dirty =
      (ice >= 1) !== this.frozen ||
      frame !== this.baked ||
      this.latitude !== latitude ||
      this.seed !== seed ||
      this.pollution !== pollution
    this.frozen = ice >= 1
    this.baked = frame
    this.latitude = latitude
    this.seed = seed
    this.pollution = pollution
    // Живая вода рисуется в нижней области отдельно. Первый ряд суши
    // перекрывает границу, в том числе на дробной высоте горизонта.
    const waterEnd = ice < 1 ? Math.ceil(scene.height * frame.horizonY) : bottom
    return { ...layout, atlas: this.atlas, dirty, waterEnd }
  }
}
