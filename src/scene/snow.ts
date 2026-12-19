export interface SnowCover {
  roofCm: number
  branchesCm: number
  snowfallCm: number
  observedHours: number
  drip: number
}

export const bare: SnowCover = { roofCm: 0, branchesCm: 0, snowfallCm: 0, observedHours: 0, drip: 0 }

export type SurfaceHour = { tempC: number; snowCm?: number; rainMm?: number; windMs?: number }

// Модель удержания свежего снега. На ветках меньше места и быстрее осыпается снег.
// Потери считаются по градусо-часам последовательно, до следующей порции осадков.
export function snowCover(samples: Map<number, SurfaceHour>, now: number, tempC: number): SnowCover {
  let roof = 0,
    branches = 0,
    total = 0,
    observed = 0
  for (let age = 167; age >= 0; age--) {
    const sample = samples.get(now - age)
    if (!sample) continue
    const { snowCm, tempC: t } = sample
    const thaw = Math.max(0, t)
    const fresh = snowCm ?? 0
    if (snowCm !== undefined) observed++
    total += fresh
    // Плавно убираем вклад самого старого дня на границе окна.
    const settled = fresh * Math.max(0, 1 - thaw / 4) * Math.min(1, (168 - age) / 24)
    roof = Math.min(16, Math.max(0, roof * 0.998 - thaw * 0.085) + settled * 0.87)
    branches = Math.min(6, Math.max(0, branches * 0.988 - thaw * 0.135) + settled * 0.58)
  }
  return {
    roofCm: roof,
    branchesCm: branches,
    snowfallCm: total,
    observedHours: observed,
    drip: tempC > 0 && roof > 0.05 ? Math.min(1, tempC / 5) * Math.min(1, roof) : 0,
  }
}

export function demoSnow(tempC: number, depthM = 0, rate = 0): SnowCover {
  const depth = Math.max(0, depthM * 100, rate * 2)
  const cover = snowCover(new Map([[0, { tempC, snowCm: depth }]]), 0, tempC)
  return { ...cover, snowfallCm: 0, observedHours: 0 }
}
