import { expect, test } from 'vitest'
import { pools } from './puddles.ts'

test('no shoreline overlay on dry ground or missing readings', () => {
  for (const level of [-1, 0, .04, NaN]) expect(pools(level)).toBe('')
})

test('the shallower channel dries first and reflections stay anchored', () => {
  const low = pools(.2)
  const high = pools(1)
  expect(low).toContain('id="wet-west"')
  expect(low).not.toContain('id="wet-east"')
  expect(high).toContain('id="wet-east"')
  expect(high).toBe(pools(1.1))
  const light = (svg: string) => svg.match(/class="pool-light" d="([^"]+)"/)?.[1]
  expect(light(low)).toBeTruthy()
  expect(light(low)).toEqual(light(high))
})
