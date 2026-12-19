import { clamp01, gustNoise, windVector } from '../core/math.ts'
import type { SceneParams } from '../data/types.ts'

// Оси экрана: восток вправо, юг к зрителю. Путь в метрах интегрируем
// по кадрам: смена направления не должна поворачивать уже пройденный путь.
export class Wind {
  x = 0
  depth = 0
  dx = 0
  dz = 0
  cloudX = [0, 0, 0]
  cloudY = [0, 0, 0]
  gust = 0
  speed = 0

  advance(
    p: Pick<SceneParams, 'windDirDeg' | 'windNorm' | 'gustNorm'>,
    time: number,
    dt: number,
    seed: number,
    reduced: boolean,
    cloudSpeed: readonly number[],
  ) {
    const base = 25 * clamp01(p.windNorm)
    const peak = Math.max(base, 35 * clamp01(p.gustNorm))
    this.gust = reduced ? 0 : gustNoise(time, seed % 4096) * (peak - base)
    this.speed = base + this.gust
    const dir = windVector(p.windDirDeg)
    this.x = Math.abs(dir.x) < 1e-8 ? 0 : dir.x * this.speed
    this.depth = Math.abs(dir.y) < 1e-8 ? 0 : dir.y * this.speed
    const elapsed = Math.max(0, Math.min(dt, 0.1))
    this.dx += elapsed * this.x
    this.dz += elapsed * this.depth
    // Воздух на высоте продолжает медленно двигаться при наземном штиле.
    for (let i = 0; i < 3; i++) {
      const d = elapsed * (cloudSpeed[i]! + this.gust * 0.008)
      this.cloudX[i] = this.cloudX[i]! + dir.x * d
      this.cloudY[i] = this.cloudY[i]! - dir.y * d
    }
  }
}
