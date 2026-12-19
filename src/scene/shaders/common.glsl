// Общая библиотека шейдеров. Подмешивается в каждый фрагментный шейдер
// после строки #version — сам #version обязан быть первой строкой источника,
// поэтому здесь его нет.

#define PI 3.14159265359
#define TAU 6.28318530718

/* ---- Хеши и шум ----
   Все хеши детерминированы и не зависят от времени, поэтому один и тот же
   seed даёт один и тот же кадр — это требование воспроизводимости состояний
   через ?seed= в URL. */

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  // Гладкая кривая Эрмита вместо линейной: убирает видимую сетку на облаках.
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

/**
 * FBM с вращением между октавами.
 * Вращение обязательно: без него самоподобные октавы складываются в узор с
 * явной осевой симметрией, и облака выглядят «полосатыми».
 * Цикл фиксированной длины с break — так компилятор может развернуть его,
 * а число октав остаётся runtime-параметром для лестницы автодеградации.
 */
float fbm(vec2 p, int octaves) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  const mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 8; i++) {
    if (i >= octaves) break;
    sum += amp * vnoise(p);
    norm += amp;
    p = rot * p * 2.03;
    amp *= 0.5;
  }
  return sum / max(norm, 1e-5);
}

/**
 * FBM с domain warping — то, что даёт облакам рваные, а не «ватные» края.
 *
 * warp сэмплируется на пониженных октавах: мелкая деталь в самом смещении
 * не нужна (она всё равно теряется в основном шуме), а стоит вдвое дороже.
 */
float fbmWarp(vec2 p, int octaves, float warpAmount, float warpScale) {
  vec2 w = vec2(
    fbm(p * warpScale + vec2(0.0, 3.7), 2),
    fbm(p * warpScale + vec2(5.2, 1.3), 2)
  );
  return fbm(p + (w - 0.5) * warpAmount, octaves);
}

/* ---- SDF ---- */

float sdRoundBox(vec2 p, vec2 halfSize, float radius) {
  vec2 q = abs(p) - halfSize + radius;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - radius;
}

/* ---- Цвет ---- */

vec3 linearToSrgb(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}

vec3 srgbToLinear(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}

/**
 * ACES filmic (аппроксимация Narkowicza).
 * Нужен, а не «для красоты»: без tone mapping суммарная яркость солнца, halo
 * и bloom уходит за 1.0 и обрезается, из-за чего ядро солнца становится
 * плоским белым пятном без перехода.
 */
vec3 aces(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

float luminance(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

/* ---- Утилиты ---- */

float remap(float v, float inLo, float inHi, float outLo, float outHi) {
  float t = clamp((v - inLo) / max(inHi - inLo, 1e-6), 0.0, 1.0);
  return mix(outLo, outHi, t);
}

/** Плавный «включатель» без жёсткого порога. */
float softGate(float v, float edge, float softness) {
  return smoothstep(edge - softness, edge + softness, v);
}
