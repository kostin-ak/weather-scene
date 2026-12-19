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
uniform vec3 uCloudX;
uniform vec3 uCloudY;
uniform vec3 uScale;       // масштаб шума: крупнее = ближе
uniform vec3 uBrightness;
uniform float uOctaves;
uniform vec3 uWarp;        // сила domain warping
uniform float uSeed;
uniform float uNight;       // 0 день, 1 ночь
uniform float uLightning;   // 0..1 мгновенная вспышка
uniform float uFog;
uniform vec2 uShear;
uniform sampler2D uBackdrop;
uniform vec2 uTerrainRange;

uniform sampler2D uLattice;
uniform float uUseLattice;
uniform vec2 uOrigins[12];

float cell(vec2 p, int tile) {
  vec2 index = floor(p) - uOrigins[tile];

  vec4 v = texelFetch(uLattice, ivec2(index) + ivec2(0, tile*96), 0);
  vec2 f = fract(p);
  vec2 u = f*f*(3.-2.*f);
  return mix(mix(v.x,v.y,u.x),mix(v.z,v.w,u.x),u.y);
}

const mat2 turn = mat2(.8,.6,-.6,.8);
float lowPair(vec2 p, int tile) {
  return .5 * cell(p,tile) + .25 * cell(turn * p * 2.03, tile+1);
}

float density(vec2 p, int octaves, int i) {
  if (uUseLattice < .5) return fbmWarp(p, octaves, uWarp[i], .42);
  int tile = i * 4;
  vec2 w = vec2(lowPair(p*.42+vec2(0.,3.7),tile), lowPair(p*.42+vec2(5.2,1.3),tile)) / .75;
  p += (w-.5) * uWarp[i];
  float sum = lowPair(p, tile+2);
  float norm = .75;
  p = turn * p * 2.03;
  float amp = .125;
  for (int j=2; j<5; j++) {
    if (j >= octaves) break;
    p = turn * p * 2.03;
    sum += amp * vnoise(p);
    norm += amp;
    amp *= .5;
  }
  return sum / norm;
}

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

  // Смещаем выборку против ветра, чтобы облака шли по ветру.
  vec2 offset = vec2(uCloudX[i], uCloudY[i]) + uShear * (1. - float(i)*.3) * h * .6;
  p -= offset * vec2(aspect, 1.);

  float n = density(p + uSeed, int(uOctaves), i);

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
  float nLit = density(p + uSeed + sunDir * lightStep, max(int(uOctaves) - 2, 2), i);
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
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  int row = pixel.y - int(uTerrainRange.x);
  vec4 terrain = vec4(0.);
  if (row >= 0 && row < int(uTerrainRange.y)) {
    terrain = texelFetch(uBackdrop, ivec2(pixel.x, row), 0);
    // За непрозрачным льдом и склонами не вычисляем ни одной октавы.
    if (terrain.a >= 1.) { outColor = terrain; return; }
  }
  vec4 cloud = layer(2);
  if (cloud.a < 1.) cloud += (1. - cloud.a) * layer(1);
  if (cloud.a < 1.) cloud += (1. - cloud.a) * layer(0);
  if (uTerrainRange.y > 0.) {
    vec3 sky = texelFetch(uBackdrop, pixel, 0).rgb;
    vec3 air = cloud.rgb + (1. - cloud.a) * sky;
    outColor = vec4(terrain.rgb + (1. - terrain.a) * air, 1.);
  } else {
    outColor = cloud;
  }
}
