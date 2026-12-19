// ПРОХОД 6a: brightpass для bloom. Выделяет только пересвеченные области.

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uScene;
uniform float uThreshold;
uniform float uSoftKnee;

void main() {
  vec3 c = texture(uScene, vUv).rgb;
  float l = luminance(c);

  // Soft knee: порог включается плавно, а не щелчком. Без этого bloom
  // мигает на границах ярких областей при изменении общей яркости сцены,
  // и солнце «пульсирует» на закате.
  float knee = uThreshold * uSoftKnee + 1e-4;
  float soft = clamp(l - uThreshold + knee, 0.0, 2.0 * knee);
  soft = (soft * soft) / (4.0 * knee);
  float contrib = max(soft, l - uThreshold) / max(l, 1e-4);

  outColor = vec4(c * contrib, 1.0);
}
