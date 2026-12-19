import { calendarTheme, themes } from './calendar.ts'
import { registerWeather } from '../mocks/extensions.ts'

interface Style {
  id: string
  label: string
  accent?: string
  sky?: string
  trees?: string
  decor?: string
  paths?: Array<{ d: string; fill: string }>
}
type Extension = Style &
  (
    | { type: 'holiday'; date: string }
    | { type: 'month'; month: number }
    | { type: 'day'; from: number; to: number }
  )

const color = /^#[a-f0-9]{6}$/i
const extensions: Extension[] = []
const presets = new Set(Object.keys(themes))
const check = (ok: unknown, field: string) => {
  if (!ok) throw new Error('Некорректное поле ' + field)
}

export function registerExtension(value: unknown): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Ожидается объект')
  if ('type' in value && value.type === 'weather') return registerWeather(value)
  const ext = value as Extension
  check(['holiday', 'day', 'month'].includes(ext.type), 'type')
  check(typeof ext.id === 'string' && /^[a-z][a-z0-9-]{1,39}$/.test(ext.id) && !(ext.id in themes), 'id')
  check(typeof ext.label === 'string' && ext.label.trim() && ext.label.length <= 40, 'label')
  if (ext.type === 'holiday') {
    const parsed = new Date('2000-' + ext.date + 'T00:00Z')
    check(
      typeof ext.date === 'string' &&
        Number.isFinite(+parsed) &&
        parsed.toISOString().slice(5, 10) === ext.date,
      'date',
    )
  } else if (ext.type === 'month')
    check(Number.isInteger(ext.month) && ext.month >= 1 && ext.month <= 12, 'month')
  else {
    check(
      [ext.from, ext.to].every((n) => Number.isInteger(n) && n >= 0 && n <= 24) &&
        ext.from !== ext.to &&
        ext.from < 24,
      'from/to',
    )
  }
  for (const item of [ext.accent, ext.sky, ext.trees]) {
    if (item !== undefined) check(typeof item === 'string' && color.test(item), 'цвет')
  }
  if (ext.decor !== undefined) check(presets.has(ext.decor) && ext.decor !== 'auto', 'decor')
  if (ext.paths !== undefined) {
    check(Array.isArray(ext.paths) && ext.paths.length <= 32, 'paths')
    for (const path of ext.paths) {
      check(
        typeof path.d === 'string' &&
          path.d.length <= 2048 &&
          /^[Mm][MmZzLlHhVvCcSsQqTtAa0-9., +\-]*$/.test(path.d),
        'd',
      )
      check(typeof path.fill === 'string' && color.test(path.fill), 'fill')
    }
  }
  extensions.push(ext)
  themes[ext.id] = ext.label
}

export function resolveLook(date: Date, choice: string) {
  const hour = date.getUTCHours()
  const md = date.toISOString().slice(5, 10)
  const byId = (id: string) => extensions.find((ext) => ext.id === id)
  let style: Style = { id: 'plain', label: themes.plain! }
  if (choice === 'auto') {
    // Цвета накладываются от общего к частному. Праздник имеет приоритет.
    for (const type of ['month', 'day', 'holiday']) {
      if (type === 'holiday' && calendarTheme(date) !== 'plain') style.decor = calendarTheme(date)
      for (const ext of extensions) {
        if (ext.type !== type) continue
        const match =
          ext.type === 'month'
            ? ext.month === date.getUTCMonth() + 1
            : ext.type === 'holiday'
              ? ext.date === md
              : ext.from < ext.to
                ? hour >= ext.from && hour < ext.to
                : hour >= ext.from || hour < ext.to
        if (match) style = { ...style, ...ext }
      }
    }
  } else style = byId(choice) ?? { ...style, decor: choice }
  return style
}

export function paintLook(root: HTMLElement, date: Date, choice: string): void {
  const look = resolveLook(date, choice)
  root.dataset.theme = look.decor ?? 'plain'
  root.classList.toggle('custom-trees', !!look.trees)
  for (const [name, val] of [
    ['--accent', look.accent],
    ['--custom-trees', look.trees],
    ['--custom-sky', look.sky ? look.sky + '55' : undefined],
  ] as const) {
    if (val) root.style.setProperty(name, val)
    else root.style.removeProperty(name)
  }
  const layer = root.querySelector('.custom-art')!
  layer.replaceChildren(
    ...(look.paths ?? []).map(({ d, fill }) => {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      path.setAttribute('d', d)
      path.setAttribute('fill', fill)
      return path
    }),
  )
}
