import type { LakeState } from '../scene/lake.ts'
import type { SceneFrame } from '../data/derive.ts'
import type { UiValues, WeatherSnapshot } from '../data/types.ts'
import type { WidgetSettings } from '../platform/adapter.ts'
import { fmtClock, pressureUnitLabel, uvLabel, windUnitLabel } from '../data/units.ts'
import { Forecast } from './forecast.ts'
import { Gallery } from './gallery.ts'
import { LakeDetail } from './lake-detail.ts'
import { Lighting } from './lighting.ts'
import { landscape } from './landscape.ts'
import { seasonFor } from './calendar.ts'
import { icon } from './icons.ts'

export interface WidgetUpdate {
  lake: LakeState
  snapshot: WeatherSnapshot
  ui: UiValues
  frame: SceneFrame
  settings: WidgetSettings
  now: number
  stale: boolean
  error: string | null
}

const labels = {
  wind: 'Ветер',
  humidity: 'Влажность',
  pressure: 'Давление',
  uv: 'УФ-индекс',
  visibility: 'Видимость',
  dew: 'Точка росы',
}
const sources = { mock: 'Демо', synthetic: 'Симуляция', openmeteo: 'Open-Meteo', owm: 'OpenWeather' }
const dateFmt = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'UTC',
  weekday: 'short',
  day: 'numeric',
  month: 'long',
})

export class Widget {
  private root = document.createElement('div')
  private lighting: Lighting
  private lakeDetail: LakeDetail
  private forecast: Forecast
  private gallery: Gallery

  constructor(container: HTMLElement, onSettings: () => void, onRetry: () => void) {
    this.root.className = 'w-root loading'
    this.root.innerHTML = `
      ${landscape()}
      <div class="w-veil"></div>
      <header class="w-head">
        ${icon('location')}<strong class="w-loc"></strong>
        <button class="w-gallery" title="Темы и погода" aria-label="Галерея" aria-haspopup="dialog">${icon('gallery')}</button>
        <button class="w-settings" title="Настройки" aria-label="Настройки" aria-haspopup="dialog">${icon('settings')}</button>
      </header>
      <div class="w-main">
        <div class="w-time"><span class="w-clock"></span><span class="w-date"></span></div>
        <div class="w-temp"><span class="w-temp-v"></span><span>°</span></div>
        <strong class="w-cond"></strong>
        <div class="w-feels"></div>
      </div>
      <button class="w-house" aria-label="Зажечь свет в домике" aria-pressed="false" title="Свет в домике"></button>
      <button class="w-return" hidden>Выйти из демо ${icon('close')}</button>
      <section class="w-panel">
        <div class="w-details">${(Object.keys(labels) as Array<keyof typeof labels>)
          .map((k) => `<div><span>${icon(k)}${labels[k]}</span><strong class="v-${k}"></strong></div>`)
          .join('')}</div>
        <footer>
          <span title="Восход">${icon('sunrise')}<span class="w-rise"></span></span>
          <span title="Закат">${icon('sunset')}<span class="w-set"></span></span>
          <button class="w-source" aria-label="Обновить погоду"><span></span>${icon('refresh')}</button>
        </footer>
      </section>
      <div class="w-status" role="status"><strong></strong><button>Повторить</button></div>`
    container.append(this.root)
    this.lakeDetail = new LakeDetail(this.root)
    this.lighting = new Lighting(this.root)
    this.gallery = new Gallery(this.root)
    this.forecast = new Forecast(this.el('.w-panel'))
    this.el('.w-settings').onclick = () => {
      this.gallery.reset()
      onSettings()
    }
    this.el('.w-source').onclick = this.el('.w-status button').onclick = onRetry
    const house = this.el('.w-house')
    this.root.addEventListener('themechange', () => this.lighting.update())
    house.onclick = () => {
      const lit = !this.root.classList.contains('lit')
      this.root.classList.toggle('lit', lit)
      this.lighting.update()
      house.setAttribute('aria-pressed', String(lit))
      house.setAttribute('aria-label', lit ? 'Погасить свет в домике' : 'Зажечь свет в домике')
    }
  }

  private el(selector: string): HTMLElement {
    return this.root.querySelector<HTMLElement>(selector)!
  }

  private text(selector: string, value: string): void {
    const node = this.el(selector)
    if (node.textContent !== value) node.textContent = value
  }

  animateLights(timestamp: number): void {
    this.lighting.pulse(timestamp)
  }

  endPreview(): void {
    this.gallery.endPreview()
  }

  showStatus(message: string, retry: boolean): void {
    this.root.classList.add('loading')
    this.text('.w-status strong', message)
    this.el('.w-status button').hidden = !retry
  }

  update({ lake, snapshot: s, frame, ui, settings, now, stale, error }: WidgetUpdate): void {
    this.lakeDetail.update(lake)
    this.root.classList.remove('loading')
    const local = new Date((now + s.tzOffsetSec) * 1000)
    const date = local.toISOString().slice(0, 10)
    this.gallery.update(local)
    const season = seasonFor(local, s.lat)
    if (this.root.dataset.season !== season) this.root.dataset.season = season
    this.root.classList.toggle('mist', s.code === 45 || s.code === 48)
    this.root.classList.toggle('rime', s.code === 48)
    this.root.classList.toggle('snow', (s.snowDepthM ?? 0) > 0 || s.snowCmH > 0)
    this.root.classList.toggle('icy-shore', lake.ice >= 0.25)
    this.root.classList.toggle('night', frame.params.solarElevation < -3)
    this.lighting.update()
    this.text('.w-loc', s.locationName)
    if (this.el('.w-loc').title !== s.locationName) this.el('.w-loc').title = s.locationName
    this.text('.w-clock', fmtClock(now, s.tzOffsetSec))
    this.text('.w-date', dateFmt.format(local))
    this.text('.w-temp-v', ui.tempText.replace(/^\+/, ''))
    const dust = s.code === 45 && s.humidity < 0.35
    this.text(
      '.w-cond',
      dust
        ? 'Пыльная мгла'
        : s.snowMix > 0.15 && s.snowMix < 0.85 && s.precipMmH > 0
          ? 'Дождь со снегом'
          : ui.conditionText,
    )
    this.text('.w-feels', 'Ощущается как ' + ui.feelsText)
    const [speed, direction] = ui.windText.split(' ')
    this.text('.v-wind', `${speed} ${windUnitLabel(settings.unitsWind)} ${direction ?? ''}`)
    this.text('.v-humidity', ui.humidityText)
    this.text('.v-pressure', ui.pressureText + ' ' + (settings.unitsPressure === 'hPa' ? 'гПа' : 'мм'))
    this.el('.v-pressure').title = ui.pressureText + ' ' + pressureUnitLabel(settings.unitsPressure)
    this.text('.v-uv', ui.uvText + ' · ' + uvLabel(s.uvIndex))
    this.text('.v-visibility', ui.visibilityText)
    this.text('.v-dew', ui.dewPointText)
    this.forecast.update(s, now, date, settings.unitsWind)
    const day = s.daily.find((d) => d.date === date)
    const rise = day?.sunrise ?? s.sunrise
    const set = day?.sunset ?? s.sunset
    this.text('.w-rise', rise ? fmtClock(rise, s.tzOffsetSec) : 'нет')
    this.text('.w-set', set ? fmtClock(set, s.tzOffsetSec) : 'нет')
    const outdated = stale || s.stale || !!error
    this.text('.w-source span', outdated ? 'Устарело' : sources[s.source])
    this.el('.w-source').classList.toggle('stale', outdated)
    this.el('.w-source').title =
      (error || sources[s.source]) + ' · ' + fmtClock(s.asOf, s.tzOffsetSec) + ' · Обновить'
  }
}
