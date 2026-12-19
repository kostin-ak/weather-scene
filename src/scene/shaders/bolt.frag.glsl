// ПРОХОД 4.5: разряд молнии. Рисуется между облаками и осадками — разряд
// должен быть ПЕРЕД облаками (он ближе) и позади дождя.
//
// Геометрия разряда приходит с CPU как массив точек (uniform vec2 uBolt[16]),
// а не генерируется в шейдере: форма обязана сохраняться все 1-2 кадра жизни
// вспышки, иначе разряд будет «кипеть» и не прочитается как молния.

in vec2 vUv;
out vec4 outColor;

uniform vec2  uResolution;
uniform vec2  uBolt[16];
uniform int   uBoltCount;
uniform float uFlash;
uniform float uWidth;
uniform vec3  uBoltColor;

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float denom = dot(ba, ba);
  float h = denom > 1e-8 ? clamp(dot(pa, ba) / denom, 0.0, 1.0) : 0.0;
  return length(pa - ba * h);
}

void main() {
  if (uFlash <= 0.002 || uBoltCount < 2) {
    outColor = vec4(0.0);
    return;
  }

  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 asp = vec2(aspect, 1.0);
  vec2 p = vUv * asp;

  float d = 1e6;
  // Цикл фиксированной длины с break: так компилятор разворачивает его,
  // а число сегментов остаётся runtime-параметром.
  for (int i = 0; i < 15; i++) {
    if (i + 1 >= uBoltCount) break;
    d = min(d, sdSegment(p, uBolt[i] * asp, uBolt[i + 1] * asp));
  }

  // Ядро разряда тонкое и почти белое, вокруг — два ореола разной ширины.
  // Именно широкий ореол делает вспышку «ослепляющей», а не «нарисованной».
  float core = smoothstep(uWidth, uWidth * 0.15, d);
  float glowNear = exp(-d * 46.0) * 0.85;
  float glowFar = exp(-d * 10.0) * 0.32;

  vec3 col = mix(uBoltColor, vec3(1.0), core) * (core * 3.0 + glowNear + glowFar);
  float alpha = clamp((core + glowNear + glowFar) * uFlash, 0.0, 1.0);

  outColor = vec4(col * alpha, alpha);
}
