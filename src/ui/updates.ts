import { t } from '../i18n.ts'
import { updates } from '../updates.ts'

// Keep one subscription when the settings form is rebuilt on every open.
export function createUpdatesSection(): HTMLElement {
  const section = document.createElement('section')
  section.className = 'sp-section sp-updates'
  section.setAttribute('aria-labelledby', 'sp-updates-title')
  section.innerHTML = `
    <div class="sp-update-row">
      <h2 id="sp-updates-title">${t('Updates', 'Обновления')}</h2>
      <span class="sp-version"></span>
    </div>
    <button type="button" class="sp-update-row sp-switch" role="switch">
      ${t('Check automatically', 'Проверять автоматически')}
    </button>
    <p class="sp-status" role="status"></p>
    <p class="sp-notes" id="sp-notes" dir="auto"></p>
    <button type="button" class="sp-expand" aria-controls="sp-notes"></button>
    <p class="sp-note">${t('Save your changes first. Rainmeter may restart during the update.', 'Сначала сохраните изменения. При обновлении Rainmeter может перезапуститься.')}</p>
    <div class="sp-row">
      <button type="button" class="sp-button" data-act="check">${t('Check now', 'Проверить')}</button>
      <button type="button" class="sp-button sp-primary" data-act="install"></button>
    </div>
  `
  section.querySelector('.sp-version')!.textContent = t('Version ', 'Версия ') + updates.version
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
    expand.textContent = full ? t('Show less', 'Свернуть') : t('Show more', 'Показать полностью')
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
      settings.title = available ? t('Settings · Update available', 'Настройки · Доступно обновление') + version : t('Settings', 'Настройки')
      settings.setAttribute('aria-label', settings.title)
    }
    section.classList.toggle('has-update', available)
    toggle.setAttribute('aria-checked', String(state.automatic))
    toggle.disabled = busy
    toggle.hidden = unsupported
    check.parentElement!.hidden = unsupported
    check.disabled = busy
    check.textContent = state.status === 'error' ? t('Try again', 'Повторить') : t('Check now', 'Проверить')
    install.hidden = warning.hidden = !available || !state.canInstall
    install.textContent = version ? t('Update to', 'Обновить до') + version : t('Update', 'Обновить')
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
      checking: t('Checking for updates…', 'Проверяем обновления…'),
      current: t('You are up to date.', 'Установлена последняя версия.'),
      available: t('New version', 'Доступна версия') + version + (state.canInstall ? '' : t('. Download the installer from GitHub.', '. Скачайте установщик на GitHub.')),
      installing: t('Starting the update…', 'Запускаем обновление…'),
      error: state.error || t('Could not check for updates.', 'Не удалось проверить обновления.'),
      unsupported: state.error || t('Updates are available in Rainmeter.', 'Обновления доступны в Rainmeter.'),
    }[state.status]
    status.hidden = !status.textContent
  })
  return section
}
