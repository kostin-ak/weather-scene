import { describe, expect, it } from 'vitest'
import { registerExtension, resolveLook } from './custom.ts'
import { calendarTheme, themes } from './calendar.ts'
import { celebrations } from './celebrations.ts'
import { getScenario } from '../data/providers/mock.ts'
import dusk from '../../docs/examples/dusk.json'
import october from '../../docs/examples/october.json'
import star from '../../docs/examples/star.json'
import winter from '../../docs/examples/winter.json'

describe('Расширения из примеров', () => {
  it('применяет правила по часам, месяцам и датам без подмены погоды', () => {
    for (const item of [dusk, october, star, winter]) registerExtension(item)
    expect(getScenario(winter.id)?.current.tempC).toBe(-8)
    const autumn = new Date('2026-10-15T19:00Z')
    expect(resolveLook(autumn, 'auto')).toMatchObject({ trees: october.trees, accent: dusk.accent })
    expect(resolveLook(new Date('2026-08-12T20:00Z'), 'auto').paths).toEqual(star.paths)
    expect(resolveLook(autumn, 'plain').sky).toBeUndefined()
    expect(resolveLook(autumn, star.id).paths).toEqual(star.paths)
    expect(() => registerExtension(dusk)).toThrow()
  })
  it('переносит диапазон через полночь', () => {
    registerExtension({ ...dusk, id: 'midnight', from: 23, to: 4 })
    expect(resolveLook(new Date('2026-06-03T00:00Z'), 'auto').id).toBe('midnight')
    expect(resolveLook(new Date('2026-06-03T04:00Z'), 'auto').id).toBe('plain')
  })
  it.each([
    { date: '02-30' },
    { accent: 'url(x)' },
    { id: 'constructor' },
    { paths: [{ d: 'M0 0<script>', fill: '#ffffff' }] },
  ])('отклоняет ошибочные поля %j', (patch) => {
    expect(() => registerExtension({ ...star, id: 'bad-look', ...patch })).toThrow()
  })
  it.each([
    ['04-12', 'space'],
    ['04-22', 'earth-day'],
    ['05-01', 'may-day'],
    ['07-20', 'moon'],
    ['05-09', 'victory'],
    ['06-12', 'country'],
    ['09-01', 'school'],
  ])('учитывает %s', (md, decor) => {
    expect(calendarTheme(new Date('2026-' + md + 'T00:00Z'))).toBe(decor)
  })
  it.each([
    ['earth-day', 'День Земли'],
    ['may-day', 'Праздник Весны и Труда'],
  ])('даёт выбрать тему %s вручную вне праздничной даты', (id, label) => {
    const date = new Date('2026-04-23T12:00Z')
    expect(calendarTheme(date)).toBe('plain')
    expect(themes[id]).toBe(label)
    expect(resolveLook(date, id).decor).toBe(id)
    expect(celebrations()).toContain(`class="${id}"`)
  })
})
