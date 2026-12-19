import { describe, expect, it, vi } from 'vitest'
import type { FullscreenTri, Program } from './gl.ts'
import { CloudLattice } from './lattice.ts'
import { Wind } from './wind.ts'

function setup() {
  const gl = {
    bindFramebuffer: vi.fn(),
    bindTexture: vi.fn(),
    bindVertexArray: vi.fn(),
    checkFramebufferStatus: () => 1,
    createFramebuffer: () => ({}),
    createTexture: vi.fn(() => ({})),
    drawArrays: vi.fn(),
    framebufferTexture2D: vi.fn(),
    scissor: vi.fn(),
    texImage2D: vi.fn(),
    texStorage2D: vi.fn(),
    texParameteri: vi.fn(),
    viewport: vi.fn(),
    FRAMEBUFFER_COMPLETE: 1,
  }
  const program = { use: vi.fn(), v2arr: vi.fn() }
  const wind = new Wind()
  const lattice = new CloudLattice()
  const update = (fog = false) =>
    lattice.update(
      gl as unknown as WebGL2RenderingContext,
      program as unknown as Program,
      { vao: {} } as FullscreenTri,
      wind,
      0,
      0.5,
      fog,
    )
  return { gl, program, wind, update }
}

describe('Weather noise lattice', () => {
  it('fills one atlas and reuses it while all origins stay in range', () => {
    const { gl, program, wind, update } = setup()
    const texture = update()
    wind.cloudY[0] = 1
    expect(update()).toBe(texture)

    expect(gl.createTexture).toHaveBeenCalledTimes(1)
    expect(gl.viewport.mock.calls).toEqual([[0, 0, 96, 1440]])
    expect(gl.scissor.mock.calls).toEqual([[0, 0, 96, 1440]])
    expect(gl.drawArrays).toHaveBeenCalledTimes(1)
    expect(program.v2arr).toHaveBeenCalledTimes(1)
  })

  it('redraws adjacent changed tiles together and skips unchanged bands between them', () => {
    const { gl, program, wind, update } = setup()
    update()
    const before = Array.from(program.v2arr.mock.calls[0]![2] as Float32Array)
    gl.scissor.mockClear()
    gl.drawArrays.mockClear()
    gl.viewport.mockClear()

    wind.cloudY[0] = 4
    wind.cloudY[2] = 4
    update()

    expect(gl.viewport.mock.calls).toEqual([[0, 0, 96, 1440]])
    expect(gl.scissor.mock.calls).toEqual([
      [0, 192, 96, 192],
      [0, 960, 96, 192],
    ])
    expect(gl.drawArrays).toHaveBeenCalledTimes(2)
    const after = Array.from(program.v2arr.mock.calls[1]![2] as Float32Array)
    expect(after.slice(8, 20)).toEqual(before.slice(8, 20))
    expect(after.slice(4, 8)).not.toEqual(before.slice(4, 8))
    expect(after.slice(20, 24)).not.toEqual(before.slice(20, 24))
  })

  it('updates only the three fog rows on activation and when fog leaves its window', () => {
    const { gl, wind, update } = setup()
    update()
    gl.scissor.mockClear()
    update(true)
    update(true)
    wind.dx = 200
    update(true)

    expect(gl.scissor.mock.calls).toEqual([
      [0, 1152, 96, 288],
      [0, 1152, 96, 288],
    ])
    expect(gl.createTexture).toHaveBeenCalledTimes(1)
  })
})
