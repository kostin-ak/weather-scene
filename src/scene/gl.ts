/**
 * Тонкий слой над WebGL2: компиляция шейдеров, программы с кэшем uniform'ов,
 * FBO с пинг-понгом, fullscreen-треугольник, инстансинг.
 *
 * Намеренно без abstraction-слоёв вроде «сцена/материал/меш»: у нас ровно
 * семь проходов, все они fullscreen- или instanced-quad, и любая общая
 * абстракция только спрятала бы то, что важно отлаживать.
 */

export type TextureFormat = 'rgba8' | 'rgba16f' | 'rgba32f'

export interface GlError extends Error {
  readonly log: string
}

function makeError(kind: string, source: string, log: string): GlError {
  const numbered = source
    .split('\n')
    .map((line, i) => `${String(i + 1).padStart(4, ' ')}| ${line}`)
    .join('\n')
  const err = new Error(`${kind} compile failed:\n${log}\n\n--- source ---\n${numbered}`) as GlError
  Object.defineProperty(err, 'log', { value: log })
  return err
}

export function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('gl.createShader returned null')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? '(no log)'
    gl.deleteShader(shader)
    throw makeError(type === gl.VERTEX_SHADER ? 'vertex' : 'fragment', source, log)
  }
  return shader
}

/**
 * Программа с ленивым кэшем uniform-локаций.
 *
 * getUniformLocation — не бесплатная операция, а у нас ~30 uniform'ов на
 * проход и 60 кадров в секунду. Кэш обязателен.
 */
// Раскладка текстур общая для программ одного контекста. Выделение
// буферов меняет активную привязку и инвалидирует кэш.
const bindings = new WeakMap<WebGL2RenderingContext, (WebGLTexture | null)[]>()

export class Program {
  readonly program: WebGLProgram
  private uniforms = new Map<string, WebGLUniformLocation | null>()
  readonly name: string

  constructor(gl: WebGL2RenderingContext, vertSrc: string, fragSrc: string, name = 'program') {
    this.name = name
    const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc)
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc)
    const prog = gl.createProgram()
    if (!prog) {
      gl.deleteShader(vs)
      gl.deleteShader(fs)
      throw new Error('gl.createProgram returned null')
    }
    gl.attachShader(prog, vs)
    gl.attachShader(prog, fs)
    gl.linkProgram(prog)
    // Шейдеры уже слинкованы в программу, отдельные объекты можно освободить.
    gl.deleteShader(vs)
    gl.deleteShader(fs)

    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog) ?? '(no log)'
      gl.deleteProgram(prog)
      throw makeError(`program "${name}"`, fragSrc, log)
    }
    this.program = prog
  }

  // Значения uniform принадлежат программе и сохраняются между вызовами useProgram.
  private readonly scalars = new Map<string, number>()
  private readonly vectors = new Map<string, number[]>()

  private vectorChanged(name: string, x: number, y: number, z = 0): boolean {
    const prev = this.vectors.get(name)
    if (!prev) this.vectors.set(name, [x, y, z])
    else {
      if (prev[0] === x && prev[1] === y && prev[2] === z) return false
      prev[0] = x
      prev[1] = y
      prev[2] = z
    }
    return true
  }

  use(gl: WebGL2RenderingContext): void {
    gl.useProgram(this.program)
  }

  loc(gl: WebGL2RenderingContext, name: string): WebGLUniformLocation | null {
    let l = this.uniforms.get(name)
    if (l === undefined) {
      l = gl.getUniformLocation(this.program, name)
      this.uniforms.set(name, l)
    }
    return l
  }

  /**
   * Установка uniform'ов.
   *
   * Молча пропускает отсутствующие location: оптимизатор GLSL вырезает
   * неиспользованные uniform'ы, и getUniformLocation возвращает для них null.
   * Бросать ошибку в таком случае означало бы ломать рендер из-за легальной
   * оптимизации компилятора.
   */
  f1(gl: WebGL2RenderingContext, name: string, v: number): void {
    const l = this.loc(gl, name)
    if (l && this.scalars.get(name) !== v) {
      this.scalars.set(name, v)
      gl.uniform1f(l, v)
    }
  }
  f2(gl: WebGL2RenderingContext, name: string, x: number, y: number): void {
    const l = this.loc(gl, name)
    if (l && this.vectorChanged(name, x, y)) gl.uniform2f(l, x, y)
  }
  f3(gl: WebGL2RenderingContext, name: string, x: number, y: number, z: number): void {
    const l = this.loc(gl, name)
    if (l) gl.uniform3f(l, x, y, z)
  }
  f4(gl: WebGL2RenderingContext, name: string, x: number, y: number, z: number, w: number): void {
    const l = this.loc(gl, name)
    if (l) gl.uniform4f(l, x, y, z, w)
  }
  i1(gl: WebGL2RenderingContext, name: string, v: number): void {
    const l = this.loc(gl, name)
    if (l) gl.uniform1i(l, v)
  }
  v3arr(gl: WebGL2RenderingContext, name: string, v: ArrayLike<number>): void {
    const l = this.loc(gl, name)
    if (l && this.vectorChanged(name, v[0]!, v[1]!, v[2]!)) gl.uniform3fv(l, v as Float32List)
  }
  /**
   * Массив vec2. Имя для массивного uniform'а задаётся как `uBolt[0]`:
   * часть драйверов не находит локацию по голому `uBolt`.
   */
  v2arr(gl: WebGL2RenderingContext, name: string, v: ArrayLike<number>): void {
    const l = this.loc(gl, name)
    if (l) gl.uniform2fv(l, v as Float32List)
  }
  tex(gl: WebGL2RenderingContext, name: string, texture: WebGLTexture | null, unit: number): void {
    const l = this.loc(gl, name)
    let slots = bindings.get(gl)
    if (!slots) {
      slots = []
      bindings.set(gl, slots)
    }
    if (slots[unit] !== texture) {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      slots[unit] = texture
    }
    if (l && this.scalars.get(name) !== unit) {
      this.scalars.set(name, unit)
      gl.uniform1i(l, unit)
    }
  }

  dispose(gl: WebGL2RenderingContext): void {
    gl.deleteProgram(this.program)
    this.uniforms.clear()
  }
}

/* ------------------------------------------------------------------ */
/* FBO                                                                 */
/* ------------------------------------------------------------------ */

export interface Fbo {
  fb: WebGLFramebuffer
  tex: WebGLTexture
  width: number
  height: number
  format: TextureFormat
}

function internalFormatFor(gl: WebGL2RenderingContext, format: TextureFormat, floatOk: boolean): {
  internal: number
  type: number
} {
  if (format === 'rgba32f' && floatOk) return { internal: gl.RGBA32F, type: gl.FLOAT }
  if (format === 'rgba16f' && floatOk) {
    return { internal: gl.RGBA16F, type: gl.HALF_FLOAT }
  }
  return { internal: gl.RGBA8, type: gl.UNSIGNED_BYTE }
}

export function createFbo(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  format: TextureFormat,
  floatOk: boolean,
  filterLinear = true,
): Fbo {
  const w = Math.max(1, Math.round(width))
  const h = Math.max(1, Math.round(height))
  const { internal, type } = internalFormatFor(gl, format, floatOk)

  const tex = gl.createTexture()
  if (!tex) throw new Error('createTexture returned null')
  bindings.delete(gl)
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, gl.RGBA, type, null)

  // HALF_FLOAT без линейной фильтрации не поддерживается на всех драйверах,
  // но в WebGL2 linear для RGBA16F обязателен к поддержке (в отличие от WebGL1).
  const filter = filterLinear ? gl.LINEAR : gl.NEAREST
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  const fb = gl.createFramebuffer()
  if (!fb) {
    gl.deleteTexture(tex)
    throw new Error('createFramebuffer returned null')
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)

  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(fb)
    gl.deleteTexture(tex)
    throw new Error(`Framebuffer incomplete (0x${status.toString(16)}) for ${format} ${w}x${h}`)
  }

  return { fb, tex, width: w, height: h, format }
}

export function deleteFbo(gl: WebGL2RenderingContext, fbo: Fbo | null): void {
  if (!fbo) return
  bindings.delete(gl)
  gl.deleteFramebuffer(fbo.fb)
  gl.deleteTexture(fbo.tex)
}

/** Пинг-понг пара для stateful-проходов (симуляция капель). */
export class PingPong {
  a: Fbo
  b: Fbo

  constructor(a: Fbo, b: Fbo) {
    this.a = a
    this.b = b
  }

  get read(): Fbo {
    return this.a
  }
  get write(): Fbo {
    return this.b
  }

  swap(): void {
    const t = this.a
    this.a = this.b
    this.b = t
  }

  dispose(gl: WebGL2RenderingContext): void {
    deleteFbo(gl, this.a)
    deleteFbo(gl, this.b)
  }
}

/* ------------------------------------------------------------------ */
/* Геометрия                                                           */
/* ------------------------------------------------------------------ */

/**
 * Fullscreen-треугольник вместо двух треугольников на quad.
 *
 * Один треугольник покрывает весь экран и не даёт диагонального шва, на
 * котором при интерполяции иногда виден артефакт. Плюс в 2 раза меньше
 * вершин и нет лишних вызовов фрагментного шейдера.
 */
export interface FullscreenTri {
  vao: WebGLVertexArrayObject
}

export function createFullscreenTri(gl: WebGL2RenderingContext): FullscreenTri {
  const vao = gl.createVertexArray()
  if (!vao) throw new Error('createVertexArray returned null')
  vertexArrays.delete(gl)
  gl.bindVertexArray(vao)

  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  // Три вершины, покрывающие экран с запасом: (-1,-1), (3,-1), (-1,3).
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

  gl.bindVertexArray(null)
  return { vao }
}

// Все полноэкранные проходы используют одну геометрию. Между ними
// привязка VAO сохраняется, меняется только при переходе к осадкам.
const vertexArrays = new WeakMap<WebGL2RenderingContext, WebGLVertexArrayObject>()
function bindGeometry(gl: WebGL2RenderingContext, vao: WebGLVertexArrayObject) {
  if (vertexArrays.get(gl) === vao) return
  gl.bindVertexArray(vao)
  vertexArrays.set(gl, vao)
}

export function drawFullscreenTri(gl: WebGL2RenderingContext, tri: FullscreenTri): void {
  bindGeometry(gl, tri.vao)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
}

/**
 * Инстанс-квад для частиц.
 * location 0 — угол квада, location 1 — данные инстанции (сид, глубина, фаза,
 * латеральное смещение).
 */
export interface InstancedQuads {
  vao: WebGLVertexArrayObject
  instanceCount: number
}

export function createInstancedQuads(
  gl: WebGL2RenderingContext,
  maxInstances: number,
): InstancedQuads {
  const vao = gl.createVertexArray()
  if (!vao) throw new Error('createVertexArray returned null')
  vertexArrays.delete(gl)
  gl.bindVertexArray(vao)

  const cornerBuf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf)
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5]),
    gl.STATIC_DRAW,
  )
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

  // Данные инстанции генерируются детерминированным ГПСЧ, а не случайными
  // числами при запуске: иначе каждый reload давал бы другой рисунок дождя,
  // и сравнивать кадры стало бы невозможно.
  const data = new Float32Array(maxInstances * 4)
  let state = 0x9e3779b9
  const rand = (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  for (let i = 0; i < maxInstances; i++) {
    data[i * 4 + 0] = rand() // seed
    data[i * 4 + 1] = rand() // depth band 0..1
    data[i * 4 + 2] = rand() // phase
    data[i * 4 + 3] = rand() // lateral
  }

  const instBuf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf)
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  gl.enableVertexAttribArray(1)
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, 0)
  gl.vertexAttribDivisor(1, 1)

  gl.bindVertexArray(null)
  return { vao, instanceCount: maxInstances }
}

export function drawInstancedQuads(
  gl: WebGL2RenderingContext,
  quads: InstancedQuads,
  count: number,
): void {
  const n = Math.max(0, Math.min(count, quads.instanceCount))
  if (n === 0) return
  bindGeometry(gl, quads.vao)
  gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n)
}
