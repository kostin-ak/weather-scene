// ПРОХОД 7: финальный композит. Мокрое стекло, рефракция, bloom, марево,
// температурный грейд, виньетка, зерно, маска скруглённой карточки.
//
// Это единственный проход, который читает готовую сцену как текстуру и
// единственный, который пишет в default framebuffer (канвас). Поэтому именно
// здесь происходит tone mapping и перевод из линейного пространства в sRGB.
//
// Рефракция настоящая, а не имитация: смещение UV берётся из нормали поля
// высот капель. Именно поэтому капли выглядят как линзы, а не как наклейки —
// и именно поэтому CSS backdrop-filter здесь неприменим в принципе: он не
// может сэмплировать вывод WebGL-канваса.

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uScene;
uniform sampler2D uDroplets;
uniform sampler2D uBloom;

uniform vec2  uResolution;
uniform vec2  uDropTexel;
uniform float uTime;
uniform float uSeed;

uniform vec2  uSunDirScreen;   // направление на солнце в экранных координатах
uniform float uSunIntensity;
uniform vec3  uSunTint;

uniform float uRefraction;     // сила искривления лучей каплями
uniform float uSpecular;
uniform float uBloomStrength;
uniform float uShimmer;        // тепловое марево
uniform vec3  uGradeTint;
uniform float uGradeStrength;
uniform float uVignette;
uniform float uExposure;
uniform float uGrain;
uniform vec3  uFogColor;
uniform float uFog;
uniform float uMist;
uniform vec2 uFogTravel;
uniform float uNight;
uniform float uCornerRadius;
uniform vec2  uSway;           // микро-раскачка камеры от порывов ветра

/* ---- Тепловое марево ----
   Дешёвая замена displacement map: синусоидальное искажение, нарастающее
   к низу кадра (там нагретая поверхность). Важно, что искажение идёт по
   обеим осям с разными частотами — иначе получается узнаваемая «вода». */
vec2 shimmerOffset(vec2 uv) {
  float strength = uShimmer * smoothstep(0.62, 0.02, uv.y);
  if (strength <= 0.0005) return vec2(0.0);
  float t = uTime * 1.7;
  float dx = sin(uv.y * 38.0 + t * 1.9) * 0.0016
           + sin(uv.y * 17.0 - t * 1.1) * 0.0011;
  float dy = cos(uv.x * 29.0 + t * 1.4) * 0.0009
           + sin((uv.x + uv.y) * 11.0 + t) * 0.0007;
  return vec2(dx, dy) * strength * 6.0;
}

// xy: смещение луча, z: вертикальный градиент, w: отклик на источник света.
// Для неподвижной росы и инея вычисляется один раз на направление света.
vec4 glassLight(float aspect, float height) {
  float hL = texture(uDroplets, vUv - vec2(uDropTexel.x, 0.0)).r;
  float hR = texture(uDroplets, vUv + vec2(uDropTexel.x, 0.0)).r;
  float hD = texture(uDroplets, vUv - vec2(0.0, uDropTexel.y)).r;
  float hU = texture(uDroplets, vUv + vec2(0.0, uDropTexel.y)).r;

  // Центральные разности → градиент высоты → нормаль поверхности.
  // Деление на aspect обязательно: иначе капля на широком окне преломляет
  // по x сильнее, чем по y, и изображение внутри капли вытягивается.
  vec2 grad = vec2((hR - hL) / aspect, hU - hD) * 0.5;
  vec3 normal = normalize(vec3(-grad * 3.0, 1.0));

  /*
   * Отдельная нормаль в ПИКСЕЛЬНОМ пространстве — для спекуляра.
   *
   * `normal` выше построена для рефракции: её xy прибавляются к vUv, поэтому
   * деление x на aspect делает смещение изотропным на экране. Но для
   * dot(normal, halfVec) обе величины обязаны быть в одном пространстве, а
   * lightDir ниже приводится к пиксельному.
   *
   * Пиксельный градиент не требует aspect-множителя вовсе. dropW/dropH равно
   * aspect = W/H, значит шаг тексела по x (1/dropW ширины) и по y (1/dropH
   * высоты) соответствуют ОДИНАКОВОМУ числу экранных пикселей, и разности
   * (hR-hL) и (hU-hD) уже измерены в сопоставимых единицах.
   *
   * Без этой второй нормали dot() смешивал UV-нормаль с пиксельным вектором
   * света: x-компонента расходилась ровно в aspect раз, то есть в 1.63 раза на
   * карточке 380x620, перекашивая блик по горизонтали. На квадратном окне
   * эффект исчезает — поэтому дефект и не бросался в глаза.
   */
  vec2 gradPx = vec2(hR - hL, hU - hD) * 0.5;
  vec3 normalPx = normalize(vec3(-gradPx * 3.0, 1.0));

  // Вектор взгляда — вдоль z (мы смотрим перпендикулярно стеклу).
  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  vec3 lightDir = normalize(vec3(uSunDirScreen * vec2(aspect, 1.0), 0.85));
  vec3 halfVec = normalize(lightDir + viewDir);
  float spec = pow(max(dot(normalPx, halfVec), 0.0), 64.0);
  return vec4(-normal.xy * uRefraction * (0.35 + 0.65 * height), gradPx.y, spec);
}

#ifdef BAKE_LIGHT
void main() {
  outColor = glassLight(uResolution.x / max(uResolution.y, 1.), texture(uDroplets, vUv).r);
}
#else
uniform sampler2D uLightField;
uniform float uBaked;
void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);

  /* ---- Маска карточки ----
     Считается в пикселях, а не в uv: радиус скругления должен быть одинаковым
     по обеим осям, иначе на неквадратном окне углы станут эллиптическими. */
  vec2 px = (vUv - 0.5) * uResolution;
  float cardSdf = sdRoundBox(px, uResolution * 0.5, uCornerRadius);
  // Полоса в 1 px даёт сглаженный край без отдельного MSAA.
  float cardAlpha = 1.0 - smoothstep(-0.75, 0.75, cardSdf);

  /* ---- Поле капель → нормаль ---- */
  vec4 dropHere = texture(uDroplets, vUv);
  vec4 optics = uBaked < -.5 ? vec4(0.) : uBaked > .5 ? texelFetch(uLightField, ivec2(gl_FragCoord.xy), 0)
                            : glassLight(aspect, dropHere.r);
  float spec = optics.w;
  float frost = dropHere.b;
  float film = dropHere.g;
  float wetness = dropHere.a;

  /* ---- Рефракция ---- */
  // Смещение пропорционально нормали: капля работает как линза, и изображение
  // внутри неё перевёрнуто. Знак минус даёт именно переворот.
  vec2 refractOffset = optics.xy;

  vec2 sampleUv = clamp(vUv + uSway + shimmerOffset(vUv) + refractOffset, 0.0005, 0.9995);
  vec3 col = texture(uScene, sampleUv).rgb;

  /* ---- Иней: рассеивание вместо чёткой рефракции ----
     Иней — это не линза, а матовая поверхность, поэтому за ним сцена
     размыта и обесцвечена. Усредняем несколько выборок вокруг точки. */
  if (frost > 0.01) {
    vec3 scattered = col;
    float r = 0.006 + frost * 0.014;
    scattered += texture(uScene, clamp(sampleUv + vec2( r,  0.0), 0.0, 1.0)).rgb;
    scattered += texture(uScene, clamp(sampleUv + vec2(-r,  0.0), 0.0, 1.0)).rgb;
    scattered += texture(uScene, clamp(sampleUv + vec2(0.0,  r), 0.0, 1.0)).rgb;
    scattered += texture(uScene, clamp(sampleUv + vec2(0.0, -r), 0.0, 1.0)).rgb;
    scattered += texture(uScene, clamp(sampleUv + vec2( r,  r) * 0.7, 0.0, 1.0)).rgb;
    scattered += texture(uScene, clamp(sampleUv + vec2(-r, -r) * 0.7, 0.0, 1.0)).rgb;
    scattered /= 7.0;

    float lum = luminance(scattered);
    /*
     * Иней не просто мутный: он холодный и слегка светится изнутри. Голубой
     * сдвиг читается как мороз и физически оправдан — у льда максимум
     * рассеяния в коротковолновой части спектра.
     *
     * Прежняя версия смешивала почти нейтральный цвет и при силе 0.55, из-за
     * чего на светлом небе иней терялся полностью. Теперь и сила выше, и
     * цвет холоднее.
     */
    vec3 frostCol = mix(vec3(lum) * vec3(0.88, 0.96, 1.12), vec3(0.70, 0.85, 1.0), 0.35);
    col = mix(col, scattered, frost * 0.90);
    col = mix(col, frostCol, frost * 0.72);
  }

  /* ---- Плёнка конденсата ---- */
  if (film > 0.01) {
    float lum = luminance(col);
    // Конденсат мутнит и слегка осветляет, но не выбеливает полностью:
    // за сильным конденсатом всё равно угадываются цвета.
    col = mix(col, mix(col, vec3(lum) * 1.12, 0.72), film * 0.8);
  }

  /* ---- Спекулярный блик на каплях ---- */
  // Ночью бликует не солнце, а луна и городские источники — слабее и холоднее.
  vec3 specTint = mix(uSunTint, vec3(0.6, 0.7, 1.0), uNight);
  /*
   * Сила источника ОБЯЗАНА входить в множитель.
   *
   * Раньше uSunIntensity был объявлен и выставлялся из engine.ts, но в теле
   * шейдера не читался: оптимизатор его вырезал, Program.loc вернул null,
   * Program.f1 молча пропустил — поэтому дефект не давал ни ошибки, ни
   * предупреждения в логе. На практике капли бликовали на полную мощность
   * в сплошную облачность и в туман, то есть ровно наоборот тому, что
   * engine.ts старательно вычисляет и передаёт.
   *
   * Пол 0.05 не даёт блику исчезнуть совсем при очень низком солнце, а 0.45
   * ночью — это лунный и городской свет, для которого uSunIntensity
   * неприменим по смыслу.
   */
  float srcAmt = mix(max(uSunIntensity, 0.05), 0.45, uNight);
  col += specTint * spec * uSpecular * wetness * srcAmt * (1.0 - uNight * 0.6);

  // Тонкая каёмка по контуру капли — то, что делает её объёмной, а не плоской.
  float rim = smoothstep(0.35, 0.0, abs(dropHere.r - 0.45)) * 0.12 * wetness;
  col += specTint * rim * srcAmt;
  // Затенённый край и отражение неба на выпуклой стороне капли.
  col *= 1. - .43 * smoothstep(.045,.26,optics.z);
  col += vec3(.62,.8,1.) * smoothstep(.12,.31,-optics.z) * (.25 + .75 * wetness);

  /* ---- Дымка поверх всего ---- */
  if (uFog > 0.005) {
    // В тумане сцена равномерно выбелена, чуть сильнее у горизонта.
    float fogProfile = mix(1.0, 0.72, smoothstep(0.0, 0.9, vUv.y));
    float mist = 0.;
    if (abs(uMist) > .5) {
      vec2 q = vUv * vec2(3.5, 18.);
      vec2 p = q - uFogTravel;
      vec2 octave2 = turn * p * 2.03;
      float bank = uUseLattice > .5
        ? (lowPair(p,12) + .125 * cell(turn * octave2 * 2.03,14)) / .875
        : fbm(p,3);
      mist = (.39 + .69 * bank) * (1. - smoothstep(.54,.94,vUv.y));
    }
    vec3 fogColor = mix(uFogColor * vec3(.62,.78,.96), vec3(.15,.23,.34), .23);
    if (uMist < -.5) fogColor = vec3(.49,.28,.13);
    col = mix(col, fogColor, clamp(uFog * (fogProfile * .28 + mist), 0., .96));
  }

  /* ---- Bloom ---- */
  col += texture(uBloom, clamp(vUv + uSway, 0.0, 1.0)).rgb * uBloomStrength;

  /* ---- Температурный грейд ---- */
  // Умножение, а не смешение: грейд должен сохранять яркостные отношения
  // в сцене, иначе мороз «съел» бы солнце, а жара — ночное небо.
  col *= mix(vec3(1.0), uGradeTint, uGradeStrength);

  /* ---- Экспозиция, виньетка, тонмаппинг ---- */
  col *= uExposure;
  col = aces(col);

  // Виньетка после тонмаппинга: она должна затемнять углы в воспринимаемом
  // пространстве, а не до компрессии яркости.
  vec2 vigUv = (vUv - 0.5) * vec2(aspect, 1.0);
  float vig = 1.0 - uVignette * pow(clamp(length(vigUv) * 1.15, 0.0, 1.0), 2.2);
  col *= clamp(vig, 0.0, 1.0);

  /* ---- Зерно ----
     Очень лёгкое и анимированное. Нужно не «для плёночности», а чтобы
     убрать бандинг на гладких градиентах неба — на тёмном закатном небе
     8-битный бандинг виден всегда. */
  if (uGrain > 0.0005) {
    float g = hash21(vUv * uResolution + fract(uTime) * 137.0 + uSeed) - 0.5;
    col += g * uGrain;
  }

  /* ---- sRGB ---- */
  col = linearToSrgb(col);
  // Cool moonlight opens the shadows without clipping bright stars and lamps.
  col += uNight * (1.0 - smoothstep(0.08, 0.64, col.g))
    * (vec3(0.035, 0.075, 0.105) + col * 0.26);

  // Premultiplied alpha: канвас создан с premultipliedAlpha=true, и только
  // так скруглённые углы композитятся на прозрачный рабочий стол без тёмной
  // каймы по краю.
  float a = clamp(cardAlpha, 0.0, 1.0);
  outColor = vec4(max(col, vec3(0.0)) * a, a);
}
#endif
