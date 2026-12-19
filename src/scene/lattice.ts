import {
  createFbo,
  deleteFbo,
  drawFullscreenTri,
  type Fbo,
  type FullscreenTri,
  type Program,
} from './gl.ts'
import type { Wind } from './wind.ts'

const TILE_SIZE = 96
const TILE_COUNT = 15
const FOG_TILE = 12

// По четыре окна на слой: две октавы деформации и две плотности.
// Атлас движется за погодой крупными шагами. Шум не становится периодическим.
export class CloudLattice {
  private table: Fbo | null = null
  private failed = false
  private origins = new Float32Array(TILE_COUNT * 2)
  private fogReady = false
  private uploads = new WeakSet<Program>()

  update(
    gl: WebGL2RenderingContext,
    program: Program,
    tri: FullscreenTri,
    wind: Wind,
    seed: number,
    aspect: number,
    fog: boolean,
  ) {
    // Для портретной карточки первая октава занимает менее 21 ячейки
    // по каждой оси. С учётом поворота, масштаба 2.03 и запаса на сдвиг
    // в 3 ячейки обе октавы помещаются в квадрат 96x96.
    if (this.failed || aspect > 1) return
    // Не теряем точность индекса на машинах с многомесячным аптаймом.
    for (let i = 0; i < 3; i++) {
      if (Math.abs(wind.cloudX[i]!) > 1e6 || Math.abs(wind.cloudY[i]!) > 1e6) return
    }
    const initializing = !this.table
    let dirtyTiles = initializing ? (1 << TILE_COUNT) - 1 : 0
    if (!this.table) {
      try {
        this.table = createFbo(gl, TILE_SIZE, TILE_SIZE * TILE_COUNT, 'rgba32f', true, false)
      } catch {
        this.failed = true
        return
      }
    }
    for (let i = 0; i < 3; i++) {
      const x = seed - wind.cloudX[i]! * aspect
      const y = seed - wind.cloudY[i]!
      for (let k = 0; k < 2; k++) {
        const tile = i * 4 + k * 2
        const a = k ? x + 3 : x * 0.42 + 4
        const b = k ? y + 6 : y * 0.42 + 5
        if (
          !initializing &&
          Math.abs(a - this.origins[tile * 2]! - TILE_SIZE / 2) < 3 &&
          Math.abs(b - this.origins[tile * 2 + 1]! - TILE_SIZE / 2) < 3
        )
          continue
        dirtyTiles |= this.setOrigin(tile, Math.floor(a), Math.floor(b))
        dirtyTiles |= this.setOrigin(
          tile + 1,
          Math.floor((a * 0.8 - b * 0.6) * 2.03),
          Math.floor((a * 0.6 + b * 0.8) * 2.03),
        )
      }
    }
    // Три октавы тумана занимают хвост общей таблицы. В видимой части
    // экрана высота поля до поворота составляет около 11 ячеек.
    if (fog) {
      let x = 1.75 - wind.dx * 0.022
      let y = 12.4 + wind.dz * 0.019
      if (
        !this.fogReady ||
        Math.abs(x - this.origins[FOG_TILE * 2]! - TILE_SIZE / 2) > 2 ||
        Math.abs(y - this.origins[FOG_TILE * 2 + 1]! - TILE_SIZE / 2) > 2
      ) {
        for (let tile = FOG_TILE; tile < TILE_COUNT; tile++) {
          dirtyTiles |= this.setOrigin(tile, Math.round(x), Math.round(y))
          const next = (0.8 * x - 0.6 * y) * 2.03
          y = (0.6 * x + 0.8 * y) * 2.03
          x = next
        }
        this.fogReady = true
      }
    }
    if (dirtyTiles) {
      this.uploads = new WeakSet()
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.table.fb)
      gl.viewport(0, 0, TILE_SIZE, TILE_SIZE * TILE_COUNT)
      program.use(gl)
      program.v2arr(gl, 'uOrigins[0]', this.origins)
      // Соседние полосы объединяем. Полный viewport сохраняет координаты
      // gl_FragCoord, по которым шейдер выбирает номер полосы.
      for (let tile = 0; tile < TILE_COUNT;) {
        if (!(dirtyTiles & (1 << tile))) {
          tile++
          continue
        }
        const first = tile++
        while (tile < TILE_COUNT && (dirtyTiles & (1 << tile))) tile++
        gl.scissor(0, first * TILE_SIZE, TILE_SIZE, (tile - first) * TILE_SIZE)
        drawFullscreenTri(gl, tri)
      }
    }
    return this.table.tex
  }

  private setOrigin(tile: number, x: number, y: number): number {
    const index = tile * 2
    const left = x - TILE_SIZE / 2
    const bottom = y - TILE_SIZE / 2
    if (this.origins[index] === left && this.origins[index + 1] === bottom) return 0
    this.origins[index] = left
    this.origins[index + 1] = bottom
    return 1 << tile
  }

  bind(
    gl: WebGL2RenderingContext,
    clouds: Program,
    tex: WebGLTexture | undefined,
    fallback: WebGLTexture,
    unit = 1,
  ) {
    clouds.tex(gl, 'uLattice', tex ?? fallback, unit)
    clouds.f1(gl, 'uUseLattice', tex ? 1 : 0)
    if (tex && !this.uploads.has(clouds)) {
      clouds.v2arr(gl, 'uOrigins[0]', this.origins)
      this.uploads.add(clouds)
    }
  }

  dispose(gl: WebGL2RenderingContext) {
    deleteFbo(gl, this.table)
    this.table = null
  }
}
