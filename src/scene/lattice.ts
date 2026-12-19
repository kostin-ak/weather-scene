import {
  createFbo,
  deleteFbo,
  drawFullscreenTri,
  type Fbo,
  type FullscreenTri,
  type Program,
} from './gl.ts'
import type { Wind } from './wind.ts'

// По четыре окна на слой: две октавы деформации и две плотности.
// Атлас движется за погодой крупными шагами. Шум не становится периодическим.
export class CloudLattice {
  private table: Fbo | null = null
  private failed = false
  private origins = new Float32Array(24)

  update(
    gl: WebGL2RenderingContext,
    program: Program,
    tri: FullscreenTri,
    wind: Wind,
    seed: number,
    aspect: number,
  ) {
    // Для портретной карточки первая октава занимает менее 21 ячейки
    // по каждой оси. С учётом поворота, масштаба 2.03 и запаса на сдвиг
    // в 3 ячейки обе октавы помещаются в квадрат 96x96.
    if (this.failed || aspect > 1) return
    // Не теряем точность индекса на машинах с многомесячным аптаймом.
    for (let i = 0; i < 3; i++) {
      if (Math.abs(wind.cloudX[i]!) > 1e6 || Math.abs(wind.cloudY[i]!) > 1e6) return
    }
    let dirty = !this.table
    if (!this.table) {
      try {
        this.table = createFbo(gl, 96, 1152, 'rgba32f', true, false)
      } catch {
        this.failed = true
        return
      }
    }
    for (let i = 0; i < 3; i++) {
      const x = seed - wind.cloudX[i]! * aspect
      const y = seed - wind.cloudY[i]!
      for (let k = 0; k < 2; k++) {
        const j = i * 8 + k * 4
        const a = k ? x + 3 : x * 0.42 + 4
        const b = k ? y + 6 : y * 0.42 + 5
        if (
          !dirty &&
          Math.abs(a - this.origins[j]! - 48) < 3 &&
          Math.abs(b - this.origins[j + 1]! - 48) < 3
        )
          continue
        this.origins[j] = Math.floor(a) - 48
        this.origins[j + 1] = Math.floor(b) - 48
        this.origins[j + 2] = Math.floor((a * 0.8 - b * 0.6) * 2.03) - 48
        this.origins[j + 3] = Math.floor((a * 0.6 + b * 0.8) * 2.03) - 48
        dirty = true
      }
    }
    if (dirty) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.table.fb)
      gl.viewport(0, 0, 96, 1152)
      gl.scissor(0, 0, 96, 1152)
      program.use(gl)
      program.v2arr(gl, 'uOrigins[0]', this.origins)
      drawFullscreenTri(gl, tri)
    }
    return this.table.tex
  }

  bind(gl: WebGL2RenderingContext, clouds: Program, tex: WebGLTexture | undefined, fallback: WebGLTexture) {
    clouds.tex(gl, 'uLattice', tex ?? fallback, 1)
    clouds.f1(gl, 'uUseLattice', tex ? 1 : 0)
    if (tex) clouds.v2arr(gl, 'uOrigins[0]', this.origins)
  }

  dispose(gl: WebGL2RenderingContext) {
    deleteFbo(gl, this.table)
    this.table = null
  }
}
