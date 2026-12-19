// ПРОХОД 1: небо, солнце, луна, звёзды.
// Файл содержит только тело: #version, precision и common.glsl подставляются
// в scene/glsl.ts при сборке источника.
//
// Работает в ЛИНЕЙНОМ пространстве. Все цвета приходят из palette.ts уже
// переведёнными в linear; обратно в sRGB переводит только финальный проход
// glass.frag. Если кодировать здесь, последующие проходы будут складывать
// sRGB-значения, и bloom с облаками дадут грязь.

in vec2 vUv;
out vec4 outColor;

uniform vec2  uResolution;
uniform vec3  uSkyTop;
uniform vec3  uSkyHorizon;
uniform vec3  uSunTint;
uniform vec3  uHaze;
uniform float uHorizonY;

uniform vec2  uSunPos;
uniform float uSunRadius;
uniform float uSunIntensity;
uniform float uHaloStrength;
uniform float uSunDiffusion;

uniform vec2  uMoonPos;
uniform float uMoonRadius;
uniform float uMoonPhase;
uniform float uMoonIllum;
uniform float uMoonVisible;

uniform float uStarVis;
uniform float uTime;
uniform float uSeed;
uniform float uLightning;
uniform float uNight;          // 0 день, 1 ночь
uniform float uCloudTotal;     // для усиления засветки сплошной облачностью
uniform float uLightPollution; // сила городской засветки

vec3 starField(vec2 p, float scale, float t, float vis, float threshold) {
  vec2 g = p * scale;
  vec2 id = floor(g);
  vec2 f = fract(g);
  vec2 r1 = hash22(id + uSeed);
  vec2 r2 = hash22(id + uSeed + 17.31);

  // Звезда есть лишь в малой доле ячеек.
  //
  // Это исправление по скриншоту реального виджета: при пороге 0.80 на
  // карточку 380×620 приходилось около 570 «звёзд», и регулярная решётка
  // хеш-сетки становилась видна — небо читалось как узор из значков, а не
  // как звёзды. Разреживание скрывает решётку и заодно даёт правдоподобное
  // число: невооружённым глазом на таком участке небес видно десятки звёзд,
  // не сотни.
  float exists = step(threshold, r1.x);

  // Смещение внутри ячейки почти на всю ячейку: соседние звёзды не
  // выстраиваются в строки и столбцы.
  vec2 off = (r1 - 0.5) * 0.92;
  vec2 d = f - (0.5 + off);
  float dd = length(d);

  // Распределение яркости крутое: много очень тусклых, единицы ярких.
  float mag = pow(r2.y, 3.0);
  float tw = 0.78 + 0.22 * sin(t * (0.9 + r2.x * 2.2) + r1.x * TAU);

  // Яркие чуть крупнее — иначе все точки одинаковые и выглядят «нарисованными».
  float radius = mix(0.055, 0.135, mag);
  float core = smoothstep(radius, 0.0, dd);

  // Дифракционные лучи — только у самых ярких и короткие.
  // Без ограничения по mag^3 лучи рисовались у каждой звезды, и вместе с
  // ядром давали фигуру, похожую на значок, а не на точку света.
  float spike = pow(mag, 3.0) * 0.16 * smoothstep(0.32, 0.0, dd) *
      (smoothstep(0.035, 0.0, abs(d.x)) + smoothstep(0.035, 0.0, abs(d.y)));

  // Цвет звезды зависит от её «температуры»: голубоватые горячее,
  // желтоватые холоднее.
  vec3 tint = mix(vec3(0.72, 0.83, 1.0), vec3(1.0, 0.88, 0.74), r1.y);
  return tint * (core * mag * tw + spike) * vis * exists;
}

void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 asp = vec2(vUv.x * aspect, vUv.y);

  /* ---- Градиент неба ---- */
  float above = clamp((vUv.y - uHorizonY) / max(1.0 - uHorizonY, 1e-4), 0.0, 1.0);
  // Степень < 1 сжимает переход к зениту: у горизонта цвет меняется резко,
  // выше — медленно. Линейный градиент выглядел бы как заливка в графическом
  // редакторе, а не как атмосфера.
  vec3 zenith = uSkyTop * vec3(.38,.69,1.18);
  vec3 col = mix(uSkyHorizon, zenith, pow(above, .33));
  col += vec3(.006,.015,.059) * uNight;

  /* ---- Дымка у горизонта ---- */
  // Самая яркая часть неба на закате — узкая полоса над горизонтом.
  float hazeBand = exp(-abs(vUv.y - uHorizonY) * 15.0);
  col += uHaze * hazeBand * 0.22;

  // Ниже горизонта уходим в тёмную дымку: это «даль», а не земля в деталях.
  float below = clamp((uHorizonY - vUv.y) / max(uHorizonY, 1e-4), 0.0, 1.0);
  col = mix(col, uHaze * 0.45, smoothstep(0.0, 1.0, below));

  /* ---- Городская засветка ----
     Реальное ночное небо над городом никогда не бывает чёрным: свет
     отражается от аэрозолей и облаков снизу. Без этого члена ясная
     ноябрьская ночь рисовалась почти чёрным прямоугольником (средняя
     яркость кадра 0.0046) — физически верно, но как виджет выглядело
     сломанным. Сплошная облачность усиливает эффект: облака работают
     экраном, и в пасмурную ночь небо заметно светлее, чем в ясную.
     Два экспоненциальных члена дают узкую пол у горизонта и широкое
     общее поднятие неба. */
  if (uNight > 0.01 && uLightPollution > 0.0) {
    float aboveH = max(0.0, vUv.y - uHorizonY);
    float glow = exp(-aboveH * 5.5) * 0.85 + exp(-aboveH * 1.6) * 0.30;
    // Тёплый оттенок натрия/LED поверх текущей дымки — так цвет остаётся
    // согласованным с палитрой погоды, а не пришитым константой.
    vec3 pollColor = mix(uHaze, vec3(1.0, 0.62, 0.30), 0.55);
    col += pollColor * uLightPollution * uNight * glow * (0.35 + 0.65 * uCloudTotal);
  }

  /* ---- Звёзды ---- */
  if (uStarVis > 0.003) {
    // У горизонта звёзды гаснут: там толще атмосфера и сильнее засветка.
    float mask = smoothstep(uHorizonY + 0.02, uHorizonY + 0.30, vUv.y);
    // Яркий слой: ~7% ячеек при масштабе 38 — десятки звёзд, решётка не видна.
    vec3 s = starField(asp, 38.0, uTime, uStarVis, 0.85);
    // Тусклый слой мельче и реже: даёт глубину, не превращая небо в узор.
    s += starField(asp + vec2(31.7, 11.3), 95.0, uTime * 1.3, uStarVis * 0.38, 0.985);
    col += s * mask;
  }

  /* ---- Солнце ---- */
  // Облачность размывает диск и гасит его: при сплошной облачности видно
  // только светлое пятно, а не круг.
  vec2 sunOff = (vUv - uSunPos) * vec2(aspect, 1.0);
  float dSun = length(sunOff);
  float radius = uSunRadius * (1.0 + uSunDiffusion * .7);
  float edgeSoft = mix(0.86, 0.25, uSunDiffusion);
  float disc = smoothstep(radius, radius * edgeSoft, dSun) * uSunIntensity;
  disc *= mix(1.0, 0.28, uSunDiffusion);

  // Два члена halo: узкий (ми-рассеяние, даёт яркий венец) и широкий
  // (релеевское, даёт общее свечение половины неба).
  float haloNarrow = exp(-dSun * 24.0);
  float haloWide = exp(-dSun * 5.5);
  float halo = uHaloStrength * (0.55 * haloNarrow + 0.18 * haloWide);
  col += uSunTint * (disc * 5.2 + halo);

  /* ---- Луна с фазой ---- */
  if (uMoonVisible > 0.5) {
    vec2 moonOff = (vUv - uMoonPos) * vec2(aspect, 1.0);
    float dMoon = length(moonOff);
    col += vec3(.35,.58,1.) * exp(-dMoon * 19.) * uMoonIllum * .34;
    if (dMoon < uMoonRadius * 1.1) {
      vec2 mp = moonOff / max(uMoonRadius, 1e-5);
      float discMask = smoothstep(1.0, 0.965, length(mp));

      // Терминатор — полуэллипс. k = cos(2π·фаза):
      //   фаза 0    → k=+1  → освещённая область пуста (новолуние)
      //   фаза 0.25 → k=0   → освещена ровно половина
      //   фаза 0.5  → k=-1  → освещён весь диск (полнолуние)
      float phaseAng = uMoonPhase * TAU;
      float k = cos(phaseAng);
      float sgn = sign(sin(phaseAng));
      if (sgn == 0.0) sgn = 1.0;
      float edge = k * sqrt(max(0.0, 1.0 - mp.y * mp.y));
      float lit = smoothstep(edge - 0.07, edge + 0.07, mp.x * sgn);

      // «Моря» — без них диск выглядит как плоская наклейка.
      float maria = fbm(mp * 3.3 + vec2(4.1, 8.7), 4);
      float craters = smoothstep(0.62, 0.86, fbm(mp * 9.0 + 21.0, 3));
      vec3 moonCol = mix(vec3(0.50, 0.51, 0.56), vec3(1.0, 0.98, 0.94), maria * 0.75 + craters * 0.25);

      // Earthshine: тёмная сторона слегка видна отражённым светом Земли.
      float earthshine = 0.05 * (1.0 - uMoonIllum);
      float body = discMask * (lit * (0.6 + 0.6 * uMoonIllum) + earthshine);

      // Ореол вокруг Луны — заметен в морозную ночь и при дымке.

      col += moonCol * body;
    }
  }

  /* ---- Вспышка молнии освещает всё небо ---- */
  // Аддитивно и слегка голубовато: разряд горячее дневного света.
  col += vec3(0.55, 0.62, 0.85) * uLightning * 0.55;

  outColor = vec4(max(col, vec3(0.0)), 1.0);
}
