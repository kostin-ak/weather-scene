import { describe, expect, it } from 'vitest'
import { Wind } from './wind.ts'

const speeds = [0.12, 0.06, 0.03]
const weather = (windDirDeg: number) => ({ windDirDeg, windNorm: 0.4, gustNorm: 0.2 })

describe('Wind', () => {
  it.each([
    [270, 10, 0],
    [90, -10, 0],
    [0, 0, 10],
    [180, 0, -10],
  ])('from %d degrees', (dir, x, depth) => {
    const w = new Wind()
    w.advance(weather(dir!), 1, 0.1, 1, false, speeds)
    expect(w.x).toBeCloseTo(x!)
    expect(w.depth).toBeCloseTo(depth!)
    expect(w.cloudX[0]).toBeCloseTo(x! * 0.0012)
    expect(w.cloudY[0]).toBeCloseTo(-depth! * 0.0012)
  })
  it('integrates turns without replaying past motion after sleep', () => {
    const w = new Wind()
    for (let i = 0; i < 30; i++) w.advance(weather(270), i / 30, 1 / 30, 1, false, speeds)
    w.advance(weather(0), 1000, 999, 1, false, speeds)
    expect(w.dx).toBeCloseTo(10)
    expect(w.dz).toBeCloseTo(1)
    expect(w.cloudX[0]).toBeCloseTo(0.12)
    expect(w.cloudY[1]).toBeCloseTo(-0.006)
  })
  it('bounds gusts by the reported peak and respects reduced motion', () => {
    const w = new Wind()
    const params = { ...weather(270), gustNorm: 0.6 }
    for (let t = 0; t < 60; t++) {
      w.advance(params, t, 0.1, 1, false, speeds)
      expect(w.speed).toBeGreaterThanOrEqual(10)
      expect(w.speed).toBeLessThanOrEqual(21)
    }
    expect(w.dx).toBeGreaterThan(60)
    w.advance(params, 60, 0.1, 1, true, speeds)
    expect(w.x).toBe(10)
  })
  it('keeps ground motion still in calm weather', () => {
    const w = new Wind()
    w.advance({ windNorm: 0, gustNorm: 0, windDirDeg: 90 }, 1, 0.1, 0, false, speeds)
    expect(Math.abs(w.x) + Math.abs(w.depth)).toBe(0)
  })
})
