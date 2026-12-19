import { calendarTheme, themes } from './calendar.ts'
import { registerWeather } from '../mocks/extensions.ts'

import { compileCondition, type ConditionContext } from './conditions.ts'

interface Paint {
  accent?: string
  sky?: string
  trees?: string
  decor?: string
  paths?: Array<{ d: string; fill: string }>
}
interface Style extends Paint {
  id: string
  label: string
}
interface Variant extends Paint {
  when: unknown
}
type Extension = Style & {
  when?: unknown
  priority?: number
  variants?: Variant[]
} & (
    | { type: 'rule'; when: unknown }
    | { type: 'holiday'; date: string }
    | { type: 'month'; month: number }
    | { type: 'day'; from: number; to: number }
  )

const color = /^#[a-f0-9]{6}$/i
const extensions: Extension[] = []
const compiled = new WeakMap<object, (context: ConditionContext) => boolean>()
function prepare(item: { when?: unknown }) {
  compiled.set(item, compileCondition(item.when))
}
const presets = new Set(Object.keys(themes))
const check = (ok: unknown, field: string) => {
  if (!ok) throw new Error('Некорректное поле ' + field)
}

export function registerExtension(value: unknown): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Ожидается объект')
  if ('type' in value && value.type === 'weather') return registerWeather(value)
  const ext = value as Extension
  check(['holiday', 'day', 'month', 'rule'].includes(ext.type), 'type')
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
  else if (ext.type === 'day') {
    check(
      [ext.from, ext.to].every((n) => Number.isInteger(n) && n >= 0 && n <= 24) &&
        ext.from !== ext.to &&
        ext.from < 24,
      'from/to',
    )
  }
  if (ext.type === 'rule' || ext.when !== undefined) prepare(ext)
  if (ext.priority !== undefined)
    check(Number.isInteger(ext.priority) && Math.abs(ext.priority) <= 1000, 'priority')
  validatePaint(ext)
  if (ext.variants !== undefined) {
    check(Array.isArray(ext.variants) && ext.variants.length <= 16, 'variants')
    for (const variant of ext.variants) {
      check(
        variant &&
          typeof variant === 'object' &&
          Object.keys(variant).every((key) =>
            ['when', 'accent', 'trees', 'sky', 'decor', 'paths'].includes(key),
          ),
        'variant',
      )
      prepare(variant)
      validatePaint(variant)
    }
  }
  extensions.push(ext)
  themes[ext.id] = ext.label
}

function validatePaint(ext: Paint) {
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
}

const order = { month: 10, day: 20, holiday: 30, rule: 40 }

export function resolveLook(date: Date, choice: string, context?: ConditionContext): Style {
  const hour = date.getUTCHours()
  const md = date.toISOString().slice(5, 10)
  const matches = (item: { when?: unknown }) =>
    item.when === undefined || (!!context && compiled.get(item)?.(context) === true)
  let style: Style = { id: 'plain', label: themes.plain! }
  const apply = (ext: Extension) => {
    style = { ...style, ...ext }
    for (const variant of ext.variants ?? []) {
      if (matches(variant)) style = { ...style, ...variant }
    }
  }
  if (choice !== 'auto') {
    const ext = extensions.find((e) => e.id === choice)
    if (ext) apply(ext)
    else style.decor = choice
    return style
  }

  const active = extensions.filter((ext) => {
    if (ext.type === 'month' && ext.month !== date.getUTCMonth() + 1) return false
    if (ext.type === 'holiday' && ext.date !== md) return false
    if (
      ext.type === 'day' &&
      !(ext.from < ext.to ? hour >= ext.from && hour < ext.to : hour >= ext.from || hour < ext.to)
    )
      return false
    return matches(ext)
  })
  const priority = (e: Extension) => e.priority ?? order[e.type]
  active.sort((a, b) => priority(a) - priority(b))
  const holiday = calendarTheme(date)
  let pending = holiday !== 'plain'
  for (const ext of active) {
    if (pending && priority(ext) >= 30) {
      style.decor = holiday
      pending = false
    }
    apply(ext)
  }
  if (pending) style.decor = holiday
  return style
}

const painted = new WeakMap<HTMLElement, string>()
export function paintLook(root: HTMLElement, date: Date, choice: string, context?: ConditionContext): void {
  const look = resolveLook(date, choice, context)
  const key = JSON.stringify([look.id, look.decor, look.trees, look.sky, look.accent, look.paths])
  if (painted.get(root) === key) return
  painted.set(root, key)
  root.dataset.look = look.id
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
