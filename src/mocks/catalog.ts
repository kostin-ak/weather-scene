import type { ScenarioCurrent, ScenarioFile } from '../data/providers/mock.ts'

interface WeatherFamily {
  solarHour: number
  solarElevation: number
  solarAzimuth: number
  current: Omit<ScenarioCurrent, 'code'>
}

const clouds: WeatherFamily = {
  solarHour: 14, solarElevation: 38, solarAzimuth: 220,
  current: {
    tempC: 18, humidity: 0.60, windMs: 4, visibilityM: 25000, uvIndex: 4,
    cloudLow: 0.35, cloudMid: 0.25, cloudHigh: 0.28, cloudTotal: 0.52,
  },
}

const fog: WeatherFamily = {
  solarHour: 8, solarElevation: 11, solarAzimuth: 120,
  current: {
    tempC: -9, humidity: 0.98, windMs: 1.6, pressureHpa: 1023, visibilityM: 330,
    cloudLow: 0.66, cloudMid: 0.20, cloudHigh: 0.09, cloudTotal: 0.75,
    snowDepthM: 0.12, freezingLevelM: 0, snowMix: 0,
  },
}

const drizzle: WeatherFamily = {
  solarHour: 11, solarElevation: 22, solarAzimuth: 162,
  current: {
    tempC: 8, humidity: 0.96, windMs: 5, windDirDeg: 280, visibilityM: 5500,
    cloudLow: 0.96, cloudMid: 0.71, cloudHigh: 0.39, cloudTotal: 0.98,
    snowMix: 0,
  },
}

const rain: WeatherFamily = {
  solarHour: 14, solarElevation: 31, solarAzimuth: 215,
  current: {
    tempC: 14, humidity: 0.92, pressureHpa: 1002, windMs: 6, visibilityM: 9000,
    cloudLow: 0.9, cloudMid: 0.78, cloudHigh: 0.52, cloudTotal: 0.96,
    snowMix: 0,
  },
}

const snow: WeatherFamily = {
  solarHour: 13, solarElevation: 15, solarAzimuth: 197,
  current: {
    tempC: -6, humidity: 0.89, windMs: 4.5, visibilityM: 4100,
    cloudLow: 0.88, cloudMid: 0.64, cloudHigh: 0.46, cloudTotal: 0.94,
    snowDepthM: 0.11, freezingLevelM: 0, snowMix: 1,
  },
}

const showers: WeatherFamily = {
  solarHour: 16, solarElevation: 24, solarAzimuth: 246,
  current: {
    tempC: 16, humidity: 0.86, windMs: 7, visibilityM: 9700, cape: 240,
    cloudLow: 0.6, cloudMid: 0.72, cloudHigh: 0.63, cloudTotal: 0.82,
    snowMix: 0,
  },
}

function variant(
  code: number,
  label: string,
  family: WeatherFamily,
  current: Partial<Omit<ScenarioCurrent, 'code'>>,
): ScenarioFile {
  const { solarHour, solarElevation, solarAzimuth } = family
  return {
    id: `wmo-${String(code).padStart(2, '0')}`,
    label,
    seed: 200 + code,
    solarHour,
    overrides: { solarElevation, solarAzimuth },
    current: { ...family.current, ...current, code },
  }
}

export const catalogScenarios: readonly ScenarioFile[] = [
  ...([
    ['spring-orchard','Цветение после тёплой недели',5,16,2,28,36,11],
    ['autumn-leaves','Осенний листопад',10,7,6,40,13,16],
    ['after-rain','Лужи после ливня',7,19,2,2,8,17],
    ['migrating-birds','Перелётные птицы на рассвете',3,6,1,64,5,7],
  ] as const).map(([id,label,month,meanC,windMs,rainAgo,elevation,solarHour])=>({
    id,label,solarHour,landscapeWeek:{month,meanC,windMs,rainAgo},
    current:{tempC:meanC+1,windMs,windDirDeg:255,humidity:.68,visibilityM:32000,cloudLow:.12,cloudMid:.15,cloudHigh:.19,cloudTotal:.26,code:1},
    overrides:{solarElevation:elevation,solarAzimuth:solarHour<12?104:250},
  })),
  variant(2, 'Переменная облачность', clouds, {}),
  variant(3, 'Пасмурно', clouds, {
    tempC: 11, humidity: 0.82, visibilityM: 14500, uvIndex: 1,
    cloudLow: 0.99, cloudMid: 0.92, cloudHigh: 0.80, cloudTotal: 1,
  }),
  variant(48, 'Туман с изморозью', fog, {}),
  variant(53, 'Умеренная морось', drizzle, { precipMmH: 0.65 }),
  variant(55, 'Густая морось', drizzle, {
    precipMmH: 1.1, visibilityM: 2600, humidity: 0.99,
    cloudLow: 1, cloudTotal: 1,
  }),
  variant(56, 'Слабая ледяная морось', drizzle, {
    tempC: -3.5, precipMmH: 0.25, visibilityM: 3700, freezingLevelM: 0,
  }),
  variant(57, 'Густая ледяная морось', drizzle, {
    tempC: -5, precipMmH: 0.8, visibilityM: 1700, humidity: 0.99, freezingLevelM: 0,
  }),
  variant(61, 'Слабый дождь', rain, {
    precipMmH: 1.4, visibilityM: 12000, cloudLow: 0.79, cloudTotal: 0.9,
  }),
  variant(63, 'Умеренный дождь', rain, { precipMmH: 5 }),
  variant(66, 'Слабый ледяной дождь', rain, {
    tempC: -2.5, humidity: 0.96, precipMmH: 1.6, visibilityM: 4600, freezingLevelM: 0,
  }),
  variant(67, 'Сильный ледяной дождь', rain, {
    tempC: -4, humidity: 0.99, precipMmH: 7.5, visibilityM: 1800,
    windMs: 8, gustMs: 13, cloudLow: 1, cloudTotal: 1, freezingLevelM: 0,
  }),
  variant(71, 'Слабый снег', snow, {
    precipMmH: 0.6, visibilityM: 8000, cloudLow: 0.78, cloudTotal: 0.87,
  }),
  variant(73, 'Снег', snow, { precipMmH: 1.7, windMs: 1.6, visibilityM: 5300 }),
  variant(77, 'Снежная крупка', snow, {
    tempC: -5, precipMmH: 0.35, windMs: 3, visibilityM: 5500,
    cloudLow: 0.95, cloudMid: 0.36, cloudHigh: 0.12, cloudTotal: 0.96,
  }),
  variant(80, 'Слабый ливень', showers, { precipMmH: 3 }),
  variant(81, 'Умеренный ливень', showers, {
    precipMmH: 9.5, visibilityM: 4700, cape: 450, windMs: 9,
    cloudLow: 0.8, cloudMid: 0.84, cloudTotal: 0.93,
  }),
  variant(82, 'Сильный ливень', showers, {
    precipMmH: 27, visibilityM: 1350, cape: 550, windMs: 14, gustMs: 21,
    cloudLow: 0.96, cloudMid: 1, cloudHigh: 0.86, cloudTotal: 1,
  }),
  variant(85, 'Слабый снежный ливень', snow, {
    tempC: -3, precipMmH: 1.4, windMs: 6, gustMs: 11,
    cloudLow: 0.65, cloudMid: 0.72, cloudTotal: 0.82,
  }),
  variant(86, 'Сильный снежный ливень', snow, {
    tempC: -5, precipMmH: 4.8, windMs: 13, gustMs: 20, visibilityM: 700,
    cloudLow: 0.97, cloudMid: 0.90, cloudHigh: 0.72, cloudTotal: 1,
  }),
  variant(95, 'Гроза', showers, {
    tempC: 20, humidity: 0.93, precipMmH: 15, visibilityM: 3800,
    windMs: 11, gustMs: 21, cape: 1450, pressureHpa: 998,
    cloudLow: 0.89, cloudMid: 0.97, cloudHigh: 0.83, cloudTotal: 0.99,
  }),
  variant(99, 'Гроза с сильным градом', showers, {
    tempC: 17, humidity: 0.96, precipMmH: 32, visibilityM: 900,
    windMs: 20, gustMs: 32, cape: 2800, pressureHpa: 989,
    cloudLow: 1, cloudMid: 1, cloudHigh: 0.96, cloudTotal: 1,
  }),
]
