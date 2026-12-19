// ПРОХОД 4b: фрагменты частиц осадков и брызг.
// Требует подмешанного common.glsl.

in vec2  vLocal;
in float vDepth;
in float vSeed;
in float vFade;
in float vRing;

uniform float uSplash;
uniform float uPellets;
uniform float uSnow;
uniform float uOpacity;
uniform vec3  uRainColor;
uniform vec3  uSnowColor;
uniform vec3  uAmbient;

out vec4 outColor;

void main() {
  if (vFade <= 0.003) discard;

  vec3 col;
  float alpha;

  if (uSplash > 0.5) {
    /* ---- Брызг: расширяющееся кольцо ---- */
    // Эллиптическая форма уже задана геометрией, поэтому здесь просто
    // радиальный профиль: яркое тонкое кольцо, гаснущее к концу жизни.
    float d = length(vLocal) * 2.0;
    float ringPos = mix(0.25, 1.0, vRing);
    float ring = smoothstep(0.42, 0.0, abs(d - ringPos));
    // Внутри кольца слегка светлее — там скапливается вода.
    float fill = smoothstep(ringPos, 0.0, d) * 0.25;
    col = mix(uRainColor, uAmbient, 0.35) * (ring * 1.4 + fill);
    alpha = (ring + fill) * vFade * .24;
  } else if (uPellets > .5 && (uSnow > .5 || hash11(vSeed) > .47)) {
    col = vec3(.8,.91,1.);
    alpha = (1. - smoothstep(.29,.5,length(vLocal))) * vFade;
  } else if (uSnow < 0.5) {
    /* ---- Дождь: вытянутый штрих ---- */
    float along = 1.0 - abs(vLocal.y) * 2.0;
    float across = 1.0 - abs(vLocal.x) * 2.0;
    float body = smoothstep(0.0, 0.5, along) * smoothstep(0.0, 0.45, across);
    // Голова капли ярче хвоста: без этого штрих симметричен и не читается
    // направление движения, а дождь выглядит как статичные чёрточки.
    body *= mix(0.35, 1.0, smoothstep(-0.5, 0.5, vLocal.y));
    col = vec3(.83,.91,1.) * .8 + uRainColor * .2;
    alpha = body * uOpacity * vFade * .55;
  } else {
    /* ---- Снег: мягкий хлоп ---- */
    float d = length(vLocal) * 2.0;
    float body = 1. - smoothstep(.23, 1., d);
    // «Пушистость» — лёгкий шум по локальным координатам. Без него снежинки
    // выглядят как ровные кружки, что сразу читается как синтетика.
    float fluff = 0.62 + 0.38 * vnoise(vLocal * 5.5 + vSeed * 13.0);
    // У далёких хлопьев ядро ярче — они расфокусированы в точку.
    float core = mix(smoothstep(0.75, 0.0, d), body, vDepth);
    col = uSnowColor * (.9 + .1 * fluff);
    alpha = core * (.54 + .46*uOpacity) * vFade;
  }

  // Атмосферная перспектива: дальние частицы тусклее и принимают цвет дымки.
  col = mix(col, uAmbient, (1.0 - vDepth) * 0.42);
  alpha *= mix(0.4, 1.0, vDepth);

  alpha = clamp(alpha, 0.0, 1.0);
  if (alpha <= 0.003) discard;

  // Premultiplied alpha — согласуется с остальными проходами.
  outColor = vec4(col * alpha, alpha);
}
