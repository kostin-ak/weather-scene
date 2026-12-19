import { t, translate } from '../i18n.ts'
import type { HourlyPoint, WeatherSnapshot } from '../data/types.ts'
import { fmtClock, fmtDateShort, fmtTemp } from '../data/units.ts'
import { weatherGlyph } from './glyphs.ts'

import { wmo } from '../data/wmo.ts'

export interface HourlyView {
  key: string
  title: string
  point: HourlyPoint | WeatherSnapshot
  hourLabel: string
  tempLabel: string
  glyph: string
  precipProb: number
  isNow: boolean
  description: string
}

export function findNowIndex(snapshot: WeatherSnapshot, now: number): number {
  return snapshot.hourly.findIndex((point) => point.t > now)
}

export function buildHourlyView(snapshot: WeatherSnapshot, now: number): HourlyView[] {
  const first = findNowIndex(snapshot, now)
  const future = first < 0 ? [] : snapshot.hourly.slice(first, first + 23)
  return [snapshot, ...future].map((point, index) => {
    const isNow = index === 0
    const timestamp = 't' in point ? point.t : now
    const clock = fmtClock(timestamp, snapshot.tzOffsetSec)
    const localDate = new Date((timestamp + snapshot.tzOffsetSec) * 1000).toISOString().slice(0, 10)
    return {
      key: isNow ? 'now' : String(timestamp),
      title: isNow ? `${t('Now', 'Сейчас')} · ${clock}` : `${fmtDateShort(localDate)} · ${clock}`,
      point,
      hourLabel: isNow ? t('Now', 'Сейчас') : clock,
      tempLabel: fmtTemp(point.tempC).replace(/^\+/, '') + '°',
      glyph: weatherGlyph(point.code, isNow ? snapshot.isDay : isDaylight(timestamp, snapshot)),
      precipProb: point.precipProb,
      isNow,
      description: wmo(point.code).long,
    }
  })
}

function isDaylight(t: number, snapshot: WeatherSnapshot): boolean {
  const local = new Date((t + snapshot.tzOffsetSec) * 1000)
  const date = local.toISOString().slice(0, 10)
  const day = snapshot.daily.find((d) => d.date === date)
  if (day?.sunrise && day.sunset) return t >= day.sunrise && t < day.sunset
  return day ? snapshot.isDay : local.getUTCHours() >= 6 && local.getUTCHours() < 20
}
export function renderHourly(container: HTMLElement, view: HourlyView[]): void {
  while (container.childElementCount > view.length) container.lastElementChild?.remove()
  while (container.childElementCount < view.length) {
    const cell = document.createElement('button')
    cell.type = 'button'
    cell.className = 'w-hour'
    cell.innerHTML =
      '<span class="w-hour-t"></span>' +
      '<span class="w-hour-glyph"></span>' +
      '<span class="w-hour-v"></span>' +
      '<span class="w-hour-p"></span>'
    container.appendChild(cell)
  }

  for (let i = 0; i < view.length; i++) {
    const cell = container.children[i] as HTMLElement
    const v = view[i]!
    cell.classList.toggle('is-now', v.isNow)
    cell.dataset.period = v.key
    cell.title = `${translate(v.description)}, ${t('precipitation', 'осадки')} ${Math.round(v.precipProb * 100)}%`
    cell.setAttribute('aria-label', `${v.title}, ${v.tempLabel}, ${cell.title}`)
    setText(cell, '.w-hour-t', v.hourLabel)
    setGlyph(cell, '.w-hour-glyph', v.glyph)
    setText(cell, '.w-hour-v', v.tempLabel)
    // Вероятность осадков показываем только если она осмысленна: нули под
    // каждым часом — визуальный шум, который ничего не сообщает.
    setText(cell, '.w-hour-p', v.precipProb >= 0.25 ? `${Math.round(v.precipProb * 100)}%` : '')
  }
}

function setText(parent: HTMLElement, selector: string, text: string): void {
  const el = parent.querySelector(selector)
  if (el && el.textContent !== text) el.textContent = text
}

function setGlyph(parent: HTMLElement, selector: string, svgMarkup: string): void {
  const el = parent.querySelector<HTMLElement>(selector)
  if (!el) return
  if (glyphCache.get(el) !== svgMarkup) {
    el.innerHTML = svgMarkup
    glyphCache.set(el, svgMarkup)
  }
}
const glyphCache = new WeakMap<HTMLElement, string>()
