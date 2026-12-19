export interface BodyScreen {
  x: number
  y: number
  onScreen: boolean
}

/** Стилизованный путь над дальней грядой, правее показаний температуры.
 * Положение в кадре и астрономическая видимость вычисляются раздельно.
 */
export function projectBody(
  elevationDeg: number,
  azimuthDeg: number,
  camAzimuthDeg: number,
  horizonY: number,
): BodyScreen {
  const azimuth = ((azimuthDeg - camAzimuthDeg + 540) % 360) - 180
  const x = 0.69 + 0.22 * Math.tanh(azimuth / 91)
  const ridge = horizonY + 0.115
  const y = ridge + (0.95 - ridge) * Math.min(1, elevationDeg / 78)
  return { x, y, onScreen: elevationDeg >= 0 }
}

export function cameraAzimuthFor(latitude: number): number {
  return latitude >= 0 ? 180 : 0
}

export const SUN_RADIUS = 0.026
export const MOON_RADIUS = 0.023
