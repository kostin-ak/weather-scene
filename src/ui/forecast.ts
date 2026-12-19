import { t } from '../i18n.ts'
import './forecast.css'

import type { DailyPoint, WeatherSnapshot } from '../data/types.ts'
import {
  fmtClock,
  fmtDateShort,
  fmtPrecip,
  fmtTempUnit,
  fmtVisibility,
  fmtWind,
  weekdayFromDate,
  windDirectionLabel,
  windUnitLabel,
} from '../data/units.ts'
import { wmo } from '../data/wmo.ts'
import type { WindUnit } from '../platform/adapter.ts'
import { weatherGlyph } from './glyphs.ts'
import { icon } from './icons.ts'
import { buildHourlyView, renderHourly, type HourlyView } from './hourly.ts'

const visible = 6

type Metric = [label: string, value: string]

function hourlyMetrics({ point }: HourlyView, unit: WindUnit): Metric[] {
  const visibility = point.visibilityM >= 0 ? fmtVisibility(point.visibilityM) : t('Unavailable', 'Нет данных')
  return [
    [t('Temperature', 'Температура'), fmtTempUnit(point.tempC)],
    [t('Feels like', 'Ощущается'), fmtTempUnit(point.feelsLikeC)],
    [t('Chance of precipitation', 'Вероятность осадков'), `${Math.round(point.precipProb * 100)}%`],
    [t('Precipitation rate', 'Интенсивность'), `${fmtPrecip(point.precipMmH)} ${t('mm/h', 'мм/ч')}`],
    [t('Wind', 'Ветер'), `${fmtWind(point.windMs, unit)} ${windUnitLabel(unit)} ${windDirectionLabel(point.windDirDeg)}`],
    [t('Visibility', 'Видимость'), visibility],
  ]
}

function dailyMetrics(day: DailyPoint, offset: number): Metric[] {
  return [
    [t('Low', 'Минимум'), fmtTempUnit(day.tMinC)],
    [t('High', 'Максимум'), fmtTempUnit(day.tMaxC)],
    [t('Daily precipitation', 'Осадки за сутки'), `${fmtPrecip(day.precipSumMm)} ${t('mm', 'мм')}`],
    [t('Daily snowfall', 'Снег за сутки'), `${fmtPrecip(day.snowSumCm)} ${t('cm', 'см')}`],
    [t('Sunrise', 'Восход'), day.sunrise > 0 ? fmtClock(day.sunrise, offset) : t('Unavailable', 'Нет данных')],
    [t('Sunset', 'Закат'), day.sunset > 0 ? fmtClock(day.sunset, offset) : t('Unavailable', 'Нет данных')],
  ]
}

export class Forecast {
  private start = 0
  private hours: HourlyView[] = []
  private days: DailyPoint[] = []
  private last?: WeatherSnapshot
  private minute = -1
  private today = ''
  private unit: WindUnit = 'ms'
  private weekly = false
  private selected = ''
  private hoursEl: HTMLElement
  private daysEl: HTMLElement
  private hourlyTab: HTMLButtonElement
  private dailyTab: HTMLButtonElement
  private prev: HTMLButtonElement
  private next: HTMLButtonElement
  private detail: HTMLElement
  private detailTitle: HTMLElement
  private detailSummary: HTMLElement
  private detailMetrics: HTMLElement

  constructor(private panel: HTMLElement) {
    panel.insertAdjacentHTML(
      'afterbegin',
      `
      <nav aria-label="${t('Forecast', 'Прогноз')}">
        <button type="button" class="by-hour" aria-pressed="true">${t('Hourly', 'По часам')}</button>
        <button type="button" class="by-day" aria-pressed="false">${t('Weekly', 'На неделю')}</button>
        <div class="w-pages">
          <button type="button" aria-label="${t('Previous hours', 'Предыдущие часы')}">${icon('prev')}</button>
          <button type="button" aria-label="${t('Next hours', 'Следующие часы')}">${icon('next')}</button>
        </div>
      </nav>
      <div class="w-hourly"></div><div class="w-daily"></div>
      <section class="w-period-detail" id="forecast-detail" aria-labelledby="forecast-detail-title" hidden>
        <header>
          <div aria-live="polite">
            <h2 id="forecast-detail-title"></h2>
            <p class="w-period-summary"></p>
          </div>
          <button type="button" aria-label="${t('Close forecast details', 'Закрыть детали прогноза')}" title="${t('Close details', 'Закрыть детали')}">${icon('close')}</button>
        </header>
        <dl></dl>
      </section>`,
    )
    this.hoursEl = panel.querySelector('.w-hourly')!
    this.daysEl = panel.querySelector('.w-daily')!
    this.hourlyTab = panel.querySelector('.by-hour')!
    this.dailyTab = panel.querySelector('.by-day')!
    this.prev = panel.querySelector('.w-pages button:first-child')!
    this.next = panel.querySelector('.w-pages button:last-child')!
    this.detail = panel.querySelector('.w-period-detail')!
    this.detailTitle = this.detail.querySelector('h2')!
    this.detailSummary = this.detail.querySelector('p')!
    this.detailMetrics = this.detail.querySelector('dl')!

    this.prev.onclick = () => this.page(-1)
    this.next.onclick = () => this.page(1)
    this.hourlyTab.onclick = () => this.switchTo(false)
    this.dailyTab.onclick = () => this.switchTo(true)
    this.detail.querySelector('button')!.onclick = () => this.closeDetails(true)
    panel.addEventListener('keydown', (event) => this.onKeyDown(event))
    this.bindPeriodEvents()
  }

  private switchTo(weekly: boolean): void {
    if (this.weekly === weekly) return
    this.closeDetails()
    this.weekly = weekly
    this.panel.classList.toggle('weekly', weekly)
    this.hourlyTab.setAttribute('aria-pressed', String(!weekly))
    this.dailyTab.setAttribute('aria-pressed', String(weekly))
    this.indicateSelection()
  }

  private bindPeriodEvents(): void {
    let touch: PointerEvent | null = null
    this.hoursEl.addEventListener('pointerdown', (event) => {
      touch = event.isPrimary && event.pointerType === 'touch' ? event : null
    })
    this.hoursEl.addEventListener('pointercancel', () => { touch = null })
    this.hoursEl.addEventListener('pointerup', (event) => {
      if (!touch || touch.pointerId !== event.pointerId) return
      const dx = touch.clientX - event.clientX
      const dy = touch.clientY - event.clientY
      touch = null
      if (Math.abs(dx) > 28 && Math.abs(dx) > Math.abs(dy)) {
        this.page(Math.sign(dx))
      } else if (Math.abs(dx) <= 12 && Math.abs(dy) <= 12) {
        this.toggleDetails(event.target)
      }
    })

    this.panel.addEventListener('click', (event) => {
      if (event instanceof PointerEvent && event.pointerType === 'touch' &&
          event.target instanceof Node && this.hoursEl.contains(event.target)) return
      this.toggleDetails(event.target)
    })
  }

  private toggleDetails(target: EventTarget | null): void {
    if (!(target instanceof Element)) return
    const key = target.closest<HTMLButtonElement>('button[data-period]')?.dataset.period
    if (!key) return
    if (this.selected === key) this.closeDetails()
    else {
      this.selected = key
      this.showDetails()
    }
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (this.selected) this.closeDetails(true)
      else if (this.weekly) {
        this.switchTo(false)
        this.hourlyTab.focus()
      } else return
      event.preventDefault()
      return
    }

    const options = this.periodButtons()
    const index = options.findIndex((button) => button === event.target)
    if (index < 0) return
    let next = index
    if (event.key === (this.weekly ? 'ArrowUp' : 'ArrowLeft')) next--
    else if (event.key === (this.weekly ? 'ArrowDown' : 'ArrowRight')) next++
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = options.length - 1
    else return
    event.preventDefault()
    options[Math.max(0, Math.min(options.length - 1, next))]?.focus()
  }

  private periodButtons(): HTMLButtonElement[] {
    return [...(this.weekly ? this.daysEl : this.hoursEl).querySelectorAll<HTMLButtonElement>('button')]
  }

  private indicateSelection(): void {
    for (const button of this.periodButtons()) {
      button.setAttribute('aria-controls', this.detail.id)
      button.setAttribute('aria-expanded', String(button.dataset.period === this.selected))
    }
  }

  private showDetails(): void {
    const hour = this.weekly ? undefined : this.hours.find((h) => h.key === this.selected)
    const day = this.weekly ? this.days.find((d) => d.date === this.selected) : undefined
    if (!hour && !day) {
      this.closeDetails(this.detail.contains(document.activeElement))
      return
    }

    this.indicateSelection()
    this.detail.hidden = false
    const title = hour ? hour.title : `${weekdayFromDate(day!.date).full}, ${fmtDateShort(day!.date)}`
    const summary = hour ? hour.description : wmo(day!.code).long
    if (this.detailTitle.textContent !== title) this.detailTitle.textContent = title
    if (this.detailSummary.textContent !== summary) this.detailSummary.textContent = summary

    const metrics = hour ? hourlyMetrics(hour, this.unit) : dailyMetrics(day!, this.last!.tzOffsetSec)
    this.detailMetrics.replaceChildren(...metrics.map(([label, value]) => {
      const field = document.createElement('div')
      const term = document.createElement('dt')
      const data = document.createElement('dd')
      term.textContent = label
      data.textContent = value
      field.append(term, data)
      return field
    }))
  }

  private closeDetails(restoreFocus = false): void {
    const selected = this.selected
    this.selected = ''
    this.detail.hidden = true
    this.indicateSelection()
    if (restoreFocus) {
      const opener = this.periodButtons().find((button) => button.dataset.period === selected)
      const destination = opener ?? (this.weekly ? this.dailyTab : this.hourlyTab)
      destination.focus()
    }
  }

  private page(delta: number): void {
    const limit = Math.max(0, this.hours.length - visible)
    this.start = Math.max(0, Math.min(this.start + delta * visible, limit))
    this.prev.disabled = this.start === 0
    this.next.disabled = this.start === limit
    const hours = this.hours.slice(this.start, this.start + visible)
    renderHourly(this.hoursEl, hours)
    if (!this.weekly && this.selected && !hours.some((hour) => hour.key === this.selected)) {
      this.closeDetails(this.detail.contains(document.activeElement))
    }
    if (!this.weekly) {
      this.indicateSelection()
      if (delta && (document.activeElement === this.prev || document.activeElement === this.next)) {
        const options = this.periodButtons()
        const current = document.activeElement as HTMLButtonElement
        if (current.disabled) options[delta > 0 ? 0 : options.length - 1]?.focus()
      }
    }
  }

  private renderDays(date: string): void {
    const low = Math.min(...this.days.map((d) => d.tMinC))
    const high = Math.max(...this.days.map((d) => d.tMaxC))
    const scale = 96 / Math.max(1, high - low)
    const focused = (document.activeElement as HTMLElement | null)?.dataset.period
    this.daysEl.replaceChildren(
      ...this.days.map((d) => {
        const row = document.createElement('button')
        row.type = 'button'
        row.className = 'w-daily-row'
        row.dataset.period = d.date
        row.title = weekdayFromDate(d.date).full + ', ' + wmo(d.code).long
        const label = d.date === date ? t('Today', 'Сегодня') : weekdayFromDate(d.date).short
        row.setAttribute('aria-label', `${row.title}, ${fmtDateShort(d.date)}, ${t('from', 'от')} ${fmtTempUnit(d.tMinC)} ${t('to', 'до')} ${fmtTempUnit(d.tMaxC)}`)
        row.innerHTML = `<span>${label}</span><small>${fmtDateShort(d.date)}</small>
          ${weatherGlyph(d.code, true)}<span>${Math.round(d.tMinC)}°</span>
          <i><b style="left:${(d.tMinC - low) * scale}%;width:${4 + (d.tMaxC - d.tMinC) * scale}%"></b></i>
          <strong>${Math.round(d.tMaxC)}°</strong>`
        return row
      }),
    )
    if (!this.days.length) this.daysEl.textContent = t('No daily forecast available', 'Источник не передал прогноз по дням')
    if (this.weekly) {
      this.indicateSelection()
      if (focused) this.periodButtons().find((button) => button.dataset.period === focused)?.focus()
    }
  }

  update(snapshot: WeatherSnapshot, now: number, date: string, unit: WindUnit = 'ms'): void {
    const minute = Math.floor(now / 60)
    if (snapshot === this.last && minute === this.minute && date === this.today && unit === this.unit) return
    if (
      this.last?.source !== snapshot.source ||
      this.last.locationName !== snapshot.locationName ||
      this.last.lat !== snapshot.lat ||
      this.last.lon !== snapshot.lon ||
      (snapshot.source === 'mock' && (this.last.asOf !== snapshot.asOf || this.last.code !== snapshot.code))
    ) {
      this.start = 0
      this.closeDetails(this.detail.contains(document.activeElement))
    }
    this.hours = buildHourlyView(snapshot, now)
    this.page(0)
    if (this.last !== snapshot || this.today !== date) {
      this.days = snapshot.daily.filter((d) => d.date >= date).slice(0, 7)
      this.renderDays(date)
      this.dailyTab.textContent = snapshot.daily.length >= 7 ? t('Weekly', 'На неделю') : t('Daily', 'По дням')
    }
    this.minute = minute
    this.today = date
    this.unit = unit
    this.last = snapshot
    if (this.selected) this.showDetails()
  }
}
