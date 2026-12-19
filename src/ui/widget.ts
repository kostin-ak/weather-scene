import { t, locale, translate } from '../i18n.ts'
import type { LakeState } from '../scene/lake.ts'
import type { SceneFrame } from '../data/derive.ts'
import type { UiValues, WeatherSnapshot } from '../data/types.ts'
import type { WidgetSettings } from '../platform/adapter.ts'
import { fmtClock, pressureUnitLabel, uvLabel, windUnitLabel } from '../data/units.ts'
import { Forecast } from './forecast.ts'
import { Gallery } from './gallery.ts'
import { LakeDetail } from './lake-detail.ts'
import { TreeSway } from './sway.ts'
import type { Wind } from '../scene/wind.ts'
import { NatureLayer } from './nature.ts'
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
  wind: t('Wind', 'Ветер'),
  humidity: t('Humidity', 'Влажность'),
  pressure: t('Pressure', 'Давление'),
  uv: t('UV index', 'УФ-индекс'),
  visibility: t('Visibility', 'Видимость'),
  dew: t('Dew point', 'Точка росы'),
}
const sources = { mock: t('Demo', 'Демо'), synthetic: t('Simulation', 'Симуляция'), openmeteo: 'Open-Meteo', owm: 'OpenWeather' }
const dateFmt = new Intl.DateTimeFormat(locale, {
  timeZone: 'UTC',
  weekday: 'short',
  day: 'numeric',
  month: 'long',
})

export class Widget {
  private root = document.createElement('div')
  private lighting: Lighting
  private sway: TreeSway
  private nature: NatureLayer
  private lakeDetail: LakeDetail
  private dropFrames = [-1, -1, -1]
  private thaw: HTMLCanvasElement
  private reduced = matchMedia('(prefers-reduced-motion: reduce)')
  private snowCover?: LakeState['snow']
  private forecast: Forecast
  private gallery: Gallery

  constructor(container: HTMLElement, onSettings: () => void, onRetry: () => void) {
    this.root.className = 'w-root loading'
    this.root.innerHTML = `
      ${landscape()}
      <canvas class="nature-motion" width="380" height="240" aria-hidden="true"></canvas>
      <div class="w-veil"></div>
      <canvas class="thaw" width="52" height="22" aria-hidden="true"></canvas>
      <header class="w-head">
        ${icon('location')}<strong class="w-loc"></strong>
        <button class="w-gallery" title="${t('Themes and weather', 'Темы и погода')}" aria-label="${t('Gallery', 'Галерея')}" aria-haspopup="dialog">${icon('gallery')}</button>
        <button class="w-settings" title="${t('Settings', 'Настройки')}" aria-label="${t('Settings', 'Настройки')}" aria-haspopup="dialog">${icon('settings')}</button>
      </header>
      <div class="w-main">
        <div class="w-time"><span class="w-clock"></span><span class="w-date"></span></div>
        <div class="w-temp"><span class="w-temp-v"></span><span>°</span></div>
        <strong class="w-cond"></strong>
        <div class="w-feels"></div>
      </div>
      <button class="w-house" aria-label="${t('Turn on the cabin lights', 'Зажечь свет в домике')}" aria-pressed="false" title="${t('Cabin lights', 'Свет в домике')}"></button>
      <button class="w-return" hidden>${t('Exit demo', 'Выйти из демо')} ${icon('close')}</button>
      <section class="w-panel">
        <div class="w-details">${(Object.keys(labels) as Array<keyof typeof labels>)
          .map((k) => `<div><span>${icon(k)}${labels[k]}</span><strong class="v-${k}"></strong></div>`)
          .join('')}</div>
        <footer>
          <span title="${t('Sunrise', 'Восход')}">${icon('sunrise')}<span class="w-rise"></span></span>
          <span title="${t('Sunset', 'Закат')}">${icon('sunset')}<span class="w-set"></span></span>
          <button class="w-source" aria-label="${t('Refresh weather', 'Обновить погоду')}"><span></span>${icon('refresh')}</button>
        </footer>
      </section>
      <div class="w-status" role="status"><strong></strong><button>${t('Retry', 'Повторить')}</button></div>`
    container.append(this.root)
    this.thaw = this.root.querySelector<HTMLCanvasElement>('.thaw')!
    this.sway = new TreeSway(this.root)
    this.nature = new NatureLayer(this.root)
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
      house.setAttribute('aria-label', lit ? t('Turn off the cabin lights', 'Погасить свет в домике') : t('Turn on the cabin lights', 'Зажечь свет в домике'))
    }
  }

  private el(selector: string): HTMLElement {
    return this.root.querySelector<HTMLElement>(selector)!
  }

  private text(selector: string, value: string): void {
    const node = this.el(selector)
    if (node.textContent !== value) node.textContent = value
  }

  animateScene(timestamp: number, wind: Wind, width: number, height: number): void {
    this.lighting.pulse(timestamp)
    this.nature.draw(timestamp, wind)
    const moving = !this.reduced.matches && this.root.dataset.theme !== 'moon'
    this.sway.draw(moving ? wind.x : 0, moving ? wind.depth : 0, timestamp / 1000, width, height)
    const rate = this.snowCover?.drip
    if (!rate || this.thaw.hidden || this.reduced.matches || this.root.dataset.theme === 'moon') return
    // Капля набухает на карнизе, срывается и ускоряется. Время полёта
    // не зависит от частоты капели. Между каплями DOM не трогаем.
    const period = 3400 - 2400 * Math.sqrt(rate)
    let dirty = false
    for (let i = 0; i < 3; i++) {
      const remaining = period * (1 + i * 0.31) - ((timestamp + i * 947) % (period * (1 + i * 0.31)))
      const size = Math.min(1, Math.max(0, (1050 - remaining) / 600))
      const fall = Math.max(0, 1 - remaining / 280)
      const step = Math.round(size * 5) + Math.round(fall * 10)
      if (this.dropFrames[i] === step) continue
      this.dropFrames[i] = step
      dirty = true
    }
    if (!dirty) return
    const ctx = this.thaw.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, 52, 22)
    for (let i = 0; i < 3; i++) {
      const step = this.dropFrames[i]!
      if (step <= 0) continue
      const origin = i === 0 ? 47 : i === 1 ? 3 : 32
      const fall = Math.max(0, (step - 5) / 10)
      const size = Math.min(1, step / 5)
      const x = origin + Math.tanh(wind.x / 12) * 3 * fall * fall
      const y = 1.5 + fall * fall * 17
      ctx.fillStyle = '#96d8ff'
      ctx.beginPath()
      ctx.ellipse(x, y, size, 1.5 * size + fall * 0.6, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(x - 0.6, y, 0.9 * size, 1.2 * size)
    }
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
    const { snow, nature } = lake
    this.nature.update(nature, frame.params.solarElevation)
    this.sway.refresh()
    this.gallery.update(local, {
      date: local,
      snapshot: s,
      solarElevation: frame.params.solarElevation,
      ice: lake.ice,
      roofSnowCm: snow.roofCm,
      branchSnowCm: snow.branchesCm,
      snowfallCm: snow.snowfallCm,
      snowHours: snow.observedHours,
      drip: snow.drip,
      ...nature,
    })
    if (this.snowCover !== snow) {
      this.snowCover = snow
      const roof = Math.min(1, Math.sqrt(snow.roofCm / 10))
      const branch = Math.min(1, Math.sqrt(snow.branchesCm / 5))
      this.root.classList.toggle('snow', roof > 0.05 || branch > 0.05)
      this.root.classList.toggle('dripping', snow.drip > 0)
      this.root.style.setProperty('--roof-opacity', Math.min(1, roof * 2).toFixed(2))
      this.root.style.setProperty('--roof-depth', (4.5 * roof).toFixed(2))
      this.root.style.setProperty('--branch-opacity', Math.min(0.84, branch * 1.1).toFixed(2))
      this.root.style.setProperty('--branch-depth', (branch * 1.05).toFixed(2))
    }
    const season = seasonFor(local, s.lat)
    if (this.root.dataset.season !== season) this.root.dataset.season = season
    this.root.classList.toggle('mist', s.code === 45 || s.code === 48)
    this.root.classList.toggle('rime', s.code === 48)
    this.root.classList.toggle('icy-shore', lake.ice >= 0.25)
    this.root.classList.toggle('night', frame.params.solarElevation < -3)
    this.lighting.update()
    const place = /^(Демо|Demo)$/.test(s.locationName) ? t('Demo', 'Демо') : s.locationName
    this.text('.w-loc', place)
    if (this.el('.w-loc').title !== place) this.el('.w-loc').title = place
    this.text('.w-clock', fmtClock(now, s.tzOffsetSec))
    this.text('.w-date', dateFmt.format(local))
    this.text('.w-temp-v', ui.tempText.replace(/^\+/, ''))
    const dust = s.code === 45 && s.humidity < 0.35
    this.text(
      '.w-cond',
      dust
        ? t('Dust haze', 'Пыльная мгла')
        : s.snowMix > 0.15 && s.snowMix < 0.85 && s.precipMmH > 0
          ? t('Rain and snow', 'Дождь со снегом')
          : translate(ui.conditionText),
    )
    this.text('.w-feels', t('Feels like ', 'Ощущается как ') + ui.feelsText)
    const [speed, direction] = ui.windText.split(' ')
    this.text('.v-wind', `${speed} ${windUnitLabel(settings.unitsWind)} ${direction ?? ''}`)
    this.text('.v-humidity', ui.humidityText)
    this.text('.v-pressure', ui.pressureText + ' ' + (settings.unitsPressure === 'hPa' ? t('hPa', 'гПа') : t('mmHg', 'мм')))
    this.el('.v-pressure').title = ui.pressureText + ' ' + pressureUnitLabel(settings.unitsPressure)
    this.text('.v-uv', ui.uvText + ' · ' + uvLabel(s.uvIndex))
    this.text('.v-visibility', ui.visibilityText)
    this.text('.v-dew', ui.dewPointText)
    this.forecast.update(s, now, date, settings.unitsWind)
    const day = s.daily.find((d) => d.date === date)
    const rise = day?.sunrise ?? s.sunrise
    const set = day?.sunset ?? s.sunset
    this.text('.w-rise', rise ? fmtClock(rise, s.tzOffsetSec) : t('N/A', 'нет'))
    this.text('.w-set', set ? fmtClock(set, s.tzOffsetSec) : t('N/A', 'нет'))
    const outdated = stale || s.stale || !!error
    this.text('.w-source span', outdated ? t('Outdated', 'Устарело') : sources[s.source])
    this.el('.w-source').classList.toggle('stale', outdated)
    this.el('.w-source').title =
      (error || sources[s.source]) + ' · ' + fmtClock(s.asOf, s.tzOffsetSec) + t(' · Refresh', ' · Обновить')
  }
}
