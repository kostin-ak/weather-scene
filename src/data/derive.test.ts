import { describe, expect, it } from 'vitest'
import {
  buildSceneFrame,
  deriveTargetParams,
  lerpAngle,
  mergeParams,
  sampleHourly,
  splitParams,
  SMOOTHED_KEYS,
  SMOOTH_TAU,
  windDriftVector,
} from './derive.ts'
import { SpringBank } from './smoother.ts'
import type { HourlyPoint, SceneParams, WeatherSnapshot } from './types.ts'
import { precipIntensityNorm, snowFraction, hpaToMmHg, dewPointFromHumidity } from '../core/math.ts'
import { expandScenario, type ScenarioFile } from './providers/mock.ts'

/**
 * Тесты производного слоя.
 *
 * Здесь проверяется то, что нельзя увидеть глазами: согласованность
 * параметров между собой. Именно в этом слое жил баг «солнце над горизонтом,
 * но night=1 и видны звёзды» — по отдельности каждое значение выглядело
 * правдоподобно, а вместе они давали чёрный кадр.
 */

const TZ = 0

function hourlyPoint(t: number, over: Partial<HourlyPoint> = {}): HourlyPoint {
  return {
    t,
    tempC: 10,
    feelsLikeC: 9,
    dewPointC: 6,
    precipMmH: 0,
    snowMix: 0,
    precipProb: 0.1,
    cloud: 0.3,
    visibilityM: 20000,
    windMs: 3,
    windDirDeg: 240,
    gustMs: 5,
    code: 1,
    uvIndex: 2,
    ...over,
  }
}

function snapshot(over: Partial<WeatherSnapshot> = {}): WeatherSnapshot {
  const base: WeatherSnapshot = {
    asOf: 1_770_000_000,
    tzOffsetSec: TZ,
    lat: 50,
    lon: 0,
    locationName: 'Демо',
    source: 'mock',
    stale: false,
    tempC: 12,
    feelsLikeC: 11,
    dewPointC: 8,
    pressureHpa: 1013,
    humidity: 0.7,
    windMs: 4,
    windDirDeg: 240,
    gustMs: 7,
    visibilityM: 20000,
    uvIndex: 3,
    shortwaveWm2: 500,
    cape: 0,
    snowDepthM: null,
    freezingLevelM: null,
    cloudLow: 0.3,
    cloudMid: 0.2,
    cloudHigh: 0.1,
    cloudTotal: 0.4,
    precipMmH: 0,
    rainMmH: 0,
    snowCmH: 0,
    precipProb: 0.1,
    snowMix: 0,
    code: 1,
    isDay: true,
    sunrise: 1_769_990_000,
    sunset: 1_770_030_000,
    moonrise: null,
    moonset: null,
    moonPhase: 0.4,
    hourly: [],
    daily: [],
  }
  return { ...base, ...over }
}

const DERIVE_INPUT = (s: WeatherSnapshot, now: number) => ({
  snapshot: s,
  now,
  lat: s.lat,
  lon: s.lon,
})

describe('lerpAngle', () => {
  it('идёт кратчайшей дугой через ноль', () => {
    // 350° → 10° это +20°, а не -340°.
    expect(lerpAngle(350, 10, 0.5)).toBeCloseTo(0, 5)
    expect(lerpAngle(350, 10, 0.25)).toBeCloseTo(355, 5)
  })

  it('крайние значения совпадают с аргументами', () => {
    expect(lerpAngle(30, 300, 0)).toBeCloseTo(30, 5)
    expect(lerpAngle(30, 300, 1)).toBeCloseTo(300, 5)
  })

  it('результат всегда в 0..360', () => {
    for (let a = 0; a < 360; a += 17) {
      for (let b = 0; b < 360; b += 23) {
        for (const t of [0, 0.25, 0.5, 0.75, 1]) {
          const v = lerpAngle(a, b, t)
          expect(v).toBeGreaterThanOrEqual(0)
          expect(v).toBeLessThan(360)
        }
      }
    }
  })

  it('никогда не проходит через противоположную сторону', () => {
    // От 10° до 350° кратчайший путь — через 0°, значит середина около 0/360.
    const mid = lerpAngle(10, 350, 0.5)
    expect(mid > 270 || mid < 90).toBe(true)
  })
})

describe('sampleHourly', () => {
  const t0 = 1_770_000_000
  const hourly = [
    hourlyPoint(t0, { tempC: 0, cloud: 0 }),
    hourlyPoint(t0 + 3600, { tempC: 10, cloud: 1 }),
    hourlyPoint(t0 + 7200, { tempC: 20, cloud: 0.5 }),
  ]

  it('интерполирует между точками', () => {
    const s = sampleHourly(snapshot({ hourly }), t0 + 1800)!
    expect(s.tempC).toBeCloseTo(5, 5)
    expect(s.cloud).toBeCloseTo(0.5, 5)
  })

  it('на границах возвращает крайние точки (плоская экстраполяция)', () => {
    expect(sampleHourly(snapshot({ hourly }), t0 - 99999)!.tempC).toBe(0)
    expect(sampleHourly(snapshot({ hourly }), t0 + 99999)!.tempC).toBe(20)
  })

  it('пустой массив даёт null, одиночная точка — саму себя', () => {
    expect(sampleHourly(snapshot({ hourly: [] }), t0)).toBeNull()
    const one = [hourlyPoint(t0, { tempC: 7 })]
    expect(sampleHourly(snapshot({ hourly: one }), t0 + 5000)!.tempC).toBe(7)
  })

  it('между сухим и снежным часом меняется количество снега', () => {
    const hourly = [
      hourlyPoint(t0, { precipMmH: 0, snowMix: 0 }),
      hourlyPoint(t0 + 3600, { precipMmH: 4, snowMix: 1 }),
    ]
    const h = sampleHourly(snapshot({ hourly }), t0 + 1800)
    expect(h?.precipMmH).toBe(2)
    expect(h?.snowMix).toBe(1)
  })

  it('код погоды переключается на середине интервала, а не интерполируется', () => {
    const h = [hourlyPoint(t0, { code: 0 }), hourlyPoint(t0 + 3600, { code: 65 })]
    expect(sampleHourly(snapshot({ hourly: h }), t0 + 1000)!.code).toBe(0)
    expect(sampleHourly(snapshot({ hourly: h }), t0 + 3000)!.code).toBe(65)
  })

  it('направление ветра интерполируется по кратчайшей дуге', () => {
    const h = [
      hourlyPoint(t0, { windDirDeg: 350 }),
      hourlyPoint(t0 + 3600, { windDirDeg: 10 }),
    ]
    const mid = sampleHourly(snapshot({ hourly: h }), t0 + 1800)!.windDirDeg
    expect(mid > 355 || mid < 5).toBe(true)
  })
})

describe('нормализации', () => {
  it('precipIntensityNorm монотонна и ограничена 0..1', () => {
    let prev = precipIntensityNorm(0)
    expect(prev).toBe(0)
    for (let mm = 0.1; mm <= 200; mm += 0.7) {
      const v = precipIntensityNorm(mm)
      expect(v).toBeGreaterThanOrEqual(prev)
      expect(v).toBeLessThanOrEqual(1)
      prev = v
    }
  })

  it('морось, дождь и ливень попадают в разные участки шкалы', () => {
    const drizzle = precipIntensityNorm(0.3)
    const rain = precipIntensityNorm(4)
    const heavy = precipIntensityNorm(20)
    expect(drizzle).toBeLessThan(0.35)
    expect(rain).toBeGreaterThan(drizzle)
    expect(rain).toBeLessThan(0.85)
    expect(heavy).toBeGreaterThan(rain)
  })

  it('отрицательные и нечисловые осадки дают ноль', () => {
    expect(precipIntensityNorm(-5)).toBe(0)
    expect(precipIntensityNorm(Number.NaN)).toBe(0)
  })

  it('snowFraction: тёплый дождь 0, холодный снег 1', () => {
    expect(snowFraction(0, 5, 10)).toBeCloseTo(0, 5)
    expect(snowFraction(3.5, 5, -10)).toBeCloseTo(1, 3)
    expect(snowFraction(1.4, 5, -10)).toBeCloseTo(0.4, 3)
  })

  it('snowFraction при отсутствии осадков определяется температурой', () => {
    expect(snowFraction(0, 0, 15)).toBe(0)
    expect(snowFraction(0, 0, -15)).toBe(1)
  })

  it('hpaToMmHg: нормальное давление даёт бытовое значение', () => {
    expect(hpaToMmHg(1013.25)).toBeCloseTo(760, 0)
    expect(hpaToMmHg(1000)).toBeCloseTo(750, 0)
  })

  it('dewPointFromHumidity: при 100% влажности точка росы равна температуре', () => {
    expect(dewPointFromHumidity(15, 1)).toBeCloseTo(15, 1)
    expect(dewPointFromHumidity(-5, 1)).toBeCloseTo(-5, 1)
  })

  it('dewPointFromHumidity всегда не выше температуры', () => {
    for (let t = -30; t <= 45; t += 5) {
      for (const h of [0.05, 0.3, 0.6, 0.9, 1]) {
        expect(dewPointFromHumidity(t, h)).toBeLessThanOrEqual(t + 0.01)
      }
    }
  })
})

describe('deriveTargetParams', () => {
  const now = 1_770_000_000

  it('все параметры конечны и в своих диапазонах', () => {
    const p = deriveTargetParams(DERIVE_INPUT(snapshot(), now))
    for (const key of SMOOTHED_KEYS) {
      const v = p[key]
      expect(Number.isFinite(v), `${key} должно быть конечным`).toBe(true)
      if (key !== 'windDirDeg') {
        expect(v, `${key}=${String(v)} вне 0..1`).toBeGreaterThanOrEqual(0)
        expect(v, `${key}=${String(v)} вне 0..1`).toBeLessThanOrEqual(1)
      } else {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThan(360)
      }
    }
  })

  it('daylight согласован с solarElevation', () => {
    // Это ровно то свойство, нарушение которого давало чёрный кадр:
    // солнце над горизонтом обязано означать дневной свет.
    for (const hour of [0, 3, 6, 9, 12, 15, 18, 21]) {
      const t = now + hour * 3600
      const p = deriveTargetParams(DERIVE_INPUT(snapshot(), t))
      if (p.solarElevation > 2) expect(p.daylight).toBe(1)
      if (p.solarElevation < -6) expect(p.daylight).toBe(0)
    }
  })

  it('stormNorm растёт с CAPE и ненулевой при грозовом коде', () => {
    const calm = deriveTargetParams(DERIVE_INPUT(snapshot({ cape: 0, code: 1 }), now))
    const stormy = deriveTargetParams(DERIVE_INPUT(snapshot({ cape: 2500, code: 96 }), now))
    expect(calm.stormNorm).toBeCloseTo(0, 5)
    expect(stormy.stormNorm).toBeCloseTo(1, 3)
  })

  it('fogNorm высок при плохой видимости и нулевой при хорошей', () => {
    const clear = deriveTargetParams(DERIVE_INPUT(snapshot({ visibilityM: 40000 }), now))
    const foggy = deriveTargetParams(DERIVE_INPUT(snapshot({ visibilityM: 60 }), now))
    expect(clear.fogNorm).toBeCloseTo(0, 5)
    expect(foggy.fogNorm).toBeCloseTo(1, 5)
  })

  it('сцена использует текущую погоду при наличии прогноза', () => {
    const s = snapshot({ code: 45, precipMmH: 0, visibilityM: 40000,
      hourly: [hourlyPoint(now, { code: 95, precipMmH: 8, windMs: 25 })] })
    const p = deriveTargetParams(DERIVE_INPUT(s, now))
    expect(p.fogNorm).toBe(0.6)
    expect(p.stormNorm).toBe(0)
    expect(p.precipNorm).toBe(0)
    expect(p.windNorm).toBe(s.windMs / 25)
  })

  it('код тумана поднимает fogNorm даже без данных о видимости', () => {
    const p = deriveTargetParams(
      DERIVE_INPUT(snapshot({ code: 45, visibilityM: 20000 }), now),
    )
    expect(p.fogNorm).toBeGreaterThan(0.5)
  })

  it('coldFactor и heatFactor взаимоисключающи', () => {
    const cold = deriveTargetParams(DERIVE_INPUT(snapshot({ tempC: -20 }), now))
    const hot = deriveTargetParams(DERIVE_INPUT(snapshot({ tempC: 45 }), now))
    const mild = deriveTargetParams(DERIVE_INPUT(snapshot({ tempC: 15 }), now))
    expect(cold.coldFactor).toBeCloseTo(1, 3)
    expect(cold.heatFactor).toBe(0)
    expect(hot.heatFactor).toBeCloseTo(1, 3)
    expect(hot.coldFactor).toBe(0)
    expect(mild.coldFactor).toBe(0)
    expect(mild.heatFactor).toBe(0)
  })

  it('heatFactor нарастает плавно внутри диапазона, а не скачком', () => {
    // 40 °C лежит МЕЖДУ краями 28 и 42, поэтому значение обязано быть
    // промежуточным. Ровно 1 здесь было бы признаком ступеньки.
    const veryHot = deriveTargetParams(DERIVE_INPUT(snapshot({ tempC: 40 }), now))
    expect(veryHot.heatFactor).toBeGreaterThan(0.85)
    expect(veryHot.heatFactor).toBeLessThan(0.99)

    const warm = deriveTargetParams(DERIVE_INPUT(snapshot({ tempC: 33 }), now))
    expect(warm.heatFactor).toBeGreaterThan(0)
    expect(warm.heatFactor).toBeLessThan(veryHot.heatFactor)
  })

  it('condensation максимален, когда точка росы равна температуре', () => {
    const saturated = deriveTargetParams(
      DERIVE_INPUT(snapshot({ tempC: 10, dewPointC: 10 }), now),
    )
    const dry = deriveTargetParams(
      DERIVE_INPUT(snapshot({ tempC: 10, dewPointC: -10 }), now),
    )
    expect(saturated.condensation).toBeCloseTo(1, 5)
    expect(dry.condensation).toBe(0)
  })

  it('облачность ограничена 0..1 даже при рассогласованных слоях', () => {
    const p = deriveTargetParams(
      DERIVE_INPUT(snapshot({ cloudLow: 1, cloudMid: 1, cloudHigh: 1, cloudTotal: 1 }), now),
    )
    expect(p.cloudTotal).toBeLessThanOrEqual(1)
    expect(p.cloudTotal).toBeGreaterThanOrEqual(0)
  })

  it('при отсутствии shortwave солнце оценивается через daylight и облачность', () => {
    const day = deriveTargetParams(
      DERIVE_INPUT(snapshot({ shortwaveWm2: 0, cloudTotal: 0 }), 1_770_020_000),
    )
    expect(day.sunStrength).toBeGreaterThanOrEqual(0)
    expect(day.sunStrength).toBeLessThanOrEqual(1)
  })
})

describe('split / merge params', () => {
  it('split покрывает все сглаживаемые ключи, merge восстанавливает их', () => {
    const p = deriveTargetParams(DERIVE_INPUT(snapshot(), 1_770_000_000))
    const { smoothed, direct } = splitParams(p)

    for (const key of SMOOTHED_KEYS) {
      expect(smoothed[key], `потерян ключ ${key}`).toBeTypeOf('number')
      expect(SMOOTH_TAU[key], `нет τ для ${key}`).toBeGreaterThan(0)
    }

    const back = mergeParams(smoothed, direct)
    for (const key of SMOOTHED_KEYS) {
      if (key === 'windDirDeg') continue
      expect(back[key]).toBeCloseTo(p[key], 10)
    }
    expect(back.solarElevation).toBeCloseTo(p.solarElevation, 10)
    expect(back.localHours).toBeCloseTo(p.localHours, 10)
  })

  it('merge нормализует направление ветра в 0..360', () => {
    const p = deriveTargetParams(DERIVE_INPUT(snapshot(), 1_770_000_000))
    const { smoothed, direct } = splitParams(p)
    smoothed['windDirDeg'] = 725 // пружина могла уйти за оборот
    const back = mergeParams(smoothed, direct)
    expect(back.windDirDeg).toBeGreaterThanOrEqual(0)
    expect(back.windDirDeg).toBeLessThan(360)
    expect(back.windDirDeg).toBeCloseTo(5, 5)
  })
})

describe('SpringBank: сглаживание без скачков', () => {
  it('резкая смена погоды не даёт разрыва больше допустимого за кадр', () => {
    const springs = new SpringBank()
    const calm = deriveTargetParams(DERIVE_INPUT(snapshot({ precipMmH: 0 }), 1_770_000_000))
    const storm = deriveTargetParams(DERIVE_INPUT(snapshot({ precipMmH: 25 }), 1_770_000_000))

    const { smoothed: a } = splitParams(calm)
    springs.snapAll(a)
    const { smoothed: b } = splitParams(storm)
    for (const key of SMOOTHED_KEYS) springs.get(key, SMOOTH_TAU[key], a[key]!).setTarget(b[key]!)

    const dt = 1 / 30
    let prev = springs.value('precipNorm')
    let maxStep = 0
    let framesInTransition = 0
    let entered = false
    for (let i = 0; i < 600; i++) {
      springs.updateAll(dt)
      const cur = springs.value('precipNorm')
      maxStep = Math.max(maxStep, Math.abs(cur - prev))
      if (cur > 0.1) entered = true
      if (entered && cur < 0.9) framesInTransition++
      prev = cur
    }
    // Пик скорости критически демпфированной пружины с τ=2 равен ω/e ≈ 0.74
    // в секунду, то есть ~0.025 на кадр при 30 fps. Порог 0.08 — это
    // запас на численную погрешность, но всё ещё заметно меньше скачка,
    // который глаз прочитал бы как «дёрганье».
    expect(maxStep).toBeLessThan(0.08)
    // И переход обязан занимать много кадров, а не происходить за 2-3.
    expect(framesInTransition).toBeGreaterThan(20)
    // За 20 секунд пружина доходит до цели.
    expect(prev).toBeCloseTo(b['precipNorm']!, 2)
  })

  it('критическое демпфирование: без перерегулирования', () => {
    const springs = new SpringBank()
    springs.get('windNorm', SMOOTH_TAU.windNorm, 0).setTarget(1)
    let max = 0
    for (let i = 0; i < 900; i++) {
      springs.updateAll(1 / 60)
      max = Math.max(max, springs.value('windNorm'))
    }
    expect(max).toBeLessThanOrEqual(1.0001)
    expect(springs.value('windNorm')).toBeCloseTo(1, 4)
  })

  it('ограничение dt защищает от взрыва после спячки', () => {
    const springs = new SpringBank()
    springs.get('cloudTotal', 6, 0).setTarget(1)
    springs.updateAll(3600) // час простоя одним «кадром»
    const v = springs.value('cloudTotal')
    expect(Number.isFinite(v)).toBe(true)
    expect(v).toBeGreaterThanOrEqual(0)
    expect(v).toBeLessThanOrEqual(1.0001)
  })

  it('totalError стремится к нулю', () => {
    const springs = new SpringBank()
    const p = deriveTargetParams(DERIVE_INPUT(snapshot(), 1_770_000_000))
    const { smoothed } = splitParams(p)
    springs.snapAll({ ...smoothed, precipNorm: 0 })
    springs.setTargets(smoothed)
    for (let i = 0; i < 1200; i++) springs.updateAll(1 / 30)
    expect(springs.totalError()).toBeLessThan(0.01)
  })
})

describe('buildSceneFrame: согласованность производных', () => {
  const frameFor = (over: Partial<SceneParams> = {}, snap?: WeatherSnapshot): ReturnType<typeof buildSceneFrame> => {
    const s = snap ?? snapshot()
    const p = deriveTargetParams(DERIVE_INPUT(s, 1_770_000_000))
    Object.assign(p, over)
    return buildSceneFrame({
      params: p,
      snapshot: s,
      now: 1_770_000_000,
      lat: s.lat,
      lon: s.lon,
      width: 380,
      height: 620,
      quality: 1,
    })
  }

  it('солнце над горизонтом ⇒ звёзд нет и daylight=1', () => {
    const f = frameFor({ solarElevation: 4 })
    expect(f.params.daylight).toBe(1)
    expect(f.starVisibility).toBe(0)
  })

  it('солнце глубоко под горизонтом и ясно ⇒ звёзды видны', () => {
    // Луну нужно увести под горизонт явно: она вымывает звёзды, и без этого
    // тест проверял бы не «ясно ли», а «где сейчас луна».
    const f = frameFor({
      solarElevation: -20,
      cloudTotal: 0,
      cloudLow: 0,
      cloudMid: 0,
      cloudHigh: 0,
      moonElevation: -30,
      moonIllum: 0,
    })
    expect(f.starVisibility).toBeGreaterThan(0.95)
  })

  it('яркая луна над горизонтом вымывает звёзды частично', () => {
    const base = {
      solarElevation: -20,
      cloudTotal: 0,
      cloudLow: 0,
      cloudMid: 0,
      cloudHigh: 0,
    }
    const noMoon = frameFor({ ...base, moonElevation: -30, moonIllum: 0 })
    const fullMoon = frameFor({ ...base, moonElevation: 50, moonIllum: 1 })
    expect(fullMoon.starVisibility).toBeLessThan(noMoon.starVisibility)
    // Но не до нуля: в полнолуние слабые звёзды пропадают, яркие остаются.
    expect(fullMoon.starVisibility).toBeGreaterThan(0.2)
  })

  it('сплошная облачность гасит звёзды даже ночью', () => {
    const f = frameFor({ solarElevation: -20, cloudTotal: 1, cloudLow: 1 })
    expect(f.starVisibility).toBeLessThan(0.05)
  })

  it('реальный морозный сценарий даёт заметный иней, а не еле видную кромку', () => {
    /*
     * Регрессия на отзыв «мороз как будто ни на что не влияет». Проверяются
     * входные данные для шейдера: если frostAmount здесь мал, шейдер ничего не
     * спасёт. Условия соответствуют сценарию frost-clear-night.
     */
    const s = snapshot({ tempC: -22, dewPointC: -25, humidity: 0.78, cloudTotal: 0.01 })
    const p = deriveTargetParams({ snapshot: s, now: 1_770_000_000, lat: s.lat, lon: s.lon })
    const f = buildSceneFrame({
      params: p,
      snapshot: s,
      now: 1_770_000_000,
      lat: s.lat,
      lon: s.lon,
      width: 380,
      height: 620,
      quality: 1,
    })
    expect(f.frostAmount).toBeGreaterThan(0.25)
    // Холод должен быть виден и глобальным грейдом, а не только инеем.
    expect(f.gradeStrength).toBeGreaterThan(0.5)
    // При −22 °C иней обязан быть заметно сильнее, чем при лёгком минусе.
    const mild = snapshot({ tempC: -2, dewPointC: -4, humidity: 0.78, cloudTotal: 0.01 })
    const pMild = deriveTargetParams({ snapshot: mild, now: 1_770_000_000, lat: mild.lat, lon: mild.lon })
    const fMild = buildSceneFrame({
      params: pMild,
      snapshot: mild,
      now: 1_770_000_000,
      lat: mild.lat,
      lon: mild.lon,
      width: 380,
      height: 620,
      quality: 1,
    })
    expect(f.frostAmount).toBeGreaterThan(fMild.frostAmount * 2)
  })

  it('иней требует и мороза, и влаги', () => {
    const dryCold = frameFor({ coldFactor: 1, condensation: 0, humidity: 0.3 })
    const wetCold = frameFor({ coldFactor: 1, condensation: 1, humidity: 0.95 })
    const warmWet = frameFor({ coldFactor: 0, condensation: 1, humidity: 0.95 })
    expect(dryCold.frostAmount).toBeLessThan(0.25)
    expect(wetCold.frostAmount).toBeGreaterThan(dryCold.frostAmount)
    expect(warmWet.frostAmount).toBeLessThan(0.05)
  })

  it('без осадков частиц нет, при ливне их много', () => {
    expect(frameFor({ precipNorm: 0 }).particleCount).toBe(0)
    const heavy = frameFor({ precipNorm: 1, snowMix: 0 })
    expect(heavy.particleCount).toBeGreaterThan(600)
  })

  it('бюджет частиц растёт вместе с quality', () => {
    const s = snapshot()
    const build = (quality: number) => {
      const p = deriveTargetParams(DERIVE_INPUT(s, 1_770_000_000))
      p.precipNorm = 1
      return buildSceneFrame({
        params: p,
        snapshot: s,
        now: 1_770_000_000,
        lat: s.lat,
        lon: s.lon,
        width: 380,
        height: 620,
        quality,
      })
    }
    const full = build(1)
    const degraded = build(0)
    expect(full.particleCount).toBeGreaterThan(800)
    expect(degraded.particleCount).toBeLessThan(300)
    expect(full.particleCount).toBeGreaterThan(degraded.particleCount)
  })

  it('снег падает медленнее дождя', () => {
    const rain = frameFor({ precipNorm: 0.8, snowMix: 0 })
    const snow = frameFor({ precipNorm: 0.8, snowMix: 1 })
    expect(snow.particleSpeed).toBeLessThan(rain.particleSpeed)
  })

  it('снег не даёт брызг', () => {
    const snow = frameFor({ precipNorm: 0.9, snowMix: 1, windNorm: 0.5 })
    expect(snow.splashRate).toBeCloseTo(0, 5)
  })

  it('три облачных слоя движутся с разной скоростью (параллакс)', () => {
    const f = frameFor({ windNorm: 0.6, cloudLow: 1, cloudMid: 1, cloudHigh: 1 })
    const [low, mid, high] = f.cloudSpeed
    expect(low!).toBeGreaterThan(mid!)
    expect(mid!).toBeGreaterThan(high!)
    expect(high!).toBeGreaterThan(0)
  })

  it('при штиле облака всё равно слегка дрейфуют', () => {
    const f = frameFor({ windNorm: 0, gustNorm: 0, cloudLow: 0.5 })
    expect(f.cloudSpeed[0]!).toBeGreaterThan(0)
  })

  it('уровень озера фиксирован днём и ночью', () => {
    expect(frameFor({ daylight: 1, solarElevation: 40 }).horizonY).toBe(0.59)
    expect(frameFor({ daylight: 0, solarElevation: -20 }).horizonY).toBe(0.59)
  })

  it('марево только в жару и только при ясном небе', () => {
    expect(frameFor({ heatFactor: 0 }).shimmerStrength).toBe(0)
    expect(frameFor({ heatFactor: 1, cloudTotal: 0 }).shimmerStrength).toBeGreaterThan(0.5)
    expect(frameFor({ heatFactor: 1, cloudTotal: 1 }).shimmerStrength).toBeLessThan(0.1)
  })

  it('частота молний растёт квадратично и равна нулю без грозы', () => {
    expect(frameFor({ stormNorm: 0 }).lightningRate).toBe(0)
    const weak = frameFor({ stormNorm: 0.4 }).lightningRate
    const strong = frameFor({ stormNorm: 1 }).lightningRate
    expect(strong).toBeGreaterThan(weak * 4)
  })

  it('все производные величины конечны и в диапазоне', () => {
    const f = frameFor()
    const checks: Array<[string, number]> = [
      ['frostAmount', f.frostAmount],
      ['glassWetness', f.glassWetness],
      ['dropletDensity', f.dropletDensity],
      ['condensationFilm', f.condensationFilm],
      ['bloomStrength', f.bloomStrength],
      ['shimmerStrength', f.shimmerStrength],
      ['vignette', f.vignette],
      ['starVisibility', f.starVisibility],
      ['sunDiffusion', f.sunDiffusion],
      ['splashRate', f.splashRate],
      ['gradeStrength', f.gradeStrength],
    ]
    for (const [name, v] of checks) {
      expect(Number.isFinite(v), `${name} не конечное`).toBe(true)
      expect(v, `${name}=${String(v)} < 0`).toBeGreaterThanOrEqual(0)
      expect(v, `${name}=${String(v)} > 1`).toBeLessThanOrEqual(1)
    }
    expect(f.particleCount).toBeGreaterThanOrEqual(0)
    expect(Number.isFinite(f.particleSpeed)).toBe(true)
  })
})

describe('windDriftVector: направление дрейфа воздуха', () => {
  /*
   * Таблица четырёх сторон — единственная защита от путаницы со знаком.
   * Метеонаправление означает ОТКУДА дует, и в uv ось y смотрит вверх, поэтому
   * здесь легко получить зеркальную картинку. В шейдере такая ошибка не даёт
   * ни ошибки, ни артефакта — облака просто уезжают не туда, и это списывается
   * на «ветер слабый».
   */
  const cases: Array<[string, number, number, number]> = [
    // [описание, метео-азимут, ожидаемый x, ожидаемый y]
    ['с севера → движется на юг, вниз', 0, 0, -1],
    ['с востока → движется на запад, влево', 90, -1, 0],
    ['с юга → движется на север, вверх', 180, 0, 1],
    ['с запада → движется на восток, вправо', 270, 1, 0],
  ]

  it.each(cases)('%s', (_label, deg, ex, ey) => {
    const v = windDriftVector(deg)
    expect(v.x).toBeCloseTo(ex, 5)
    expect(v.y).toBeCloseTo(ey, 5)
  })

  it('вектор всегда единичный', () => {
    for (let deg = 0; deg < 360; deg += 7) {
      const v = windDriftVector(deg)
      expect(Math.hypot(v.x, v.y)).toBeCloseTo(1, 6)
    }
  })

  it('противоположные направления дают противоположные векторы', () => {
    for (let deg = 0; deg < 360; deg += 23) {
      const a = windDriftVector(deg)
      const b = windDriftVector((deg + 180) % 360)
      expect(a.x).toBeCloseTo(-b.x, 5)
      expect(a.y).toBeCloseTo(-b.y, 5)
    }
  })
})

describe('expandScenario: сценарии дают валидный snapshot', () => {
  const scenarios: ScenarioFile[] = [
    {
      id: 'test-clear',
      label: 'Ясно',
      current: { tempC: 20, windMs: 2, cloudLow: 0, cloudMid: 0, cloudHigh: 0, code: 0 },
    },
    {
      id: 'test-storm',
      label: 'Гроза',
      solarHour: 15,
      current: {
        tempC: 19,
        humidity: 0.95,
        windMs: 14,
        gustMs: 27,
        cloudLow: 1,
        cloudMid: 1,
        cloudHigh: 0.9,
        precipMmH: 22,
        cape: 2400,
        code: 96,
      },
      overrides: { solarElevation: -12 },
    },
  ]

  for (const sc of scenarios) {
    it(`${sc.id}: все числовые поля конечны`, () => {
      const s = expandScenario(sc, {
        lat: 50,
        lon: 0,
        locationName: 'Тест',
        realNow: 1_770_000_000,
      })
      const numbers: Array<[string, number]> = [
        ['tempC', s.tempC],
        ['pressureHpa', s.pressureHpa],
        ['humidity', s.humidity],
        ['windMs', s.windMs],
        ['visibilityM', s.visibilityM],
        ['precipMmH', s.precipMmH],
        ['cloudTotal', s.cloudTotal],
        ['tzOffsetSec', s.tzOffsetSec],
      ]
      for (const [name, v] of numbers) {
        expect(Number.isFinite(v), `${sc.id}.${name} = ${String(v)}`).toBe(true)
      }
      expect(s.hourly.length).toBe(48)
      expect(s.daily.length).toBe(7)
      for (const h of s.hourly) {
        expect(Number.isFinite(h.tempC), `${sc.id} hourly.tempC`).toBe(true)
        expect(h.precipMmH).toBeGreaterThanOrEqual(0)
        expect(h.cloud).toBeGreaterThanOrEqual(0)
        expect(h.cloud).toBeLessThanOrEqual(1)
      }
    })

    it(`${sc.id}: производные параметры в диапазоне`, () => {
      const s = expandScenario(sc, {
        lat: 50,
        lon: 0,
        locationName: 'Тест',
        realNow: 1_770_000_000,
      })
      const p = deriveTargetParams(DERIVE_INPUT(s, s.asOf))
      for (const key of SMOOTHED_KEYS) {
        const v = p[key]
        expect(Number.isFinite(v), `${sc.id} ${key}`).toBe(true)
        if (key === 'windDirDeg') continue
        expect(v, `${sc.id} ${key}=${String(v)}`).toBeGreaterThanOrEqual(0)
        expect(v, `${sc.id} ${key}=${String(v)}`).toBeLessThanOrEqual(1)
      }
    })
  }

  it('суточный прогноз моков совпадает с часовыми точками', () => {
    const s = expandScenario(scenarios[1]!, {
      lat: 50, lon: 0, locationName: 'Тест', realNow: 1_770_000_000,
    })
    const date = (t: number) => new Date((t + s.tzOffsetSec) * 1000).toISOString().slice(0, 10)
    const day = s.daily[0]!
    const hours = s.hourly.filter(h => date(h.t) === day.date)
    const current = hours.find(h => h.t <= s.asOf && s.asOf - h.t < 3600)
    expect(current?.tempC).toBe(s.tempC)
    expect(day.tMinC).toBeLessThanOrEqual(Math.min(...hours.map(h => h.tempC)))
    expect(day.tMaxC).toBeGreaterThanOrEqual(Math.max(...hours.map(h => h.tempC)))
    expect(Math.max(...hours.map(h => h.precipMmH))).toBeGreaterThan(10)
  })

  it('демо помечается как ночное, если высота Солнца задана сценарием', () => {
    const s = expandScenario({ ...scenarios[0]!, solarHour: 12, overrides: { solarElevation: -12 } }, {
      lat: 0, lon: 0, locationName: 'Тест', realNow: 1_770_000_000,
    })
    expect(s.isDay).toBe(false)
    expect(s.shortwaveWm2).toBe(0)
  })

  it('solarHour действительно ставит солнце в запрошенное положение', () => {
    const noon = expandScenario(
      { ...scenarios[0]!, id: 'noon', solarHour: 12 },
      { lat: 55, lon: 0, locationName: 'Тест', realNow: 1_770_000_000 },
    )
    const evening = expandScenario(
      { ...scenarios[0]!, id: 'evening', solarHour: 18 },
      { lat: 55, lon: 0, locationName: 'Тест', realNow: 1_770_000_000 },
    )
    const pNoon = deriveTargetParams(DERIVE_INPUT(noon, noon.asOf))
    const pEve = deriveTargetParams(DERIVE_INPUT(evening, evening.asOf))
    expect(pNoon.solarElevation).toBeGreaterThan(pEve.solarElevation + 20)
  })
})
