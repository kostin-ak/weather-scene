import { expect, it } from 'vitest'
import { registerExtension, resolveLook } from './custom.ts'
import { expandScenario, getScenario } from '../data/providers/mock.ts'
import thaw from '../../docs/examples/thaw.json'

const date = new Date('2026-12-31T23:12:00Z')
const snapshot = expandScenario(getScenario('wet-snow-zero')!, {
  lat: 50,
  lon: 0,
  locationName: 'Демо',
  realNow: date.getTime() / 1000,
})
const context = {
  date,
  snapshot,
  ice: 1,
  roofSnowCm: 4,
  branchSnowCm: 1,
  snowfallCm: 6,
  solarElevation: -9,
}
it('применяет вариант ночью, сохраняет декор и отключает правило после схода снега', () => {
  registerExtension(thaw)
  expect(resolveLook(date, 'auto', context)).toMatchObject({
    id: 'thaw',
    accent: '#ffd49f',
    decor: 'newyear',
  })
  expect(resolveLook(date, 'auto', { ...context, roofSnowCm: 0 }).sky).toBeUndefined()
  expect(resolveLook(date, 'auto', { ...context, snapshot: { ...snapshot, code: 95 } }).sky).toBeUndefined()
  expect(resolveLook(date, 'plain', context).sky).toBeUndefined()
  const noon = new Date('2026-12-31T12:00Z')
  expect(resolveLook(noon, 'auto', { ...context, date: noon, solarElevation: 20 }).accent).toBe(thaw.accent)
})
it('применяет приоритеты и отдельное условие календарной темы', () => {
  const when = { field: 'snowfallCm', op: 'gte', value: 5 }
  registerExtension({
    type: 'holiday',
    id: 'dec-ice',
    date: '12-31',
    label: 'Декабрь',
    when,
    decor: 'space',
    priority: 15,
  })
  expect(resolveLook(date, 'auto', context).decor).toBe('newyear')
  registerExtension({
    type: 'rule',
    id: 'deep-snow',
    label: 'Снег',
    priority: 100,
    when,
    decor: 'christmas',
  })
  expect(resolveLook(date, 'auto', context).decor).toBe('christmas')
  expect(resolveLook(date, 'auto', { ...context, snowfallCm: 1 }).decor).toBe('newyear')
})
it.each([
  { priority: 1001 },
  { when: undefined },
  { variants: [{ when: { any: [] } }] },
  { variants: [{ when: thaw.when, accent: 'red' }] },
])('отклоняет ошибку целиком %j', (patch) => {
  expect(() => registerExtension({ ...thaw, id: 'invalid-rule', ...patch })).toThrow()
})
