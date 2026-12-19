import { describe, expect, it } from 'vitest'
import {
  BLUR_FRAG,
  BOLT_FRAG,
  BRIGHT_FRAG,
  CLOUDS_FRAG,
  DROPLETS_FRAG,
  GLASS_FRAG,
  HORIZON_FRAG,
  LATTICE_FRAG,
  LIGHT_FRAG,
  PARTICLES_FRAG,
  PARTICLES_VERT,
  QUAD_VERT,
  SKY_FRAG,
} from './shaders.ts'

/**
 * Инварианты сборки шейдеров.
 *
 * Этот тест существует потому, что ошибка «комментарий перед #version»
 * стоит очень дорого: GLSL компилируется только в рантайме внутри WebView2,
 * поэтому без него единственный способ узнать о проблеме — собрать бандл,
 * перезагрузить скин в Rainmeter и прочитать лог. Здесь та же проверка
 * делается за миллисекунды.
 */

const SOURCES: ReadonlyArray<readonly [string, string]> = [
  ['QUAD_VERT', QUAD_VERT],
  ['PARTICLES_VERT', PARTICLES_VERT],
  ['SKY_FRAG', SKY_FRAG],
  ['CLOUDS_FRAG', CLOUDS_FRAG],
  ['HORIZON_FRAG', HORIZON_FRAG],
  ['LATTICE_FRAG', LATTICE_FRAG],
  ['LIGHT_FRAG', LIGHT_FRAG],
  ['PARTICLES_FRAG', PARTICLES_FRAG],
  ['BOLT_FRAG', BOLT_FRAG],
  ['DROPLETS_FRAG', DROPLETS_FRAG],
  ['BRIGHT_FRAG', BRIGHT_FRAG],
  ['BLUR_FRAG', BLUR_FRAG],
  ['GLASS_FRAG', GLASS_FRAG],
]

describe('сборка исходников шейдеров', () => {
  it.each(SOURCES)('%s: #version — самая первая строка', (_name, src) => {
    expect(src.startsWith('#version 300 es')).toBe(true)
  })

  it.each(SOURCES)('%s: ровно одна директива #version', (_name, src) => {
    const count = (src.match(/^#version/gm) ?? []).length
    expect(count).toBe(1)
  })

  it.each(SOURCES)('%s: объявлена точность float', (_name, src) => {
    expect(src).toMatch(/precision\s+highp\s+float\s*;/)
  })

  it.each(SOURCES)('%s: нет BOM и невидимых символов перед #version', (_name, src) => {
    expect(src.charCodeAt(0)).toBe(0x23) // '#'
  })

  it.each(SOURCES)('%s: есть точка входа main()', (_name, src) => {
    expect(src).toMatch(/void\s+main\s*\(\s*\)\s*\{/)
  })

  // QUAD_VERT — единственный полный исходник без common.glsl, он короткий
  // намеренно. Остальные обязаны содержать общую библиотеку.
  const WITH_COMMON = SOURCES.filter(([name]) => name !== 'QUAD_VERT')

  it.each(WITH_COMMON)('%s: common.glsl подмешан (объём > 1.5 КБ)', (_name, src) => {
    // common.glsl — около 3 КБ; если подмешивание сломается, источник
    // схлопнется до размера одного тела шейдера.
    expect(src.length).toBeGreaterThan(1500)
  })
})

describe('общая библиотека доступна всем фрагментным шейдерам', () => {
  const NEED_COMMON = [
    ['SKY_FRAG', SKY_FRAG, 'hash22'],
    ['CLOUDS_FRAG', CLOUDS_FRAG, 'fbmWarp'],
    ['HORIZON_FRAG', HORIZON_FRAG, 'vnoise'],
    ['PARTICLES_FRAG', PARTICLES_FRAG, 'vnoise'],
    ['BOLT_FRAG', BOLT_FRAG, 'sdSegment'],
    ['BRIGHT_FRAG', BRIGHT_FRAG, 'luminance'],
    ['GLASS_FRAG', GLASS_FRAG, 'sdRoundBox'],
  ] as const

  it.each(NEED_COMMON)('%s: содержит %s', (_name, src, symbol) => {
    expect(src).toContain(symbol)
  })

  it.each(NEED_COMMON)('%s: использует общие функции цвета', (_name, src) => {
    // aces/linearToSrgb есть в common и нужны финальному проходу;
    // проверяем, что common действительно попал в сборку, а не только объявлен.
    expect(src).toContain('float luminance(vec3 c)')
  })
})

describe('контракт выходов', () => {
  it('все фрагментные шейдеры пишут в outColor', () => {
    for (const [name, src] of SOURCES) {
      if (!name.endsWith('_FRAG')) continue
      expect(src, name).toContain('out vec4 outColor')
      expect(src, name).toMatch(/outColor\s*=/)
    }
  })

  it('вершинные шейдеры задают gl_Position', () => {
    for (const [name, src] of SOURCES) {
      if (!name.endsWith('_VERT')) continue
      expect(src, name).toContain('gl_Position')
    }
  })
})
