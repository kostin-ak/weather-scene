import { clamp01 } from '../core/math.ts'
import type { SurfaceHour } from './snow.ts'

export const dormant = {
  bloom: 0,
  autumn: 0,
  litter: 0,
  leafFall: 0,
  birds: 0,
  puddles: 0,
  rainfallMm: 0,
  rainHours: 0,
  heatDays: 0,
}
export type Nature = typeof dormant

// Считается только при получении снимка. Окно в 168 часов заканчивается текущим часом.
export function natureState(
  samples: ReadonlyMap<number, SurfaceHour>,
  now: number,
  local: Date,
  latitude: number,
  weather: { tempC: number; windMs?: number; precipMmH?: number; visibilityM?: number; code?: number },
): Nature {
  const month = ((local.getUTCMonth() + (latitude < 0 ? 6 : 0)) % 12) + 1
  const spring = month >= 3 && month <= 6
  const autumn = month >= 8 && month <= 11
  let heat = 0,
    frost = 0,
    chill = 0,
    shed = 0,
    water = 0,
    rain = 0,
    rainHours = 0,
    calm = 0
  for (let age = 167; age >= 0; age--) {
    const observation = samples.get(now - age)
    if (!observation) {
      // Даже при разрыве наблюдений старые лужи не сохраняются неделями.
      water *= 0.94
      continue
    }
    const { tempC: t, rainMm, windMs } = observation
    const wind = windMs ?? 0
    const wet = rainMm ?? 0
    if (rainMm !== undefined) {
      rain += wet
      rainHours++
    }
    // Сток, испарение и впитывание. На морозе вода остаётся под ледяной коркой.
    if (t > 0) water = Math.max(0, water * 0.95 - 0.045 - 0.009 * t - 0.014 * wind)
    if (t > 0) water = Math.min(6, water + 0.78 * wet)
    heat += Math.max(0, Math.min(t, 25) - 5) / 24
    if (age < 72) frost += Math.max(0, -t) * (1 - age / 72)
    const cool = clamp01((16 - t) / 13)
    chill += cool
    shed += cool * (0.16 + Math.min(1, wind / 9) + Math.min(0.65, wet / 4)) * (1 - age / 200)
    if (
      age < 72 &&
      t >= 5 &&
      t <= 29 &&
      windMs !== undefined &&
      wind < 9 &&
      rainMm !== undefined &&
      wet < 0.3
    )
      calm++
  }
  const breeze = weather.windMs ?? 0
  const temp = weather.tempC
  const mild = clamp01((calm - 12) / 38)
  const leaves = autumn ? clamp01((chill - 9) / 62) : 0
  const litter = leaves * clamp01(shed / 42)
  const safe =
    temp >= 4 &&
    temp < 32 &&
    breeze < 10 &&
    (weather.visibilityM ?? 0) > 2500 &&
    (weather.precipMmH ?? 0) < 0.25 &&
    (weather.code ?? 0) < 95
  return {
    heatDays: heat,
    rainHours,
    rainfallMm: rain,
    bloom: spring ? clamp01((heat - 14) / 43) * clamp01(1 - frost / 60) * clamp01((temp + 4) / 7) : 0,
    autumn: leaves * (1 - 0.25 * litter),
    litter,
    leafFall: leaves * clamp01(0.1 + breeze / 9) * clamp01((temp + 5) / 6),
    birds: safe ? mild * (spring || autumn ? 1 : month === 7 ? 0.65 : 0) : 0,
    puddles: temp > 0 ? clamp01(water / 3) : 0,
  }
}
