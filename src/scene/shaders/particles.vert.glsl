// ПРОХОД 4a: вершины частиц осадков (и брызг).
//
// Ключевое решение: состояние частиц интегрируется ЗДЕСЬ, из сида и времени,
// а не на CPU. Стоимость на стороне CPU не зависит от числа частиц вообще —
// меняется только count в drawArraysInstanced. Для 900+ капель на кадр
// разница принципиальная.
//
// Побочное свойство: позиция — чистая функция (seed, time), поэтому кадр
// детерминирован и воспроизводим по ?seed=, а при изменении числа частиц
// оставшиеся не «прыгают» (первые N инстансов всегда те же самые).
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
uniform float uAngle;       // угол сноса от вертикали, радианы (+ = вправо)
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
    float depthScale = mix(0.42, 1.55, depth);
    float fallSpeed = uSpeed * depthScale * (0.75 + 0.5 * hash11(seed * 5.3));

    float span = 1.45;
    float life = fract(phase + uTime * fallSpeed);
    float y = 1.18 - life * span;

    // Снос ветром пропорционален пройденному пути, а не времени: так все
    // капли ложатся на одну наклонную линию и дождь читается как поток,
    // а не как хаотичный набор точек.
    float drift = (life - 0.45) * sin(uAngle) * 2.1;
    float x = lateral * 1.35 - 0.175 + drift;

    // Болтанка нужна только снегу: хлопья лёгкие и их носит. Капли тяжёлые
    // и летят почти прямо — любая синусоида на них выглядит неправдой.
    float wob = uSnow * uTurbulence *
        (sin(uTime * 1.9 + seed * TAU + life * 6.0) * 0.6 +
         sin(uTime * 4.7 + seed * 31.0) * 0.4) * 0.045;
    x = fract((x + wob * invAspect + .04) / 1.08) * 1.08 - .04;

    // Направление падения и перпендикуляр к нему.
    vec2 dir = vec2(sin(uAngle), -cos(uAngle));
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
    vFade = (1. - smoothstep(1.04, 1.20, y)) * smoothstep(-0.24, -0.04, y);
  }

  gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
}
