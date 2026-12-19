// Один тексель хранит четыре узла ячейки. Порядок совпадает с vnoise.
uniform vec2 uOrigins[15];
out vec4 outColor;

void main() {
  int tile = int(gl_FragCoord.y) / 96;
  vec2 i = floor(gl_FragCoord.xy) - vec2(0., float(tile * 96)) + uOrigins[tile];
  outColor = vec4(hash21(i), hash21(i + vec2(1., 0.)),
                  hash21(i + vec2(0., 1.)), hash21(i + vec2(1.)));
}
