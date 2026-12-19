import { describe, expect, it } from 'vitest'
import { Backdrop, backdropLayout } from './backdrop.ts'
import type { SceneFrame } from '../data/derive.ts'
import type { Fbo } from './gl.ts'

describe('Weather backdrop', () => {
  it.each([
    [380, 620],
    [320, 541],
    [570, 930],
    [171, 279],
  ])('packs %i by %i without overlap', (w, h) => {
    const bottom = Math.floor(h! * 0.38)
    const layout = backdropLayout(w!, h!, 0.59, bottom)!
    expect(layout.rows).toBeLessThanOrEqual(layout.skyStart)
    expect(layout.skyStart).toBeLessThan(h! * 0.59)
    expect(layout.rows + bottom).toBeGreaterThan(h! * 0.59 + w! * 0.28)
  })
  it('rejects views where terrain and sky would share texels', () => {
    expect(backdropLayout(1920, 620, 0.59, 235)).toBeNull()
    expect(backdropLayout(1, 1, 0.59, 0)).toBeNull()
  })
  it('keeps the animated water outside the atlas and invalidates on freeze or thaw', () => {
    const gl = {
      createTexture: () => ({}),
      bindTexture() {},
      texImage2D() {},
      texParameteri() {},
      createFramebuffer: () => ({}),
      bindFramebuffer() {},
      framebufferTexture2D() {},
      FRAMEBUFFER_COMPLETE: 1,
      checkFramebufferStatus: () => 1,
    } as unknown as WebGL2RenderingContext
    const target = { width: 380, height: 620, format: 'rgba16f' } as Fbo
    const background = new Backdrop()
    const frame = { starVisibility: 0, cloudCoverage: [1, 1, 1], horizonY: 0.59 } as SceneFrame
    const prepare = (ice: number) => background.prepare(gl, target, 235, frame, 55, 107, 0.5, ice, 0)
    expect(prepare(0)).toBeNull()
    expect(prepare(0)).toMatchObject({ dirty: true, waterEnd: 366 })
    expect(prepare(0.85)).toMatchObject({ dirty: false, waterEnd: 366 })
    expect(prepare(1)).toMatchObject({ dirty: true, waterEnd: 235 })
    expect(prepare(1)).toMatchObject({ dirty: false, waterEnd: 235 })
    expect(prepare(0.99)).toMatchObject({ dirty: true, waterEnd: 366 })
  })
  it('skips transient, animated and clear scenes and retries allocation only after reset', () => {
    let allocations = 0
    const gl = {
      createTexture() {
        allocations++
        return null
      },
    } as unknown as WebGL2RenderingContext
    const target = { width: 380, height: 620, format: 'rgba16f' } as Fbo
    const background = new Backdrop()
    const frame = { starVisibility: 0, cloudCoverage: [1, 1, 1], horizonY: 0.59 } as SceneFrame
    const prepare = (ice = 1, flash = 0) =>
      background.prepare(gl, target, 235, frame, 55, 107, 0.5, ice, flash)
    expect(prepare()).toBeNull()
    expect(prepare(1, 0.05)).toBeNull()
    frame.starVisibility = 0.4
    expect(prepare()).toBeNull()
    frame.starVisibility = 0
    frame.cloudCoverage = [0, 0, 0]
    expect(prepare()).toBeNull()
    expect(allocations).toBe(0)
    frame.cloudCoverage = [1, 0, 0]
    expect(prepare(0.99)).toBeNull()
    expect(prepare()).toBeNull()
    expect(allocations).toBe(1)
    background.reset(gl)
    prepare()
    prepare()
    expect(allocations).toBe(2)
  })
})
