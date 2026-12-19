uniform sampler2D uLattice;
uniform float uUseLattice;
uniform vec2 uOrigins[15];

float cell(vec2 p, int tile) {
  vec2 index = floor(p) - uOrigins[tile];

  vec4 v = texelFetch(uLattice, ivec2(index) + ivec2(0, tile*96), 0);
  vec2 f = fract(p);
  vec2 u = f*f*(3.-2.*f);
  return mix(mix(v.x,v.y,u.x),mix(v.z,v.w,u.x),u.y);
}

const mat2 turn = mat2(.8,.6,-.6,.8);
float lowPair(vec2 p, int tile) {
  return .5 * cell(p,tile) + .25 * cell(turn * p * 2.03, tile+1);
}
