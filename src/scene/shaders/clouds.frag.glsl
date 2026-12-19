// Три слоя облаков в одном проходе. Суммируем premultiplied alpha
// от переднего слоя к заднему и прекращаем расчёт при полном покрытии.
in vec2 vUv;
out vec4 outColor;

uniform vec2  uResolution;
uniform vec3  uSkyTop;
uniform vec3  uSkyHorizon;
uniform vec3  uSunTint;
uniform vec3  uHaze;
uniform vec3  uAmbient;
uniform float uHorizonY;
uniform vec2  uSunPos;

uniform vec3 uCoverage;    // плотность слоя 0..1
uniform vec3 uSpeed;       // скорость дрейфа
uniform vec3 uScale;       // масштаб шума: крупнее = ближе
uniform vec3 uBrightness;
uniform float uOctaves;
uniform vec3 uWarp;        // сила domain warping
uniform float uTime;
uniform float uSeed;
uniform float uNight;       // 0 день, 1 ночь
uniform float uLightning;   // 0..1 мгновенная вспышка
uniform float uFog;
uniform vec2  uCloudDir;     // единичное направление дрейфа в uv-пространстве
uniform float uWindShear;    // растяжение вдоль дрейфа, усиливает «рваность»

vec4 layer(int i) {
  if (uCoverage[i] <= 0.002) {
    return vec4(0.);
  }

  float aspect = uResolution.x / max(uResolution.y, 1.0);

  // Облачное пространство.
  // Перспективное сжатие по y обязательно: у горизонта облака должны
  // сплющиваться, иначе они выглядят как плоская текстура, наложенная на небо,
  // а не как уходящая вдаль плоскость.
  float h = clamp((vUv.y - uHorizonY) / max(1.0 - uHorizonY, 1e-4), 0.0, 1.0);
  float persp = mix(3.4, 1.0, pow(h, 0.7));

  vec2 p = vec2(vUv.x * aspect, (vUv.y - uHorizonY)) * uScale[i];
  p.y *= 2.3 + .58 * persp;

  /*
   * Дрейф ВДОЛЬ НАПРАВЛЕНИЯ ВЕТРА.
   *
   * Раньше облака всегда ползли вправо: p.x += uTime * uSpeed[i], а ветер влиял
   * только на амплитуду. Из-за этого смена направления ветра не читалась
   * вообще — отсюда замечание «кручение ветра как будто не заметно». Теперь
   * направление приходит из windVector(windDirDeg).
   *
   * Приводим направление в пространство p, где x уже умножен на aspect:
   * без этого при смене ветра с западного на северный видимая траектория
   * изгибалась бы, потому что единичный вектор в uv не единичен в p.
   */
  vec2 driftDir = normalize(vec2(uCloudDir.x * aspect, uCloudDir.y));
  p += driftDir * uTime * uSpeed[i];
  // Сдвиг, растущий с высотой: у горизонта он сильнее, и это даёт наклон
  // облачных полос, характерный для сильного ветра.
  p += driftDir * (uWindShear * (1. - float(i)*.3)) * h * 0.6;

  float n = fbmWarp(p + uSeed, int(uOctaves), uWarp[i], 0.42);

  // Порог покрытия. Ширина окна smoothstep подобрана вручную: узкое окно
  // даёт жёсткие «вырезанные» края, широкое — бесформенную серую пелену.
  float cov = smoothstep(1.0 - uCoverage[i], 1.0 - uCoverage[i] + 0.42, n);

  if (cov <= 0.) {
    return vec4(0.);
  }

  // Освещение: тот же шум, сэмплированный со сдвигом в сторону солнца.
  // Разность значений — дешёвая аппроксимация градиента плотности, которая
  // читается как объём. Полноценный raymarch стоил бы на порядок дороже.
  vec2 toSun = (uSunPos - vUv) * vec2(aspect, 1.0);
  float lenSun = max(length(toSun), 1e-4);
  vec2 sunDir = toSun / lenSun;
  // Освещающий сэмпл берётся тем дальше, чем ниже солнце: на закате
  // подсветка идёт сбоку и «вытягивается».
  float lightStep = mix(0.30, 0.75, 1.0 - clamp(uSunPos.y * 1.6, 0.0, 1.0));
  float nLit = fbmWarp(p + uSeed + sunDir * lightStep, max(int(uOctaves) - 2, 2), uWarp[i], 0.42);
  float light = clamp((n - nLit) * 2.6 + 0.52, 0.0, 1.0);

  // Тень облака — не чёрная, а цвет неба (рассеянный свет).
  vec3 shadow = mix(uSkyTop, uAmbient, 0.45) * 0.40;
  vec3 lit = mix(uSunTint, uSkyHorizon, 0.25) * 1.30;
  vec3 col = mix(shadow, lit, light) * uBrightness[i] * vec3(.52,.65,.82);

  // Ночью единственный источник — Луна и городская засветка снизу:
  // облака холоднее, темнее, и подсвечены со стороны горизонта.
  vec3 nightCol = col * vec3(0.30, 0.36, 0.56) + uHaze * 0.10 * (1.0 - h);
  col = mix(col, nightCol, uNight);

  // Молния подсвечивает облака ИЗНУТРИ: сильнее всего в тенях, потому что
  // освещённая часть и так яркая. Это самая заметная часть эффекта грозы.
  col += vec3(0.72, 0.80, 1.0) * uLightning * (0.35 + 0.65 * (1.0 - light)) * 1.6;

  // Дымка выбеливает дальние облака (атмосферная перспектива).
  col = mix(col, uHaze, uFog * 0.55 * (1.0 - h));

  // У горизонта слой должен растворяться, иначе видна жёсткая линия отреза.
  float horizonFade = smoothstep(uHorizonY - 0.03, uHorizonY + 0.12, vUv.y);
  float alpha = clamp(cov * horizonFade, 0.0, 1.0);

  return vec4(col * alpha, alpha);
}

void main() {
  vec4 cloud = layer(2);
  if (cloud.a < 1.) cloud += (1. - cloud.a) * layer(1);
  if (cloud.a < 1.) cloud += (1. - cloud.a) * layer(0);
  outColor = cloud;
}
