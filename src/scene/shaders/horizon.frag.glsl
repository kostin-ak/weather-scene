// Координаты рельефа заданы в долях ширины окна. Уровень озера равен нулю.
in vec2 vUv;
out vec4 outColor;
uniform vec2 uResolution, uSunPos;
uniform vec3 uHaze, uAmbient, uSunTint;
uniform float uHorizonY, uFog, uNight, uSeed, uLightning;
uniform float uTime, uCloudTotal, uCold, uLakeIce;
// Скорость и накопленный путь ветра вдоль берега и к зрителю.
uniform vec4 uLakeWind;

float peak(float x, float center, float height, float slope) {
  return height - abs(x - center) * slope;
}

float ridge(float x) {
  float h = max(peak(x,.735,.235,.83), peak(x,.84,.181,.63));
  h = max(h, max(peak(x,.56,.135,.59), peak(x,.26,.159,.68)));
  h = max(h, max(peak(x,.04,.217,.62), peak(x,1.05,.225,.64)));
  return h + .072 * (fbm(vec2(x * 15., 7.31), 5) - .5);
}

// Пологие лесистые берега с разной плотностью деревьев.
float forest(float x, float n) {
  float p = x * n;
  return (1. - 2. * abs(fract(p) - .5)) * hash11(floor(p) + uSeed);
}

void main() {
  float x = vUv.x;
  float y = (vUv.y - uHorizonY) * uResolution.y / uResolution.x;
  if (y > .28) { outColor = vec4(0.); return; }
  if (y < -.24) { outColor = vec4(.006,.013,.027,1.); return; }
  float aa = 1. / uResolution.x;
  float wave = 0.;
  bool water = y < 0.;
  float freeze = 0.;
  vec3 sheet = vec3(0.);
  vec3 mist = uAmbient * vec3(.37,.48,.7) + vec3(.016,.037,.076);
  if (water && uLakeIce > 0.) {
    // От берегов к середине. Рисунок льда остаётся неподвижным.
    float grain = vnoise(vec2(x*28.,y*147.));
    float depth = min(-y*8., 1.-abs(x-.52)*2.65);
    float edge = depth + (grain-.5)*.16 - uLakeIce*1.16;
    freeze = uLakeIce >= 1. ? 1. : 1.-smoothstep(-.02,.02,edge);
    if (freeze > 0.) {
      float vein = abs(y+.057+.032*abs(x-.46)+.02*abs(fract(x*4.)-.5)+.006*grain);
      float rim = (1.-smoothstep(.0,.024,abs(edge))) + .6*(1.-smoothstep(.0,.003,vein));
      float sky = .51 + grain*.35 + .08*cos(y*118.+grain) + rim*.62;
      float crack = abs(y + .098 - .45*abs(x-.42) + .016*abs(fract(x*12.)-.5));
      sky += .44*(1.-smoothstep(.0,.003,crack));
      sheet = (vec3(.18,.35,.56)*sky + uHaze*.15) * (1.-uNight*.76);
      sheet += uSunTint * (.12 * exp(-abs(x-uSunPos.x)*9.) * (1.-uNight));
      if (freeze >= 1.) {
        outColor = vec4(mix(sheet, mist, uFog*.39) + vec3(.23,.32,.52)*uLightning,1.);
        return;
      }
    }
  }
  if (water) {
    float windStrength = smoothstep(0., 15., length(uLakeWind.xy));
    vec2 ripples = vec2(x * 33., -y * 302.);
    ripples.x += (ripples.y - 36.) * .14 * clamp(uLakeWind.x / 12., -1., 1.);
    ripples -= uLakeWind.zw * vec2(.13,.18);
    ripples += (1.-windStrength) * .13 * vec2(sin(uTime*.6), cos(uTime*.48));
    wave = (vnoise(ripples) - .5) * mix(.38, 1.22, windStrength) * (1.-freeze);
    y = -y * .84 + wave * .038;
    x += wave * (.020 + .010 * windStrength);
  }
  float h = ridge(x);
  float alpha = water ? 1. : 1. - smoothstep(h-aa,h+aa,y);
  if (alpha <= .001) { outColor = vec4(0.); return; }
  vec3 stone = vec3(.038,.086,.158) * (1. - .82*uNight) + uHaze * .09;
  vec3 col = mist;
  if (y <= h+aa) {
    // Нарушаем симметрию склонов скальными выступами и прожилками снега.
    float crag = fbm(vec2((x + y * .47)*43., y * 12.), 4);
    float facet = x - .735 + (.235-y)*.28 + (crag-.5)*.105;
    float light = smoothstep(-.012,.012,facet);
    float snow = smoothstep(.14,.21, y + (crag-.5)*.12 + uCold*.087);
    vec3 ice = mix(vec3(.19,.32,.48), uSunTint*.76 + .12, light);
    ice *= (1. - .88*uNight) * (1. - .45*uCloudTotal);
    col = mix(stone*(.54+light*.54+crag*.46), ice, snow*(.52+.48*crag));
    col = mix(col, mist, .74*exp(-max(y,0.)*13.));
    float bank = .024 + abs(x-.55)*.19 + .068*(vnoise(vec2(x*6.,2.))-.5);
    bank += forest(x,154.)*.012;
    vec3 pine = vec3(.009,.037,.062)*(1.-.7*uNight) + uAmbient*.03;
    col = mix(col, mix(pine,mist,.16+.24*exp(-y*26.)), 1.-smoothstep(bank-aa,bank+aa,y));
    float shore = max(.009,.103-abs(x-.02)*.22) + max(0.,x-.72)*.31;
    shore += .012*vnoise(vec2(x*17.,4.)) + .026*forest(x,102.);
    col = mix(col, pine, 1.-smoothstep(shore-aa,shore+aa,y));
  }
  if (water) {
    float streak = exp(-abs(x-uSunPos.x)*12.) * (1.-uCloudTotal) * (1.-uNight);
    col = mix(col * vec3(.55,.76,.88), mist, .18 + .28*wave);
    col += uSunTint * streak * (.12+smoothstep(.15,.44,wave)*.8);
    col += mist * smoothstep(.25,.48,wave) * .44;
    col = mix(col, sheet, freeze);
  }
  col = mix(col, mist, uFog*.39) + vec3(.23,.32,.52)*uLightning;
  outColor = vec4(col*alpha,alpha);
}
