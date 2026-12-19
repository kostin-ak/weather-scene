import { t, translate } from '../i18n.ts'
import { allScenarios } from '../data/providers/mock.ts'
import type { ConditionContext } from './conditions.ts'
import { paintLook } from './custom.ts'
import { themes, type Theme } from './calendar.ts'
import { escapeHtml, icon } from './icons.ts'
import { weatherGlyph } from './glyphs.ts'

const key = 'weather-scene.theme'
function readTheme(): Theme {
  try {
    const raw = localStorage.getItem(key)
    if (raw && Object.hasOwn(themes, raw)) return raw as Theme
  } catch {
    /* В приватном режиме выбор действует до перезагрузки. */
  }
  return 'auto'
}

export class Gallery {
  private theme = readTheme()
  private date = new Date()
  private dialog = document.createElement('dialog')
  private preview = ''
  private painted = ''
  private context?: ConditionContext

  constructor(private root: HTMLElement) {
    const dialog = this.dialog
    dialog.className = 'gallery'
    dialog.setAttribute('aria-labelledby', 'gallery-title')
    const scenarios = allScenarios().sort((a, b) => a.current.code - b.current.code)
    dialog.innerHTML = `
      <header><strong id="gallery-title">${t('Themes and weather', 'Оформление')}</strong><button aria-label="${t('Close', 'Закрыть')}">${icon('close')}</button></header>
      <div class="gallery-themes">${Object.entries(themes)
        .map(([id, title]) => `<button data-theme-id="${escapeHtml(id)}">${escapeHtml(translate(title))}</button>`)
        .join('')}</div>
      <label class="scene-search"><input type="search" placeholder="${t('Search weather', 'Поиск погоды')}" aria-label="${t('Search weather', 'Поиск погоды')}"><small>${scenarios.length} ${t('scenes', 'сцен')}</small></label>
      <p>${t('Choose a scene to preview it.', 'Выберите сцену для временного просмотра.')}</p>
      <div class="gallery-list">${scenarios
        .map(
          (s) =>
            `<button data-scene="${escapeHtml(s.id)}">${weatherGlyph(s.current.code, (s.overrides?.solarElevation ?? 1) > 0)}${escapeHtml(translate(s.label))}</button>`,
        )
        .join('')}</div>`
    root.append(dialog)
    const search = dialog.querySelector('input')!
    const list = dialog.querySelector<HTMLElement>('.gallery-list')!
    const filter = () => {
      const query = search.value.toLowerCase().trim().replaceAll('ё', 'е')
      let found = 0
      for (const el of list.querySelectorAll('button')) {
        el.hidden = !(el.textContent ?? '').toLowerCase().replaceAll('ё', 'е').includes(query)
        if (!el.hidden) found++
      }
      dialog.querySelector('small')!.textContent = found ? found + ' / ' + scenarios.length : t('No matches', 'Нет сцен')
      list.scrollTop = 0
    }
    search.oninput = filter
    root.querySelector('.w-gallery')!.addEventListener('click', () => {
      this.update(this.date)
      search.value = ''
      filter()
      dialog.showModal()
    })
    dialog.addEventListener('click', (event) => {
      const button = (event.target as Element).closest('button')
      if (!button) return
      const { themeId, scene } = button.dataset
      if (themeId) {
        this.theme = themeId as Theme
        try {
          localStorage.setItem(key, this.theme)
        } catch {
          /* Только для этой сессии. */
        }
        this.update(this.date)
        this.root.dispatchEvent(new Event('themechange'))
      }
      dialog.close()
      if (scene) this.select(scene)
    })
    root.querySelector('.w-return')!.addEventListener('click', () => this.select(''))
  }

  private select(id: string): void {
    this.preview = id
    this.root.querySelector<HTMLElement>('.w-return')!.hidden = !id
    window.dispatchEvent(new CustomEvent('weatherpreview', { detail: id }))
  }

  update(date: Date, context = this.context): void {
    this.date = date
    const stamp = this.theme + date.toISOString().slice(0, 16)
    if (stamp !== this.painted || this.context?.snapshot !== context?.snapshot) {
      if (context) this.context = context
      paintLook(this.root, date, this.theme, context)
      this.painted = stamp
    }
    if (
      !this.dialog.open &&
      this.dialog.querySelector('[aria-pressed=true]')?.getAttribute('data-theme-id') === this.theme
    )
      return
    for (const b of this.dialog.querySelectorAll<HTMLButtonElement>('[data-theme-id]')) {
      b.setAttribute('aria-pressed', String(b.dataset.themeId === this.theme))
    }
  }

  endPreview(): void {
    this.preview = ''
    this.root.querySelector<HTMLElement>('.w-return')!.hidden = true
  }

  reset(): void {
    if (this.preview) this.select('')
  }
}
