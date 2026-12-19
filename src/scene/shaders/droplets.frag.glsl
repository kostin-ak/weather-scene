// ПРОХОД 5: поле капель и конденсата на стекле. Пишет КАРТУ ВЫСОТ, а не
// готовый цвет: саму рефракцию по этой карте делает glass.frag.
//
// ОТКЛОНЕНИЕ ОТ ПЛАНА, осознанное. План предполагал stateful ping-pong FBO
// с адвекцией и слиянием капель. Реализовано процедурно (без состояния) по
// трём причинам:
//   1. Детерминированность. Капли — чистая функция (seed, time), поэтому кадр
//      воспроизводим по ?seed= в URL. Stateful-буфер сделать воспроизводимым
//      нельзя: его содержимое зависит от истории кадров.
//   2. Не нужен сброс. При смене сценария или погоды stateful-буфер надо
//      чистить и «разогревать» заново, иначе старые капли висят в кадре.
//   3. Дешевле: один FBO вместо двух, и нет прохода на обновление.
//
// ПРО ИСТОРИЮ МОДЕЛИ ДВИЖЕНИЯ. Первая версия сдвигала во времени саму сетку
// ячеек, и это дало ровно те дефекты, которые заметил пользователь:
//   - всё поле капель непрерывно уползало по ветру, что читается как «капли
//     ездят влево-вправо»: двигался не капля, а весь узор целиком, как
//     панорамирующие обои;
//   - хвост рисовался всегда, поэтому даже неподвижная капля тащила за собой
//     след и выглядела как что-то ползущее, а не как капля воды.
// Сейчас сетка СТАТИЧНА, а движется каждая капля по своему циклу, повторяя
// реальное поведение: поверхностное натяжение держит каплю на месте, пока она
// не наберёт массу, затем она коротко сползает вниз и исчезает.

in vec2 vUv;
out vec4 outColor;

uniform vec2  uResolution;
uniform float uTime;
uniform float uSeed;
uniform float uDensity;       // 0..1, доля ячеек с каплей
uniform float uSpeed;         // интенсивность стекания
uniform vec2  uWind;          // подписанные боковой и встречный компоненты
uniform float uCondensation;  // 0..1, плёнка конденсата
uniform float uFrost;         // 0..1, иней
uniform float uFrostSeed;

/**
 * Одна ячейка: возвращает вклад своей единственной капли.
 *
 * @param local координаты точки в системе координат этой ячейки (0..1)
 * @param id    индекс ячейки для хешей
 */
float evalDropCell(
  vec2 local,
  vec2 id,
  float fallSpeed,
  float seedOff,
  float sizeBias
) {
  vec2 r1 = hash22(id + seedOff + uSeed);
  // Пустая ячейка не считает цикл, след и профиль капли.
  if (r1.x < 1.0 - uDensity) return 0.0;
  vec2 r2 = hash22(id + seedOff + uSeed + 91.7);

  // Якорь капли внутри ячейки. Разброс небольшой: крупная капля с большим
  // смещением выходила бы за границу участка и собиралась бы из кусков с
  // ЧУЖИМИ хешами от соседних ячеек, то есть буквально разваливалась.
  vec2 anchor = vec2(0.5) + (r1 - 0.5) * 0.55;

  /*
   * Цикл жизни. Большую часть времени капля висит неподвижно, последние 30%
   * цикла сползает. Период у каждой ячейки свой, поэтому капли падают
   * вразнобой, а не строем.
   */
  float period = mix(4.0, 12.0, r2.x);
  float cyc = fract(uTime / period + r2.y);
  float run = clamp((cyc - 0.70) / 0.30, 0.0, 1.0);
  // Плавное появление и исчезновение: без этого капли щёлкают на сбросе цикла.
  float lifeFade = smoothstep(0.0, 0.10, cyc) * smoothstep(1.0, 0.86, cyc);

  /*
   * Радиус ограничен 0.34 ячейки. Прежняя формула давала до 0.67 при
   * sizeBias 1.45 — такая капля не помещалась в участок, и её дорисовывали
   * соседи с другими хешами; отсюда «неестественные» капли.
   */
  float radius = min((0.095 + 0.13 * r1.y) * sizeBias, 0.22);

  // Якорь остаётся на месте. Встречный ветер усиливает стекание, боковой
  // отклоняет мокрый след в пределах ячейки.
  float slide = run * min(.75, fallSpeed * .63 * (1. + .18 * uWind.y));
  float shear = uWind.x * .19;
  vec2 center = vec2(clamp(anchor.x + shear * slide, radius, 1. - radius), anchor.y - slide);
  vec2 d = local - center;

  // Ядро капли.
  float core = smoothstep(radius, radius * 0.30, length(d));

  /*
   * Хвост рисуется ТОЛЬКО во время сползания и направлен против движения.
   * У стоящей капли следа быть не может; именно вечный хвост у дрейфующей
   * капли и делал картинку неестественной.
   */
  vec2 back = normalize(vec2(-shear, 1.0));
  float along = dot(d, back);                     // > 0 — позади капли
  float across = dot(d, vec2(-back.y, back.x));
  float tail = smoothstep(radius * 0.55, 0.0, abs(across)) *
               smoothstep(radius * 3.4, radius * 0.5, along) *
               0.45 * run;

  return clamp(core + tail, 0.0, 1.0) * lifeFade;
}

/**
 * Один слой капель: своя ячейка плюс соседняя СВЕРХУ.
 *
 * Второй сэмпл обязателен. Капля из верхней ячейки сползает в эту, и без него
 * её срезало бы границей участка — получился бы обрубок, а не капля.
 * Двух ячеек достаточно, потому что максимальное сползание (0.75) меньше
 * одной ячейки.
 *
 * Три слоя с разным масштабом дают параллакс: крупные капли ближе.
 */
float dropLayer(
  vec2 uv,
  float cells,
  float fallSpeed,
  float seedOff,
  float sizeBias
) {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  // Сетка статична: время в неё НЕ подмешивается.
  vec2 g = vec2(uv.x * aspect, uv.y) * cells;
  vec2 baseId = floor(g);
  vec2 f = fract(g);

  float acc = evalDropCell(f, baseId, fallSpeed, seedOff, sizeBias);
  acc += evalDropCell(
    f - vec2(0.0, 1.0),
    baseId + vec2(0.0, 1.0),
    fallSpeed,
    seedOff,
    sizeBias
  );
  return clamp(acc, 0.0, 1.0);
}

void main() {
  vec2 uv = vUv;

  // --- Капли: три слоя ---
  float drops = 0.0;
  if (uDensity > .001) {
    drops += dropLayer(uv, 12.0,  uSpeed * 1.35,  3.1, 1.45);  // ближние, крупные
    drops += dropLayer(uv, 24.0, uSpeed * 0.95, 17.3, 0.95);  // средние
    drops += dropLayer(uv, 45.0, uSpeed * 0.60, 41.9, 0.55);  // дальние, мелкие
  }
  drops = clamp(drops, 0.0, 1.0);

  // --- Мелкая роса: статичные капельки, которые не стекают ---
  float dew = 0.0;
  dew += smoothstep(0.62, 0.92, vnoise(uv * vec2(64.0 * (uResolution.x / max(uResolution.y,1.0)), 64.0) + uSeed)) * 0.55;
  dew += smoothstep(0.70, 0.95, vnoise(uv * 128.0 + uSeed + 5.0)) * 0.35;
  dew *= uCondensation * .33;

  // --- Плёнка конденсата ---
  // Равномерная мутность, которая сильнее у краёв (там стекло холоднее).
  float edgeDist = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  float film = .38 * uCondensation * (0.55 + 0.45 * smoothstep(0.4, 0.0, edgeDist));
  film *= 0.75 + 0.25 * vnoise(uv * 34.0 + 2.0);

  // Капли и хвосты «съедают» конденсат: там, где прошла вода, плёнка снята.
  // Это самая важная деталь эффекта — без неё стекло выглядит как два
  // несвязанных слоя, а не как одна мокрая поверхность.
  film *= (1.0 - drops * 0.85);

  // Кристаллы растут от рамки. Центр остаётся прозрачным даже в мороз.
  float frostEdge = 1. - smoothstep(.005, .055 + .25*uFrost, edgeDist);
  float frostMask = uFrost * frostEdge;
  float frost = 0.;
  if (frostMask > .002) {
    float big = fbmWarp(uv * 9.0 + uFrostSeed, 3, 1.2, 0.5);
    float plates = pow(clamp(1.0 - abs(big * 2.0 - 1.0), 0.0, 1.0), 3.0);
    float fine = fbmWarp(uv * 34.0 + uFrostSeed * 1.7, 4, 0.9, 0.6);
    float needles = pow(clamp(1.0 - abs(fine * 2.0 - 1.0), 0.0, 1.0), 6.0);

    float veins = 1. - abs(fbm(vec2(uv.x*52., uv.y*19. + uv.x*48.), 3)*2. - 1.);
    frost = clamp(frostMask * (plates * .65 + needles * .6 + pow(veins,9.)*.52), 0., 1.);
  }

  // Иней тоже подавляет конденсат: при сильном морозе вода вымерзает.
  film *= (1.0 - frost * 0.7);

  // R — высота капель (по ней glass.frag считает нормаль и рефракцию),
  // G — плёнка конденсата, B — иней, A — суммарная «мокрота» для specular.
  float height = clamp(drops * 0.85 + dew * 0.35, 0.0, 1.5);
  float wetness = clamp(height + film * 0.35, 0.0, 1.0);

  outColor = vec4(height, film, frost, wetness);
}
