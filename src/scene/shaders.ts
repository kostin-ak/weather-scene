/**
 * Сборка исходников шейдеров.
 *
 * `#version 300 es` обязан быть самой первой строкой источника — ни пробела,
 * ни перевода строки перед ним. Поэтому он не лежит в common.glsl, а
 * подставляется здесь, перед precision и общей библиотекой.
 *
 * Импорт через `?raw` вместо строк-шаблонов в TS: шейдеры остаются обычными
 * .glsl-файлами, которые подсвечиваются и линтуются как GLSL, а не как
 * содержимое строки.
 */

import common from './shaders/common.glsl?raw'
import quadVertRaw from './shaders/quad.vert.glsl?raw'
import skyFrag from './shaders/sky.frag.glsl?raw'
import cells from './shaders/cells.glsl?raw'
import latticeFrag from './shaders/lattice.frag.glsl?raw'
import cloudsFrag from './shaders/clouds.frag.glsl?raw'
import horizonFrag from './shaders/horizon.frag.glsl?raw'
import particlesVert from './shaders/particles.vert.glsl?raw'
import particlesFrag from './shaders/particles.frag.glsl?raw'
import boltFrag from './shaders/bolt.frag.glsl?raw'
import dropletsFrag from './shaders/droplets.frag.glsl?raw'
import brightFrag from './shaders/bright.frag.glsl?raw'
import blurFrag from './shaders/blur.frag.glsl?raw'
import glassFrag from './shaders/glass.frag.glsl?raw'

const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`

/** Фрагментный шейдер: заголовок + common + тело. */
function frag(body: string): string {
  return HEADER + common + '\n' + body
}

/** Вершинный шейдер с общей библиотекой (нужны hash11, TAU, vnoise). */
function vert(body: string): string {
  return HEADER + common + '\n' + body
}

export const QUAD_VERT = quadVertRaw

export const SKY_FRAG = frag(skyFrag)
export const LATTICE_FRAG = frag(latticeFrag)
export const CLOUDS_FRAG = frag(cells + cloudsFrag)
export const HORIZON_FRAG = frag(horizonFrag)
export const PARTICLES_VERT = vert(particlesVert)
export const PARTICLES_FRAG = frag(particlesFrag)
export const BOLT_FRAG = frag(boltFrag)
export const DROPLETS_FRAG = frag(dropletsFrag)
export const BRIGHT_FRAG = frag(brightFrag)
export const BLUR_FRAG = frag(blurFrag)
export const LIGHT_FRAG = frag('#define BAKE_LIGHT\n' + glassFrag)
export const GLASS_FRAG = frag(cells + glassFrag)
