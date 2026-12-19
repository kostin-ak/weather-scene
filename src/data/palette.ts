import { clamp01, hexToRgb, mixRgbLinear, type Rgb } from '../core/math.ts'

/**
 * Палитра неба.
 *
 * Ключевое решение: небо — это НЕ набор пресетов «ясно / облачно / пасмурно»,
 * а непрерывная интерполяция по высоте солнца с отдельным множителем
 * облачности. Поэтому между любыми двумя состояниями есть бесконечно много
 * промежуточных, и виджет никогда не «переключается».
 *
 * Все смешения идут в ЛИНЕЙНОМ пространстве (mixRgbLinear). Смешивание в sRGB
 * даёт знаменитый грязно-зелёный провал между жёлтым закатным и синим зенитным,
 * и именно на закате это видно сильнее всего.
 */

export interface SkyStop {
  /** Высота центра Солнца, градусы. Отрицательные — солнце под горизонтом. */
  elevation: number
  /** Зенит */
  top: Rgb
  /** Горизонт */
  horizon: Rgb
  /** Подкраска солнечного диска и halo */
  sunTint: Rgb
  /** Цвет атмосферной дымки у горизонта */
  haze: Rgb
}

export interface SkyColors {
  top: Rgb
  horizon: Rgb
  sunTint: Rgb
  haze: Rgb
  /** Насколько небо desaturated облачностью, 0..1 — для bloom и контраста. */
  cloudDesaturation: number
}

/**
 * Опорные точки. Значения стартовые и тюнятся в dev-панели.
 *
 * Диапазон -18..+45 выбран не случайно:
 *   -18° — конец астрономических сумерек, дальше небо однородно чёрно-синее;
 *   +45° — солнце высоко, палитра почти стабилизировалась, экстраполируем
 *          плоским участком, чтобы не тянуть таблицу до зенита.
 * Самая плотная сетка — в диапазоне -8..+8, потому что там небо меняется
 * быстрее всего и там же человек смотрит на него чаще (закаты/рассветы).
 */
export const SKY_STOPS: readonly SkyStop[] = [
  { elevation: -18, top: hexToRgb('#05080f'), horizon: hexToRgb('#0a0f1c'), sunTint: hexToRgb('#141a2e'), haze: hexToRgb('#0b1020') },
  { elevation: -12, top: hexToRgb('#080d1c'), horizon: hexToRgb('#111a33'), sunTint: hexToRgb('#1d2742'), haze: hexToRgb('#121a30') },
  { elevation: -8, top: hexToRgb('#0d1730'), horizon: hexToRgb('#1b2342'), sunTint: hexToRgb('#2c3358'), haze: hexToRgb('#1a2140') },
  { elevation: -5, top: hexToRgb('#131d3d'), horizon: hexToRgb('#33294d'), sunTint: hexToRgb('#4a3a63'), haze: hexToRgb('#2b2545') },
  { elevation: -2, top: hexToRgb('#1c2749'), horizon: hexToRgb('#6b4360'), sunTint: hexToRgb('#a3607a'), haze: hexToRgb('#4a3552') },
  { elevation: 0, top: hexToRgb('#243158'), horizon: hexToRgb('#a75f63'), sunTint: hexToRgb('#e08a5f'), haze: hexToRgb('#6d4559') },
  { elevation: 2, top: hexToRgb('#2b3960'), horizon: hexToRgb('#e0875a'), sunTint: hexToRgb('#ffb27a'), haze: hexToRgb('#96605e') },
  { elevation: 5, top: hexToRgb('#3a5580'), horizon: hexToRgb('#efa46d'), sunTint: hexToRgb('#ffc791'), haze: hexToRgb('#b07b6b') },
  { elevation: 8, top: hexToRgb('#4a6c9e'), horizon: hexToRgb('#f4b183'), sunTint: hexToRgb('#ffd2a0'), haze: hexToRgb('#c08d78') },
  { elevation: 14, top: hexToRgb('#4f7fb4'), horizon: hexToRgb('#d3c0ad'), sunTint: hexToRgb('#ffe3c0'), haze: hexToRgb('#b3a08f') },
  { elevation: 24, top: hexToRgb('#3f76bd'), horizon: hexToRgb('#bcd2e4'), sunTint: hexToRgb('#fff1dc'), haze: hexToRgb('#a8bccd') },
  { elevation: 45, top: hexToRgb('#2e6bb0'), horizon: hexToRgb('#a9cbe8'), sunTint: hexToRgb('#ffffff'), haze: hexToRgb('#9dbcd6') },
  { elevation: 75, top: hexToRgb('#245fa8'), horizon: hexToRgb('#9fc3e4'), sunTint: hexToRgb('#ffffff'), haze: hexToRgb('#95b6d2') },
] as const

function grayOf(c: Rgb): Rgb {
  // Реальная luminance, а не среднее: иначе desaturation уходит в грязно-жёлтый.
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  return [l, l, l]
}

/**
 * Семплирование палитры по высоте солнца.
 * Вне таблицы — плоская экстраполяция крайними стопами.
 */
function sampleStops(elevationDeg: number): SkyStop {
  const stops = SKY_STOPS
  const first = stops[0]!
  const last = stops[stops.length - 1]!

  if (elevationDeg <= first.elevation) return first
  if (elevationDeg >= last.elevation) return last

  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]!
    const b = stops[i + 1]!
    if (elevationDeg >= a.elevation && elevationDeg <= b.elevation) {
      const span = b.elevation - a.elevation
      const t = span === 0 ? 0 : (elevationDeg - a.elevation) / span
      return {
        elevation: elevationDeg,
        top: mixRgbLinear(a.top, b.top, t),
        horizon: mixRgbLinear(a.horizon, b.horizon, t),
        sunTint: mixRgbLinear(a.sunTint, b.sunTint, t),
        haze: mixRgbLinear(a.haze, b.haze, t),
      }
    }
  }
  return last
}

/**
 * Итоговые цвета неба.
 *
 * @param solarElevationDeg высота солнца, градусы
 * @param cloudTotal01 суммарная облачность 0..1
 * @param cloudHigh01 перистые облака 0..1 — они светлее и дают молочную дымку,
 *                    поэтому влияют на горизонт сильнее, чем на зенит
 */
export function sampleSky(
  solarElevationDeg: number,
  cloudTotal01: number,
  cloudHigh01: number,
): SkyColors {
  const base = sampleStops(solarElevationDeg)
  const clouds = clamp01(cloudTotal01)
  const high = clamp01(cloudHigh01)

  // Степень desaturation. Степень 1.3 выбрана потому, что небо теряет
  // насыщенность непропорционально быстро: при 50% облачности оно уже
  // заметно серое, а при 90% — почти монохромное.
  const desat = Math.pow(clouds, 1.3)

  // Облачный серый — не постоянный, а полученный из самой палитры: облака
  // на закате тёплые, ночью тёмно-синие. Поэтому grayOf берётся от текущего
  // цвета, а не задан константой.
  const grayHorizon = grayOf(base.horizon)
  const grayTop = grayOf(base.top)

  // Горизонт при облачности светлее зенита (облака подсвечены снизу),
  // поэтому поднимаем его luminance дополнительно.
  const lift = 1 + 0.35 * clouds + 0.25 * high
  const horizonCloud: Rgb = [
    grayHorizon[0] * lift,
    grayHorizon[1] * lift,
    grayHorizon[2] * lift,
  ]

  const top = mixRgbLinear(base.top, grayTop, desat)
  const horizon = mixRgbLinear(base.horizon, clampRgb(horizonCloud), desat)
  // Подкраска солнца гасится облачностью сильнее: диск исчезает первым.
  const sunTint = mixRgbLinear(base.sunTint, grayOf(base.sunTint), Math.pow(clouds, 0.8))
  const haze = mixRgbLinear(base.haze, grayOf(base.haze), desat * 0.7)

  return { top, horizon, sunTint, haze, cloudDesaturation: desat }
}

function clampRgb(c: Rgb): Rgb {
  return [clamp01(c[0]), clamp01(c[1]), clamp01(c[2])]
}

/**
 * Цвет общего освещения сцены (для силуэта, брызг, частиц).
 * Берётся из горизонта и дымки: именно они определяют, каким светом
 * освещены ближние объекты.
 */
export function ambientFromSky(sky: SkyColors): Rgb {
  return mixRgbLinear(sky.horizon, sky.haze, 0.5)
}

/**
 * Температурный грейд всей сцены.
 *
 * Это отдельный слой поверх палитры, потому что температура — не про небо,
 * а про общее ощущение. Мороз делает картинку холоднее и звонче, жара —
 * теплее и блёклее. Реализовано как два опорных тинта и интерполяция между
 * ними через нейтральную точку, чтобы +15 °C не красило сцену никак.
 */
export function temperatureGrade(tempC: number): { tint: Rgb; strength: number } {
  // Нейтральная зона 8..20 °C — грейда нет.
  if (tempC >= 8 && tempC <= 20) {
    return { tint: [1, 1, 1], strength: 0 }
  }
  if (tempC < 8) {
    const t = clamp01((8 - tempC) / 38) // -30 °C → 1.0
    return {
      // Холод: сдвиг в сине-фиолетовый, лёгкое повышение контраста.
      tint: [1 - 0.22 * t, 1 - 0.04 * t, 1 + 0.16 * t],
      strength: t,
    }
  }
  const t = clamp01((tempC - 20) / 22) // +42 °C → 1.0
  return {
    // Жара: янтарный сдвиг + выцветание.
    tint: [1 + 0.18 * t, 1 + 0.02 * t, 1 - 0.28 * t],
    strength: t,
  }
}
