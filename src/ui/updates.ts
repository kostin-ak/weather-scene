import { updates } from '../updates.ts'

// Keep one subscription when the settings form is rebuilt on every open.
export function createUpdatesSection(): HTMLElement {
  const section = document.createElement('section')
  section.className = 'sp-section sp-updates'
  section.setAttribute('aria-labelledby', 'sp-updates-title')
  section.innerHTML = `
    <div class="sp-update-row">
      <h2 id="sp-updates-title">Обновления</h2>
      <span class="sp-version"></span>
    </div>
    <button type="button" class="sp-update-row sp-switch" role="switch">
      Проверять автоматически
    </button>
    <p class="sp-status" role="status"></p>
    <p class="sp-notes" id="sp-notes" dir="auto"></p>
    <button type="button" class="sp-expand" aria-controls="sp-notes"></button>
    <p class="sp-note">Сначала сохраните изменения. При обновлении Rainmeter может перезапуститься.</p>
    <div class="sp-row">
      <button type="button" class="sp-button" data-act="check">Проверить</button>
      <button type="button" class="sp-button sp-primary" data-act="install"></button>
    </div>
  `
  section.querySelector('.sp-version')!.textContent = 'Версия ' + updates.version
  const toggle = section.querySelector<HTMLButtonElement>('.sp-switch')!
  const check = section.querySelector<HTMLButtonElement>('[data-act="check"]')!
  const install = section.querySelector<HTMLButtonElement>('[data-act="install"]')!
  const status = section.querySelector<HTMLElement>('.sp-status')!
  const notes = section.querySelector<HTMLElement>('.sp-notes')!
  const expand = section.querySelector<HTMLButtonElement>('.sp-expand')!
  const warning = section.querySelector<HTMLElement>('.sp-note')!
  const settings = document.querySelector<HTMLButtonElement>('.w-settings')

  toggle.onclick = () => updates.setAutomatic(toggle.getAttribute('aria-checked') !== 'true')
  check.onclick = () => updates.check()
  install.onclick = () => updates.install()

  const showNotes = (full: boolean): void => {
    notes.classList.toggle('is-brief', !full)
    expand.textContent = full ? 'Свернуть' : 'Показать полностью'
    expand.setAttribute('aria-expanded', String(full))
  }
  expand.onclick = () => showNotes(notes.classList.contains('is-brief'))

  updates.subscribe((state) => {
    const available = state.status === 'available'
    const busy = state.status === 'checking' || state.status === 'installing'
    const unsupported = state.status === 'unsupported'
    const version = state.latest ? ' ' + state.latest : ''
    if (settings) {
      settings.classList.toggle('has-update', available)
      settings.title = available ? 'Настройки · Доступно обновление' + version : 'Настройки'
      settings.setAttribute('aria-label', settings.title)
    }
    section.classList.toggle('has-update', available)
    toggle.setAttribute('aria-checked', String(state.automatic))
    toggle.disabled = busy
    toggle.hidden = unsupported
    check.parentElement!.hidden = unsupported
    check.disabled = busy
    check.textContent = state.status === 'error' ? 'Повторить' : 'Проверить'
    install.hidden = warning.hidden = !available || !state.canInstall
    install.textContent = version ? 'Обновить до' + version : 'Обновить'
    const text = available ? (state.notes ?? '').trim() : ''
    if (notes.textContent !== text) {
      notes.textContent = text
      showNotes(false)
    }
    notes.hidden = !text
    expand.hidden = text.length <= 180 && text.split('\n').length <= 3
    if (expand.hidden) showNotes(true)
    status.classList.toggle('is-error', state.status === 'error')
    status.textContent = {
      idle: '',
      checking: 'Проверяем обновления…',
      current: 'Установлена последняя версия.',
      available: 'Доступна версия' + version + (state.canInstall ? '' : '. Скачайте установщик на GitHub.'),
      installing: 'Запускаем обновление…',
      error: state.error || 'Не удалось проверить обновления.',
      unsupported: state.error || 'Обновления доступны в Rainmeter.',
    }[state.status]
    status.hidden = !status.textContent
  })
  return section
}
