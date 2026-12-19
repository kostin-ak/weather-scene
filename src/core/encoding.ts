/**
 * Ремонт строк, прочитанных из Rainmeter.
 *
 * Мост Rainmeter иногда передаёт байты UTF-8 как строку
 * в однобайтовой кодировке. BOM не защищает от этой ошибки.
 *
 * ПОЧЕМУ РЕМОНТ БЕЗОПАСЕН.
 *
 * Функция ничего не угадывает: она применяется только если
 *   (а) все коды символов ≤ 0xFF — то есть строка похожа на набор байтов, и
 *   (б) эти байты образуют ВАЛИДНЫЙ UTF-8 (TextDecoder с fatal:true).
 * В противном случае возвращается исходная строка. Корректная кириллица
 * имеет коды > 0xFF и потому не трогается вообще; чистый ASCII декодируется
 * сам в себя. Ложное срабатывание возможно лишь на строке, которая уже
 * является валидным UTF-8, прочитанным как Latin-1, — то есть ровно на том
 * случае, который мы и чиним.
 */

/** Наибольший код символа; 0 для пустой строки. */
function maxCharCode(s: string): number {
  let max = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c > max) max = c
  }
  return max
}

/**
 * Кодировки-кандидаты в порядке правдоподобия.
 *
 * Сначала проверяем windows-1251, затем консольную кодировку
 * cp866 и устаревшую koi8-r.
 *
 * Последний кандидат — `windows-1252`, и здесь важна точность наименования.
 * Раньше на этом месте стояло `iso-8859-1`, что выглядело как «байты как
 * есть», но WHATWG Encoding Standard ставит `iso-8859-1`, `latin1` и `l1`
 * в Алиасы windows-1252: TextDecoder('iso-8859-1') для байта 0x9E даёт
 * U+017E («ž»), а не U+009E. Именно это поведение и чинило CP1252-мокбай —
 * то есть случайность была несущей. Название приведено в соответствие с
 * фактическим поведением, чтобы замена кандидата на «честную» Latin-1 таблицу
 * не сломала CP1252 молча.
 */
const CANDIDATE_CODEPAGES: readonly string[] = [
  'windows-1251',
  'cp866',
  'koi8-r',
  'windows-1252',
]

const tableCache = new Map<string, Map<number, number> | null>()

/**
 * Обратная таблица «код символа → байт» для однобайтовой кодировки.
 *
 * TextEncoder умеет только UTF-8, поэтому таблицу строим сами: декодируем
 * все 256 байтов и инвертируем результат. Недопустимые в кодировке байты
 * дают U+FFFD и попадают в таблицу безвредно. Таблица кэшируется — она
 * одинакова для всех вызовов.
 */
function reverseTable(codepage: string): Map<number, number> | null {
  const cached = tableCache.get(codepage)
  if (cached !== undefined) return cached

  let table: Map<number, number> | null = null
  try {
    const all = new Uint8Array(256)
    for (let i = 0; i < 256; i++) all[i] = i
    const decoded = new TextDecoder(codepage).decode(all)
    table = new Map<number, number>()
    for (let i = 0; i < decoded.length && i < 256; i++) {
      const cc = decoded.charCodeAt(i)
      if (!table.has(cc)) table.set(cc, i)
    }
  } catch {
    table = null // кодировка не поддерживается рантаймом
  }
  tableCache.set(codepage, table)
  return table
}

/**
 * Проверка правдоподобия результата.
 *
 * Без неё репаратор портил КОРРЕКТНУЮ кириллицу. Реальный контрпример,
 * найденный тестом: «Ёлка» в cp866 даёт байты F0 AB AA A0, а это случайно
 * оказывается валидным UTF-8 (четырёхбайтовая последовательность), и
 * round-trip её подтверждает — отображение-то биективно. В результате «Ёлка»
 * превращалась в символ U+10ADA0 из дополнительной плоскости.
 *
 * Вывод: round-trip проверяет обратимость таблицы кодировки, но не
 * осмысленность текста. Поэтому результат дополнительно обязан лежать в
 * блоках современных письменностей, которыми вообще может быть записано
 * название города.
 *
 * Граница проведена по BMP намеренно. Дополнительные плоскости (U+10000+)
 * исключены целиком: именно там оказался мусорный символ из контрпримера
 * выше, а современных названий городов там нет. CJK, хангыль, арабица,
 * деванагари и прочие включены — они в BMP.
 */
function isPlausibleText(s: string): boolean {
  if (s.length === 0) return false
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    const ok =
      c < 0x80 || // Basic Latin
      (c >= 0xa0 && c <= 0xff) || // Latin-1 Supplement: ° ± (C1 0x80–0x9F отсекаются)
      (c >= 0x100 && c <= 0x24f) || // Latin Extended-A/B: Łódź, Praha
      (c >= 0x370 && c <= 0x3ff) || // Греческое письмо
      (c >= 0x400 && c <= 0x52f) || // Кириллица + дополнение
      (c >= 0x530 && c <= 0x58f) || // Армянское письмо
      (c >= 0x590 && c <= 0x5ff) || // Еврейское письмо
      (c >= 0x600 && c <= 0x6ff) || // Арабское письмо
      (c >= 0x900 && c <= 0x97f) || // Деванагари
      (c >= 0xe00 && c <= 0xe7f) || // Тайское письмо
      (c >= 0x10a0 && c <= 0x10ff) || // Грузинское письмо
      (c >= 0x2000 && c <= 0x206f) || // General Punctuation: — – «» …
      (c >= 0x20a0 && c <= 0x20cf) || // Валюты: ₽ €
      c === 0x2116 || // №
      (c >= 0x3040 && c <= 0x30ff) || // Хирагана и катакана
      (c >= 0x3130 && c <= 0x318f) || // Хангыль, совместимые чамо
      (c >= 0x4e00 && c <= 0x9fff) || // CJK
      (c >= 0xac00 && c <= 0xd7af) || // Слоги хангыля
      (c >= 0xff00 && c <= 0xffef) // Полуширинные и полноширинные формы
    if (!ok) return false
  }
  return true
}

/**
 * Есть ли в строке управляющие символы C1 (0x80–0x9F).
 *
 * В настоящем тексте их не бывает никогда. Зато они всегда присутствуют в
 * мокбае, полученном чтением UTF-8 как Latin-1, если исходный текст содержал
 * символы вне BMP: например UTF-8 представление 🌧️ начинается с F0 9F 8C A7,
 * и байт 0x9F становится именно C1-символом. Это однозначный признак,
 * позволяющий чинить emoji и экзотические письменности на быстром пути,
 * не ослабляя защиту для обычной кириллицы.
 */
function hasC1Controls(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c >= 0x80 && c <= 0x9f) return true
  }
  return false
}

/**
 * Попытка обратить мокбай, возникший при чтении UTF-8 как `codepage`.
 *
 * Возвращает null, если починка неприменима. Четыре независимых условия:
 *   1. каждый символ строки обязан существовать в этой кодировке;
 *   2. полученные байты обязаны быть ВАЛИДНЫМ UTF-8 (fatal-декодер);
 *   3. round-trip: повторное кодирование результата в ту же кодировку
 *      должно дать исходную строку;
 *   4. результат обязан быть правдоподобным текстом (см. isPlausibleText).
 *
 * Условия 3 и 4 не заменяют друг друга: round-trip отсекает необратимые
 * отображения, а правдоподобие — случайные валидные UTF-8 последовательности,
 * ведущие в экзотические диапазоны.
 *
 * Дискриминация хорошая и сама по себе: две подряд кириллические буквы в
 * CP1251 дают два байта ≥ 0xC0, а в UTF-8 после стартового байта обязательно
 * идёт продолжение 0x80–0xBF, поэтому корректная кириллица почти никогда не
 * декодируется как UTF-8. Мокбай же чередует 0xD0/0xD1 с 0x80–0xBF — ровно
 * так UTF-8 и кодирует кириллицу.
 */
function tryRepairCodepage(s: string, codepage: string): string | null {
  const table = reverseTable(codepage)
  if (!table) return null

  const bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) {
    const b = table.get(s.charCodeAt(i))
    if (b === undefined) return null
    bytes[i] = b
  }

  let fixed: string
  try {
    fixed = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
  if (fixed === s) return null
  if (!isPlausibleText(fixed)) return null

  try {
    const roundTrip = new TextDecoder(codepage).decode(new TextEncoder().encode(fixed))
    if (roundTrip !== s) return null
  } catch {
    return null
  }
  return fixed
}

/**
 * Восстанавливает строку, прочитанную через мост плагина с искажённой
 * кодировкой. Ничего не угадывает: если починка не доказуема, возвращается
 * исходная строка.
 *
 * @param s значение, полученное от RainmeterAPI.ReadString
 * @returns исправленная строка либо исходная, если чинить нечего/нельзя
 */
export function repairUtf8FromBytes(s: string): string {
  if (s.length === 0) return s

  // Быстрый путь: все коды ≤ 0xFF — байты отданы как Latin-1/CP1252.
  if (maxCharCode(s) <= 0xff) {
    // Наличие C1-управляющих символов — однозначный признак мокбая: в живом
    // тексте их не бывает. Это позволяет чинить emoji и BMP-экзотику, не
    // ослабляя проверку правдоподобия для обычного текста.
    const certainlyBytes = hasC1Controls(s)
    try {
      const bytes = new Uint8Array(s.length)
      for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i) & 0xff
      const fixed = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      if (fixed !== s && (certainlyBytes || isPlausibleText(fixed))) return fixed
    } catch {
      // Не валидный UTF-8: пробуем кодировки ниже, затем вернём как есть.
    }
    // Байты совпали с исходной строкой (чистый ASCII) — чинить нечего.
    if (isPlausibleText(s)) return s
  }

  // Медленный путь: в строке уже есть символы выше 0xFF, значит байты были
  // декодированы какой-то однобайтовой кодировкой. Перебираем кандидатов.
  for (const cp of CANDIDATE_CODEPAGES) {
    const fixed = tryRepairCodepage(s, cp)
    if (fixed !== null) return fixed
  }
  return s
}

/** Журнал не должен содержать название города даже в виде кодов символов. */
export function diagnoseEncoding(s: string): string {
  return repairUtf8FromBytes(s) !== s ? 'repaired=YES' : 'repaired=no'
}
