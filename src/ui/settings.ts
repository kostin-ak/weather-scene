import { language, setLanguage, t, translate } from '../i18n.ts'
import type { PlatformAdapter, WidgetSettings } from '../platform/adapter.ts'
import { allScenarios } from '../data/providers/mock.ts'
import { escapeHtml } from './icons.ts'
import { createUpdatesSection } from './updates.ts'
import './settings.css'

export interface GeocodeResult {
  name: string
  country?: string
  admin1?: string
  latitude: number
  longitude: number
  timezone?: string
}

const REQUEST_TIMEOUT = 10000
const FORWARD_GEOCODER = 'https://geocoding-api.open-meteo.com/v1/search'
const REVERSE_GEOCODER = 'https://api.bigdatacloud.net/data/reverse-geocode-client'

export class SettingsPanel {
  private readonly root: HTMLElement
  private returnFocus: HTMLElement | null = null
  private inertLayers: HTMLElement[] = []
  private locationRequest: AbortController | null = null
  private saving = false
  private readonly updatesSection = createUpdatesSection()

  constructor(
    container: HTMLElement,
    private readonly adapter: PlatformAdapter,
    initial: WidgetSettings,
    private readonly onSaved: (s: WidgetSettings) => void,
  ) {
    this.root = document.createElement('section')
    this.root.id = 'weather-settings-panel'
    this.root.className = 'sp'
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-modal', 'true')
    this.root.setAttribute('aria-labelledby', 'sp-title')
    this.root.addEventListener('keydown', (event) => this.handleKey(event))
    container.appendChild(this.root)
    this.render(initial)
  }

  open(settings: WidgetSettings): void {
    if (this.isOpen) return

    this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    this.render(settings)
    this.root.classList.add('is-open')
    const host = this.root.parentElement
    for (const layer of host?.parentElement?.children ?? []) {
      if (layer instanceof HTMLElement && layer !== host && !layer.inert) {
        layer.inert = true
        this.inertLayers.push(layer)
      }
    }
    this.root.querySelector<HTMLButtonElement>('[data-act="close"]')?.focus()
    this.notifyVisibility()
  }

  close(): void {
    if (!this.isOpen || this.saving) return

    this.cancelLocationRequest()
    this.field('owmApiKey').value = ''
    this.root.classList.remove('is-open')
    for (const layer of this.inertLayers) layer.inert = false
    this.inertLayers = []
    this.returnFocus?.focus()
    this.returnFocus = null
    this.notifyVisibility()
  }

  get isOpen(): boolean {
    return this.root.classList.contains('is-open')
  }

  private notifyVisibility(): void {
    this.root.dispatchEvent(new Event('settingsvisibilitychange', { bubbles: true }))
  }

  private handleKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      this.close()
      return
    }

    if (event.key !== 'Tab') return
    const controls = [...this.root.querySelectorAll<HTMLElement>(
      'button:enabled, input:enabled, select:enabled',
    )].filter((control) => control.getClientRects().length > 0)
    const first = controls.at(0)
    const last = controls.at(-1)
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  private render(s: WidgetSettings): void {
    const keyState = s.owmKeyLength > 0 ? t('set', 'задан') : t('not set', 'не задан')
    const demo = /^(Демо|Demo)$/.test(s.locationName)
    const canWriteKey = typeof this.adapter.writeOwmApiKey === 'function'
    this.root.innerHTML = `
      <header class="sp-head">
        <h1 id="sp-title">${t('Settings', 'Настройки')}</h1>
        <label class="sp-language">
          <span>${t('Language', 'Язык')}</span>
          <select data-f="language" title="${t('Changing the language reloads the widget', 'При смене языка виджет перезагрузится')}">
            ${option('en', 'English', language)}
            ${option('ru', 'Русский', language)}
          </select>
        </label>
        <button type="button" class="sp-button sp-close" data-act="close" aria-label="${t('Close settings', 'Закрыть настройки')}">×</button>
      </header>
      <form class="sp-form">
        <fieldset class="sp-body">
          <section class="sp-section" aria-labelledby="sp-data">
            <h2 id="sp-data">${t('Weather data', 'Данные')}</h2>
            <div class="sp-two sp-source">
              <label class="sp-field">
                <span>${t('Source', 'Источник')}</span>
                <select data-f="dataSource">
                  ${option('mock', t('Preset scenes', 'Готовые сценарии'), s.dataSource)}
                  ${option('synthetic', t('Simulation', 'Симуляция'), s.dataSource)}
                  ${option('openmeteo', 'Open-Meteo', s.dataSource)}
                  ${option('owm', 'OpenWeatherMap', s.dataSource)}
                </select>
              </label>
              <label class="sp-field">
                <span>${t('Interval, min', 'Опрос, мин')}</span>
                <input type="number" data-f="pollMinutes" min="1" max="180" step="1" value="${s.pollMinutes}" required>
              </label>
            </div>
            <label class="sp-field" data-el="mock">
              <span>${t('Scene', 'Сценарий')}</span>
              <select data-f="mockScenario">${allScenarios().map(scene=>option(scene.id, translate(scene.label), s.mockScenario)).join('')}</select>
            </label>
            <div class="sp-owm" data-el="owm">
              <div class="sp-two">
                <label class="sp-field">
                  <span>${t('OWM plan', 'План OWM')}</span>
                  <select data-f="owmPlan">
                    ${option('free', t('Free', 'Бесплатный'), s.owmPlan)}
                    ${option('onecall', 'One Call 3.0', s.owmPlan)}
                  </select>
                </label>
                <label class="sp-field">
                  <span data-el="key-label">${t('OWM key · ', 'Ключ OWM · ')}${keyState}</span>
                  <input type="password" data-f="owmApiKey" placeholder="${t('New key', 'Новый ключ')}" autocomplete="off"
                    spellcheck="false" aria-describedby="sp-owm-note" ${canWriteKey ? '' : 'disabled'}>
                </label>
              </div>
              <p class="sp-note" id="sp-owm-note">${canWriteKey
                ? t('Save and restart Rainmeter to apply the coordinates, OWM plan and key.', 'Для применения координат, плана и ключа OWM в Rainmeter сохраните настройки с перезапуском.')
                : t('You can enter a key in Rainmeter.', 'Ввод ключа доступен в Rainmeter.')}</p>
            </div>
          </section>

          <section class="sp-section" aria-labelledby="sp-location">
            <h2 id="sp-location">${t('Location', 'Местоположение')}</h2>
            <div class="sp-field">
              <label for="sp-city">${t('City search', 'Поиск города')}</label>
              <div class="sp-row">
                <input id="sp-city" type="search" data-f="city" placeholder="${t('Enter a city name', 'Введите название города')}" spellcheck="false"
                  autocomplete="off" aria-controls="sp-results">
                <button type="button" class="sp-button" data-act="search">${t('Search', 'Найти')}</button>
              </div>
            </div>
            <ul id="sp-results" class="sp-results" aria-label="${t('Search results', 'Результаты поиска')}" hidden></ul>
            <div class="sp-field">
              <button type="button" class="sp-button sp-geo" data-act="geo" aria-describedby="sp-geo-note">${t('Use my location', 'Определить местоположение')}</button>
              <p class="sp-note" id="sp-geo-note">${t('Coordinates are sent to BigDataCloud to find the city name.', 'Для поиска названия координаты передаются BigDataCloud.')}</p>
            </div>
            <p class="sp-status" data-el="location-status" role="status"></p>
            <label class="sp-field">
              <span>${t('Display name', 'Название в виджете')}</span>
              <input type="text" data-f="locationName" value="${escapeHtml(demo ? t('Demo', 'Демо') : s.locationName)}" spellcheck="false">
            </label>
            <div class="sp-two">
              <label class="sp-field">
                <span>${t('Latitude', 'Широта')}</span>
                <input type="number" step="any" min="-90" max="90" data-f="latitude" value="${s.latitude}" required>
              </label>
              <label class="sp-field">
                <span>${t('Longitude', 'Долгота')}</span>
                <input type="number" step="any" min="-180" max="180" data-f="longitude" value="${s.longitude}" required>
              </label>
            </div>
          </section>

          <section class="sp-section" aria-labelledby="sp-units">
            <h2 id="sp-units">${t('Units', 'Единицы измерения')}</h2>
            <div class="sp-two">
              <label class="sp-field">
                <span>${t('Pressure', 'Давление')}</span>
                <select data-f="unitsPressure">
                  ${option('mmHg', t('mmHg', 'мм рт. ст.'), s.unitsPressure)}
                  ${option('hPa', t('hPa', 'гПа'), s.unitsPressure)}
                </select>
              </label>
              <label class="sp-field">
                <span>${t('Wind speed', 'Скорость ветра')}</span>
                <select data-f="unitsWind">
                  ${option('ms', t('m/s', 'м/с'), s.unitsWind)}
                  ${option('kmh', t('km/h', 'км/ч'), s.unitsWind)}
                  ${option('mph', t('mph', 'мили/ч'), s.unitsWind)}
                </select>
              </label>
            </div>
          </section>
        </fieldset>

        <footer class="sp-footer">
          <p class="sp-status" data-el="save-status" role="status"></p>
          <div class="sp-actions">
            <button type="submit" class="sp-button sp-primary" data-act="save">${t('Save', 'Сохранить')}</button>
            <button type="submit" class="sp-button" data-act="reload">${t('Save and restart', 'Сохранить и перезапустить')}</button>
          </div>
        </footer>
      </form>
    `

    // Only localize the bundled default. Saving unrelated fields must keep the original value.
    if (demo) {
      const name = this.field('locationName')
      name.dataset.demo = s.locationName
      name.addEventListener('input', () => delete name.dataset.demo, { once: true })
    }
    const picker = this.field<HTMLSelectElement>('language')
    picker.addEventListener('change', () => {
      if (picker.value === 'en' || picker.value === 'ru') void setLanguage(picker.value)
    })
    const body = this.root.querySelector('.sp-body')!
    if (this.updatesSection.classList.contains('has-update')) body.prepend(this.updatesSection)
    else body.append(this.updatesSection)
    const form = this.root.querySelector('form')!
    const source = this.field<HTMLSelectElement>('dataSource')
    const owm = this.root.querySelector<HTMLElement>('[data-el="owm"]')!
    const updateSource = (): void => {
      owm.hidden = source.value !== 'owm'
      this.root.querySelector<HTMLElement>('[data-el="mock"]')!.hidden = source.value !== 'mock'
    }
    updateSource()
    source.addEventListener('change', updateSource)

    const city = this.field('city')
    city.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return
      event.preventDefault()
      void this.search()
    })

    for (const name of ['city', 'latitude', 'longitude', 'locationName']) {
      this.field(name).addEventListener('input', () => {
        this.cancelLocationRequest()
        this.renderResults([])
        this.status('location', '')
      })
    }
    form.addEventListener('input', () => this.status('save', ''))

    this.root.querySelector('[data-act="close"]')!.addEventListener('click', () => this.close())
    this.root.querySelector('[data-act="search"]')!.addEventListener('click', () => void this.search())
    this.root.querySelector('[data-act="geo"]')!.addEventListener('click', () => void this.detect())
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const reload = (event.submitter as HTMLButtonElement | null)?.dataset.act === 'reload'
      void this.save(reload)
    })
  }

  private field<T extends HTMLInputElement | HTMLSelectElement = HTMLInputElement>(name: string): T {
    return this.root.querySelector<T>(`[data-f="${name}"]`)!
  }

  private status(type: 'location' | 'save', text: string, isError = false): void {
    const el = this.root.querySelector<HTMLElement>(`[data-el="${type}-status"]`)!
    el.textContent = text
    el.classList.toggle('is-error', isError)
  }

  private cancelLocationRequest(): void {
    this.locationRequest?.abort()
    this.locationRequest = null
  }

  private beginLocationRequest(): AbortController {
    this.cancelLocationRequest()
    this.renderResults([])
    const request = new AbortController()
    this.locationRequest = request
    return request
  }

  private async search(): Promise<void> {
    const city = this.field('city')
    const name = city.value.trim()
    if (name.length < 2) {
      this.cancelLocationRequest()
      this.renderResults([])
      this.status('location', t('Enter at least two letters.', 'Введите хотя бы две буквы названия города.'), true)
      city.focus()
      return
    }

    const request = this.beginLocationRequest()
    this.status('location', t('Searching…', 'Ищу город…'))
    try {
      const params = new URLSearchParams({ name, count: '6', language, format: 'json' })
      const data = await fetchJson<{ results?: GeocodeResult[] }>(FORWARD_GEOCODER, params, request.signal)
      if (request.signal.aborted) return

      const results = (data.results ?? []).filter((item) =>
        typeof item?.name === 'string' && Number.isFinite(item.latitude) && Number.isFinite(item.longitude),
      )
      this.renderResults(results)
      this.status('location', results.length ? t(`Found ${results.length}. Choose a city.`, `Найдено: ${results.length}. Выберите город.`) : t('No cities found.', 'Город не найден.'))
    } catch {
      if (!request.signal.aborted) this.status('location', t('Search unavailable. Try again.', 'Поиск недоступен. Повторите попытку.'), true)
    }
  }

  private renderResults(results: GeocodeResult[]): void {
    const list = this.root.querySelector<HTMLUListElement>('#sp-results')!
    list.replaceChildren()
    list.hidden = results.length === 0
    for (const result of results) {
      const item = document.createElement('li')
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'sp-button sp-result'
      const place = document.createElement('strong')
      place.textContent = result.name
      const region = document.createElement('span')
      region.textContent = [...new Set([result.admin1, result.country, `${result.latitude.toFixed(3)}, ${result.longitude.toFixed(3)}`])]
        .filter(Boolean).join(' · ')
      button.append(place, region)
      button.addEventListener('click', () => {
        this.setLocation(result.latitude, result.longitude, result.name)
        this.field('city').value = result.name
        this.renderResults([])
        this.status('location', t('Selected: ', 'Выбрано: ') + result.name)
        this.field('locationName').focus()
      })
      item.appendChild(button)
      list.appendChild(item)
    }
  }

  private setLocation(latitude: number, longitude: number, name: string): void {
    this.field('latitude').value = String(latitude)
    this.field('longitude').value = String(longitude)
    delete this.field('locationName').dataset.demo
    this.field('locationName').value = name
    this.status('save', '')
  }

  private async detect(): Promise<void> {
    const request = this.beginLocationRequest()
    if (!navigator.geolocation) {
      this.status('location', t('Location unavailable. Search for a city or enter coordinates.', 'Геолокация недоступна. Найдите город или введите координаты.'), true)
      return
    }

    this.status('location', t('Finding your location…', 'Определяю местоположение…'))
    try {
      const { latitude, longitude } = await getCoordinates(request.signal)
      if (request.signal.aborted) return

      const coords = `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`
      this.field('city').value = ''
      this.setLocation(latitude, longitude, coords)
      this.status('location', t('Coordinates found. Looking up the city…', 'Координаты найдены. Уточняю название…'))

      const params = new URLSearchParams({
        latitude: latitude.toFixed(5),
        longitude: longitude.toFixed(5),
        localityLanguage: language,
      })
      let name: string | undefined
      try {
        const data = await fetchJson<Record<string, unknown>>(REVERSE_GEOCODER, params, request.signal)
        name = [data.city, data.locality, data.principalSubdivision]
          .find((value): value is string => typeof value === 'string' && value.trim().length > 0)
      } catch {
        // Координаты уже доступны в форме.
      }
      if (request.signal.aborted) return

      if (name) this.field('locationName').value = name
      this.status('location', name ? t('Location: ', 'Местоположение: ') + name : t('Coordinates found.', 'Координаты определены.'))
    } catch (error) {
      if (!request.signal.aborted) {
        this.status('location', error instanceof Error ? error.message : t('Could not find your location.', 'Не удалось определить местоположение.'), true)
      }
    }
  }

  private async save(reload: boolean): Promise<void> {
    if (this.saving) return

    const name = this.field('locationName')
    const keyInput = this.field('owmApiKey')
    const source = this.field<HTMLSelectElement>('dataSource').value as WidgetSettings['dataSource']
    const key = source === 'owm' ? keyInput.value.trim() : ''
    if (this.adapter.id === 'rainmeter' && /["\[\]#\r\n]/.test(name.value)) {
      this.status('save', t('Remove quotes, square brackets and # from the name.', 'Уберите из названия кавычки, квадратные скобки и знак #.'), true)
      name.focus()
      return
    }
    if (key && !/^[a-z0-9]+$/i.test(key)) {
      this.status('save', t('The OWM key can only contain Latin letters and digits.', 'В ключе OWM допустимы только латинские буквы и цифры.'), true)
      keyInput.focus()
      return
    }

    const latitude = this.field('latitude').valueAsNumber
    const longitude = this.field('longitude').valueAsNumber
    const keepDemo = name.dataset.demo && name.value === translate('Демо')
    const patch = {
      dataSource: source,
      mockScenario: this.field<HTMLSelectElement>('mockScenario').value,
      latitude,
      longitude,
      locationName: keepDemo ? name.dataset.demo! : name.value.trim() || `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`,
      pollMinutes: this.field('pollMinutes').valueAsNumber,
      owmPlan: this.field<HTMLSelectElement>('owmPlan').value as WidgetSettings['owmPlan'],
      unitsPressure: this.field<HTMLSelectElement>('unitsPressure').value as WidgetSettings['unitsPressure'],
      unitsWind: this.field<HTMLSelectElement>('unitsWind').value as WidgetSettings['unitsWind'],
    }

    this.cancelLocationRequest()
    this.renderResults([])
    this.status('location', '')
    this.status('save', t('Saving…', 'Сохраняю…'))
    this.setSaving(true)
    try {
      await this.adapter.writeSettings(patch)
      if (key && this.adapter.writeOwmApiKey) {
        await this.adapter.writeOwmApiKey(key)
        keyInput.value = ''
        this.root.querySelector('[data-el="key-label"]')!.textContent = t('OWM key · set', 'Ключ OWM · задан')
      }

      if (!keepDemo) name.value = patch.locationName
      this.onSaved({ ...(await this.adapter.getSettings()), ...patch })
      this.status('save', reload ? t('Settings saved. Restarting…', 'Настройки сохранены. Перезапускаю…') : t('Settings saved.', 'Настройки сохранены.'))
      if (reload) this.adapter.reload()
    } catch {
      this.status('save', t('Could not save settings. Try again.', 'Не удалось сохранить настройки. Повторите попытку.'), true)
    } finally {
      this.setSaving(false)
      this.root.querySelector<HTMLButtonElement>(`[data-act="${reload ? 'reload' : 'save'}"]`)?.focus()
    }
  }

  private setSaving(saving: boolean): void {
    this.saving = saving
    this.field<HTMLSelectElement>('language').disabled = saving
    this.root.querySelector<HTMLFieldSetElement>('fieldset')!.disabled = saving
    this.root.querySelectorAll<HTMLButtonElement>('.sp-head button, .sp-footer button').forEach((button) => {
      button.disabled = saving
    })
  }
}

async function fetchJson<T>(url: string, params: URLSearchParams, signal: AbortSignal): Promise<T> {
  const request = new AbortController()
  const abort = (): void => request.abort()
  signal.addEventListener('abort', abort, { once: true })
  const timeout = window.setTimeout(abort, REQUEST_TIMEOUT)
  try {
    const response = await fetch(`${url}?${params}`, { signal: request.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return (await response.json()) as T
  } finally {
    window.clearTimeout(timeout)
    signal.removeEventListener('abort', abort)
  }
}

function getCoordinates(signal: AbortSignal): Promise<GeolocationCoordinates> {
  return new Promise((resolve, reject) => {
    const finish = (): void => {
      window.clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
    }
    const fail = (message: string): void => {
      finish()
      reject(new Error(message))
    }
    const cancel = (): void => fail(t('Location request cancelled.', 'Определение местоположения отменено.'))
    const timeout = window.setTimeout(() => fail(t('Location request timed out.', 'Истекло время ожидания геолокации.')), REQUEST_TIMEOUT + 1000)
    signal.addEventListener('abort', cancel, { once: true })
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        finish()
        resolve(coords)
      },
      ({ code }) => {
        const messages: Record<number, string> = {
          1: t('Location access denied. Search for a city or enter coordinates.', 'Доступ к геолокации запрещён. Найдите город или введите координаты.'),
          2: t('Position unavailable. Search for a city or enter coordinates.', 'Позиция недоступна. Найдите город или введите координаты.'),
          3: t('Location request timed out.', 'Истекло время ожидания геолокации.'),
        }
        fail(messages[code] ?? t('Could not find your location.', 'Не удалось определить местоположение.'))
      },
      { enableHighAccuracy: false, timeout: REQUEST_TIMEOUT, maximumAge: 600000 },
    )
  })
}

function option(value: string, label: string, current: string): string {
  return `<option value="${escapeHtml(value)}"${value === current ? ' selected' : ''}>${escapeHtml(label)}</option>`
}
