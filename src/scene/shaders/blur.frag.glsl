// ПРОХОД 6b: сепарабельное гауссово размытие. Вызывается дважды — по X и по Y.
//
// Пять текстурных выборок вместо девяти: крайние пары берутся в промежуточной
// точке, где линейная фильтрация сама смешивает два текселя. Вдвое дешевле
// при идентичном результате.

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uTex;
uniform vec2 uDirection;  // уже поделено на размер текстуры

void main() {
  vec3 sum = texture(uTex, vUv).rgb * 0.2270270270;

  vec2 o1 = uDirection * 1.3846153846;
  vec2 o2 = uDirection * 3.2307692308;

  sum += (texture(uTex, vUv + o1).rgb + texture(uTex, vUv - o1).rgb) * 0.3162162162;
  sum += (texture(uTex, vUv + o2).rgb + texture(uTex, vUv - o2).rgb) * 0.0702702703;

  outColor = vec4(sum, 1.0);
}
