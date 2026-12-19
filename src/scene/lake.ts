import type { WeatherSnapshot } from '../data/types.ts'

import { demoSnow, snowCover, type SnowCover, type SurfaceHour } from './snow.ts'

import { natureState, type Nature } from './nature.ts'

export interface LakeState {
  nature: Nature
  snow: SnowCover
  ice: number
  hours: number
  daily: (number | null)[]
}

type Reading = SurfaceHour & { t: number }
type Weather = Pick<
  WeatherSnapshot,
  'source' | 'lat' | 'lon' | 'asOf' | 'tempC' | 'temperatureHistory' | 'stale'
> &
  Partial<
    Pick<
      WeatherSnapshot,
      'snowDepthM' | 'snowCmH' | 'windMs' | 'rainMmH' | 'precipMmH' | 'code' | 'visibilityM' | 'tzOffsetSec'
    >
  >
type Cache = Pick<Storage, 'getItem' | 'setItem'>
const hours = 7 * 24

// Демо и первый запуск без архива сохраняют мгновенную реакцию сцены.
export function lakeIce(tempC: number): number {
  return Math.max(0, Math.min(1, -tempC / 12))
}

// Считаем при получении данных. Каждый час учитывается один раз, независимо от частоты опроса.
export function lakeState(s: Weather, storage?: Cache): LakeState {
  const demo = s.source === 'mock' || s.source === 'synthetic'
  const local = new Date((s.asOf + (s.tzOffsetSec ?? 0)) * 1000)
  const key = 'weather-scene.lake.v1.' + [s.source, s.lat.toFixed(3), s.lon.toFixed(3)].join('.')
  const now = Math.floor(s.asOf / 3600)
  const samples = new Map<number, SurfaceHour>()
  function add(point: Reading) {
    if (
      !point ||
      !Number.isFinite(point.t) ||
      point.t > s.asOf ||
      !Number.isFinite(point.tempC) ||
      Math.abs(point.tempC) > 100
    )
      return
    const hour = Math.floor(point.t / 3600)
    if (now - hour >= hours) return
    const sample: SurfaceHour = { tempC: point.tempC }
    if (typeof point.snowCm === 'number' && Number.isFinite(point.snowCm) && point.snowCm >= 0)
      sample.snowCm = point.snowCm
    for (const field of ['rainMm', 'windMs'] as const) {
      const value = point[field]
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) sample[field] = value
    }
    samples.set(hour, sample)
  }
  if (!demo)
    try {
      storage ??= window.localStorage
      const cached: unknown = JSON.parse(storage.getItem(key) || '[]')
      if (Array.isArray(cached)) cached.slice(-hours).forEach(add)
    } catch {
      /* Данные провайдера работают и без локального хранилища. */
    }
  s.temperatureHistory?.forEach(add)
  const current: Reading = { t: s.asOf, tempC: s.tempC }
  // Архив Open-Meteo содержит сумму за прошедший час. Не добавляем поверх неё
  // текущую скорость. У OWM хранится одно наблюдение за час даже при частых опросах.
  const cm = s.source === 'owm' ? s.snowCmH : samples.get(now)?.snowCm
  if (cm !== undefined) current.snowCm = cm
  const rain = s.source === 'owm' || demo ? s.rainMmH : samples.get(now)?.rainMm
  if (rain !== undefined) current.rainMm = rain
  const wind = s.windMs ?? samples.get(now)?.windMs
  if (wind !== undefined) current.windMs = wind
  add(current)
  const nature = natureState(samples, now, local, s.lat, s)
  if (demo)
    return {
      nature,
      ice: lakeIce(s.tempC),
      hours: 0,
      daily: [],
      snow: demoSnow(s.tempC, s.snowDepthM ?? 0, s.snowCmH),
    }
  if (!s.stale && storage) {
    try {
      storage.setItem(
        key,
        JSON.stringify(Array.from(samples, ([h, reading]) => ({ t: h * 3600, ...reading }))),
      )
    } catch {
      /* Квота браузера не должна прерывать прогноз. */
    }
  }

  // Семь скользящих суток. Последние сутки влияют сильнее, период полураспада веса 72 ч.
  // Пропуски не считаем нулём. Положительные температуры компенсируют накопленный холод.
  let sum = 0,
    weight = 0
  const daily: (number | null)[] = []
  for (let day = 6; day >= 0; day--) {
    let total = 0,
      count = 0
    for (let age = day * 24; age < (day + 1) * 24; age++) {
      const value = samples.get(now - age)?.tempC
      if (value === undefined) continue
      const w = 2 ** (-age / 72)
      sum += w * value
      weight += w
      total += value
      count++
    }
    daily.push(count ? total / count : null)
  }
  return {
    nature,
    snow: snowCover(samples, now, s.tempC),
    ice: lakeIce(weight ? sum / weight : s.tempC),
    hours: samples.size,
    daily,
  }
}
