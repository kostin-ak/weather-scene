import { describe, expect, it } from 'vitest'
import { diagnoseEncoding, repairUtf8FromBytes } from './encoding.ts'

/**
 * Мокбай «Демо»: UTF-8 байты, прочитанные как Latin-1.
 * Именно это возвращает RainmeterAPI.ReadString для значения из .ini.
 */
const demoBytes = [0xd0, 0x94, 0xd0, 0xb5, 0xd0, 0xbc, 0xd0, 0xbe]
const demoMojibake = String.fromCharCode(...demoBytes)

/** UTF-8 байты строки, прочитанные как Latin-1 — модель поведения моста. */
function asMojibake(s: string): string {
  const bytes: number[] = []
  for (const ch of new TextEncoder().encode(s)) bytes.push(ch)
  return String.fromCharCode(...bytes)
}

describe('repairUtf8FromBytes', () => {
  it('исправляет текст «Демо»', () => {
    expect(demoMojibake).not.toBe('Демо')
    expect(repairUtf8FromBytes(demoMojibake)).toBe('Демо')
  })

  it('каждая кириллическая буква в примере занимает два байта', () => {
    expect(demoMojibake).toHaveLength(8)
    expect(demoMojibake.charCodeAt(0)).toBe(0xd0)
    expect(demoMojibake.charCodeAt(2)).toBe(0xd0)
    expect(demoMojibake.charCodeAt(4)).toBe(0xd0)
    expect(demoMojibake.charCodeAt(6)).toBe(0xd0)
  })

  it('не трогает уже корректную кириллицу', () => {
    for (const s of ['Демо', 'Москва', 'Ясно', 'Ощущается как −2°', 'Переменная облачность']) {
      expect(repairUtf8FromBytes(s)).toBe(s)
    }
  })

  it('не трогает чистый ASCII', () => {
    for (const s of ['openmeteo', 'mock', 'mmHg', 'C:\\demo\\x.ini', '']) {
      expect(repairUtf8FromBytes(s)).toBe(s)
    }
  })

  it('идемпотентен: повторное применение ничего не ломает', () => {
    const once = repairUtf8FromBytes(demoMojibake)
    expect(repairUtf8FromBytes(once)).toBe(once)
  })

  it('возвращает исходную строку, если байты не образуют валидный UTF-8', () => {
    // 0xFF не может встречаться в UTF-8 вообще; fatal-декодер обязан отказать,
    // иначе вместо починки получились бы U+FFFD-заглушки.
    const broken = String.fromCharCode(0xff, 0xfe, 0x80)
    expect(repairUtf8FromBytes(broken)).toBe(broken)
  })

  it('не «чинит» обрезанный многобайтовый символ', () => {
    // Усечённый UTF-8: начало «О» (0xD0) без продолжения.
    const truncated = String.fromCharCode(0xd0)
    expect(repairUtf8FromBytes(truncated)).toBe(truncated)
  })

  it('работает для трёх- и четырёхбайтовых последовательностей', () => {
    const emoji = '🌧️' // 4 байта + вариационный селектор
    const cjk = '東京'
    expect(repairUtf8FromBytes(asMojibake(emoji))).toBe(emoji)
    expect(repairUtf8FromBytes(asMojibake(cjk))).toBe(cjk)
  })

  it('строка с кириллицей и латиницей вместе', () => {
    const s = 'Демо (Demo) + тест'
    expect(repairUtf8FromBytes(asMojibake(s))).toBe(s)
  })

  it('не изменяет строку, содержащую символы выше 0xFF, даже частично битую', () => {
    // Смесь: если хоть один символ выше 0xFF, считаем строку уже
    // декодированной и не трогаем — частичный ремонт опаснее отсутствия.
    const mixed = 'О' + String.fromCharCode(0xd0)
    expect(repairUtf8FromBytes(mixed)).toBe(mixed)
  })
})

const demoCp1251 = new TextDecoder('windows-1251').decode(new TextEncoder().encode('Демо'))

describe('repairUtf8FromBytes: CP1251', () => {
  it('восстанавливает текст после неверной интерпретации кодировки', () => {
    expect(repairUtf8FromBytes(demoCp1251)).toBe('Демо')
  })

  it('чинит CP1251-мокбай для строк разной длины', () => {
    for (const s of ['Демо', 'Москва', 'Санкт-Петербург', 'Нижний Новгород', 'Ё', 'Россия']) {
      const mojibake = new TextDecoder('windows-1251').decode(new TextEncoder().encode(s))
      expect(repairUtf8FromBytes(mojibake), `не починилось: ${s}`).toBe(s)
    }
  })

  it('кириллица через cp866 тоже чинится', () => {
    const s = 'Демо'
    const mojibake = new TextDecoder('cp866').decode(new TextEncoder().encode(s))
    expect(mojibake).not.toBe(s)
    expect(repairUtf8FromBytes(mojibake)).toBe(s)
  })
})

describe('repairUtf8FromBytes: безопасность для корректных строк', () => {
  /*
   * Это самые важные тесты группы. Репаратор вызывается на КАЖДОМ прочитанном
   * значении настроек, поэтому ложное срабатывание испортило бы правильное
   * название города — и пользователь увидел бы мусор вместо «Демо».
   */
  const CORRECT = [
    'Демо',
    'Москва',
    'Ясно',
    'Переменная облачность',
    'Ощущается как',
    'Санкт-Петербург',
    'Нижний Новгород',
    'Ростов-на-Дону',
    'Усть-Илимск',
    'Ёлка',
    '№5',
    'Комсомольск-на-Амуре',
    'А',
    'Я',
    'Ё',
    'й',
    'абвгдеёжзийклмнопрстуфхцчшщъыьэюя',
    'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ',
    'Смешанный mixed 123 текст',
  ]

  it.each(CORRECT)('не изменяет корректную строку %j', (s) => {
    expect(repairUtf8FromBytes(s)).toBe(s)
  })

  it('не изменяет строки, которые починить нельзя', () => {
    for (const s of ['', 'a', 'openmeteo', 'mock', 'mmHg', '   ', '12345', 'C:\\path\\to.ini']) {
      expect(repairUtf8FromBytes(s)).toBe(s)
    }
  })

  it('не трогает строку со случайной кириллицей, не являющуюся UTF-8-мокбаем', () => {
    // Случайные кириллические символы почти никогда не образуют валидный
    // UTF-8 после обратного отображения, поэтому должны остаться как есть.
    let damaged = 0
    for (let i = 0; i < 400; i++) {
      const len = 1 + (i % 9)
      let s = ''
      for (let j = 0; j < len; j++) {
        s += String.fromCharCode(0x410 + ((i * 7 + j * 13) % 64))
      }
      if (repairUtf8FromBytes(s) !== s) damaged++
    }
    // Допускаем единичные совпадения, но не массовое срабатывание.
    expect(damaged).toBeLessThan(10)
  })

  it('идемпотентен на всех видах входа', () => {
    for (const s of [demoMojibake, demoCp1251, 'Демо', 'openmeteo', '']) {
      const once = repairUtf8FromBytes(s)
      expect(repairUtf8FromBytes(once)).toBe(once)
    }
  })
})

describe('diagnoseEncoding', () => {
  it('не раскрывает исходный и исправленный текст в журнале', () => {
    expect(diagnoseEncoding(demoCp1251)).toBe('repaired=YES')
  })

  it('сообщает, что ремонт не нужен', () => {
    expect(diagnoseEncoding('Демо')).toBe('repaired=no')
    expect(diagnoseEncoding('openmeteo')).toBe('repaired=no')
  })

  it('не содержит переводов строк и кавычек, ломающих банг !Log', () => {
    for (const s of [demoMojibake, 'Демо', 'a"b\nc\rd', '']) {
      const out = diagnoseEncoding(s)
      expect(out).not.toMatch(/[\r\n"]/)
    }
  })
})
