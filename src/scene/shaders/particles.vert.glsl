// ПРОХОД 4a: вершины частиц осадков (и брызг).
//
// Ключевое решение: состояние частиц интегрируется ЗДЕСЬ, из сида и времени,
// а не на CPU. Стоимость на стороне CPU не зависит от числа частиц вообще —
// меняется только count в drawArraysInstanced. Для 900+ капель на кадр
// разница принципиальная.
//
// Покадровый путь ветра общий для всех инстансов. При изменении числа
// частиц сохраняются первые N инстансов с прежними сидами и фазами.
//
// Требуется подмешанный common.glsl (hash11, TAU).

// Явные location ОБЯЗАТЕЛЬНЫ. createInstancedQuads() в gl.ts жёстко привязывает
// divisor инстансирования к атрибуту 1, а для непомеченных `in` номера
// назначает линковщик — порядок объявления гарантий не даёт. Если бы драйвер
// назначил aInstance = 0, divisor лег бы на угловой атрибут и каждый инстанс
// читал бы данные углов как данные инстанса: проход частиц сломался бы
// целиком, а не «чуть иначе выглядел». В quad.vert.glsl location указаны,
// здесь их не было — несогласованность явно случайная.
layout(location = 0) in vec2 aCorner;    // -0.5..0.5, угол инстанс-квада
layout(location = 1) in vec4 aInstance;  // x: seed, y: depth 0..1, z: phase, w: lateral

uniform vec2  uResolution;
uniform float uTime;
uniform float uSpeed;       // нормированная скорость падения
uniform float uFallPhase;   // интеграл скорости, период 64
uniform vec3  uWindTravel;  // боковой снос, фаза глубины, боковая скорость
uniform vec2  uManualDir;   // ручной наклон штриха, нулевой вектор включает авто
uniform float uLength;      // длина штриха как доля высоты окна
uniform float uWidth;       // ширина штриха
uniform float uPellets;
uniform float uSnow;        // 0 = дождь, 1 = снег
uniform float uTurbulence;  // амплитуда болтанки (для снега)
uniform float uSplash;      // 0 = осадки, 1 = брызги у нижней кромки
uniform float uSplashRate;
uniform float uHorizonY;
uniform float uSeed;

out vec2  vLocal;   // локальные координаты внутри частицы, -0.5..0.5
out float vDepth;
out float vSeed;
out float vFade;
out float vRing;    // для брызг: фаза расширения кольца 0..1

void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  float invAspect = 1.0 / max(aspect, 1e-4);

  float seed = aInstance.x + uSeed;
  float depth = aInstance.y;
  float phase = aInstance.z;
  float lateral = aInstance.w;

  vLocal = aCorner;
  vSeed = seed;
  vDepth = depth;
  vFade = 1.0;
  vRing = 0.0;

  vec2 pos;

  if (uSplash > 0.5) {
    /* ---- Брызги ----
       Короткоживущие расширяющиеся эллипсы в нижней части кадра. Эллипс,
       а не круг: поверхность, о которую бьёт дождь, мы видим под углом,
       поэтому кольцо сплюснуто по вертикали. */
    float rate = 1.6 + depth * 1.4;
    float lifeT = fract(phase * 1.7 + uTime * rate);
    vRing = lifeT;
    vFade = uSplashRate * (1.0 - lifeT) * smoothstep(0.0, 0.12, lifeT);

    // Разброс по нижней области: от горизонта до низа карточки.
    float jitterY = hash11(seed * 9.1);
    float jitterX = hash11(seed * 3.7);
    float cx = lateral * .63 + .14 + jitterX * .08;
    float cy = uHorizonY - .085 * jitterY;

    float grow = lifeT * (0.010 + depth * 0.020);
    pos = vec2(cx, cy) + vec2(aCorner.x * grow * invAspect, aCorner.y * grow * 0.42);
  } else {
    /* ---- Осадки ---- */
    // Ближние частицы крупнее и быстрее — это и есть параллакс дождя.
    float travelDepth = fract(depth + uWindTravel.y);
    float depthScale = mix(0.42, 1.55, travelDepth);
    // Фаза падения сохраняется, пока ветер приближает или удаляет частицу.
    float fallRatio = mix(0.42, 1.55, depth) * (0.75 + 0.5 * hash11(seed * 5.3));
    // Кратность 1/64 делает сброс общей фазы незаметным для каждого инстанса.
    fallRatio = floor(fallRatio * 64.0 + .5) / 64.0;
    float fallSpeed = uSpeed * fallRatio;

    float span = 1.45;
    float life = fract(phase + uFallPhase * fallRatio);
    float perspective = mix(.82, 1.16, travelDepth);
    float y = uHorizonY + (1.23 - life * span - uHorizonY) * perspective;
    float x = .5 + (lateral - .5) * 1.18 * perspective + uWindTravel.x;

    // Болтанка нужна только снегу: хлопья лёгкие и их носит. Капли тяжёлые
    // и летят почти прямо — любая синусоида на них выглядит неправдой.
    float wob = uSnow * uTurbulence *
        (sin(uTime * 1.9 + seed * TAU + life * 6.0) * 0.6 +
         sin(uTime * 4.7 + seed * 31.0) * 0.4) * 0.045;
    x = fract((x + wob * invAspect + .04) / 1.08) * 1.08 - .04;

    // Направление падения и перпендикуляр к нему.
    vec2 dir = normalize(vec2(uWindTravel.z * aspect, -max(.01, fallSpeed * span * perspective)));
    if (uManualDir.y != 0.) dir = uManualDir;
    vec2 perp = vec2(-dir.y, dir.x);

    float len = .58 * uLength * depthScale * mix(0.85, 1.45, clamp(uSpeed * 0.6, 0.0, 1.0));
    float wid = uWidth * depthScale * mix(.78, 1.22, uSnow);
    // Снег почти изометричен: при uSnow=1 длина схлопывается к ширине.
    len = mix(len, wid * 1.15, uSnow);
    if (uPellets > .5 && (uSnow > .5 || hash11(seed) > .47)) {
      wid = .009 * depthScale;
      len = wid;
    }

    vec2 off = dir * (aCorner.y * len * 0.5) + perp * (aCorner.x * wid * 0.5);
    pos = vec2(x, y) + vec2(off.x * invAspect, off.y);

    // Гасим у верхней и нижней кромки, чтобы частицы не появлялись щелчком.
    // У ближнего и дальнего предела частица гаснет до переноса через границу.
    float depthFade = smoothstep(0., .10, travelDepth) * (1. - smoothstep(.90, 1., travelDepth));
    float lifeFade = smoothstep(0., .06, life) * (1. - smoothstep(.94, 1., life));
    vDepth = travelDepth;
    vFade = lifeFade * depthFade *
      (1. - smoothstep(1.04, 1.20, y)) * smoothstep(-0.24, -0.04, y);
  }

  gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
}
