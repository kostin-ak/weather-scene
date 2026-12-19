import { t } from './i18n.ts'
import { version } from '../package.json'
import { launchUpdate, installedBuild } from './platform/update.ts'

export interface UpdateState {
  status: 'idle' | 'checking' | 'current' | 'available' | 'installing' | 'error' | 'unsupported'
  automatic: boolean
  latest?: string
  notes?: string
  error?: string
  canInstall: boolean
}

const api = 'https://api.github.com/repos/kostin-ak/weather-scene/releases/latest'
const interval = 24 * 60 * 60 * 1000
const pref = 'weather-scene:automatic'
const cacheKey = 'weather-scene:release'

export function isNewer(candidate: string, current: string): boolean {
  const parts = candidate.split('.').map(Number)
  const base = current.split('.').map(Number)
  const different = parts.findIndex((n, i) => n !== base[i])
  return different >= 0 && parts[different] > base[different]
}

export function parseRelease(data: unknown) {
  if (!data || typeof data !== 'object') throw new Error('Invalid response')
  const { tag_name, body, prerelease, draft, assets } = data as Record<string, unknown>
  if (typeof tag_name !== 'string' || !/^v(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}$/.test(tag_name)
    || draft !== false || prerelease !== false || !Array.isArray(assets)
    || !assets.some(a => a?.name === 'WeatherScene-Setup.exe' && a.state === 'uploaded'
      && typeof a.digest === 'string' && /^sha256:[a-f0-9]{64}$/i.test(a.digest))) {
    throw new Error('Invalid release')
  }
  const notes = typeof body === 'string' ? t(body.split('<!-- ru -->')[0], body.split('<!-- ru -->')[1] ?? body).split('**Full Changelog**')[0]
    .replace(/^\*\*English\*\* \| .*$/m, '').replace(/^## Русский$/m, '')
    .replace(/^#{1,6}\s+/gm, '').replace(/^[-*] /gm, '• ').replace(/\*\*/g, '')
    .trim().slice(0, 3000) : ''
  return { latest: tag_name.slice(1), notes }
}

function read(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}
function write(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* Private or full storage. */ }
}

export class UpdateService {
  readonly version = version
  private listeners = new Set<(state: UpdateState) => void>()
  private state: UpdateState = { status: 'unsupported', automatic: false, canInstall: false }
  private timer?: ReturnType<typeof setTimeout>
  private lastAttempt = 0

  subscribe(listener: (state: UpdateState) => void) {
    this.listeners.add(listener)
    listener(this.state)
    return () => this.listeners.delete(listener)
  }

  private emit(patch: Partial<UpdateState>) {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener(this.state)
  }

  async start() {
    if (!window.RainmeterAPI) return
    const automatic = read(pref) !== 'off'
    const canInstall = await installedBuild()
    this.emit({ status: 'idle', automatic, canInstall })
    try {
      const { at, release } = JSON.parse(read(cacheKey) ?? '{}')
      if (Number.isFinite(at) && at > 0 && at <= Date.now()) {
        this.accept(parseRelease(release))
        this.lastAttempt = at
      }
    } catch { /* Ignore corrupt cache. */ }
    this.schedule()
  }

  private schedule() {
    clearTimeout(this.timer)
    if (this.state.automatic)
      this.timer = setTimeout(() => this.check(), Math.max(12000, this.lastAttempt + interval - Date.now()))
  }

  setAutomatic(automatic: boolean) {
    write(pref, automatic ? 'on' : 'off')
    this.emit({ automatic })
    this.schedule()
  }

  private accept(release: ReturnType<typeof parseRelease>) {
    this.emit(isNewer(release.latest, version)
      ? { status: 'available', ...release, error: undefined }
      : { status: 'current', latest: undefined, notes: undefined, error: undefined })
  }

  async check() {
    if (['unsupported', 'checking', 'installing'].includes(this.state.status)) return
    this.emit({ status: 'checking', error: undefined })
    this.lastAttempt = Date.now()
    try {
      const response = await fetch(api, {
        signal: AbortSignal.timeout(15000), credentials: 'omit', referrerPolicy: 'no-referrer',
        cache: 'no-store', redirect: 'error',
      })
      if (!response.ok) throw new Error('GitHub unavailable')
      const release = await response.json()
      this.accept(parseRelease(release))
      write(cacheKey, JSON.stringify({ at: this.lastAttempt, release }))
    } catch {
      this.emit({ status: 'error', error: t('Could not reach GitHub. Try again later.', 'Не удалось проверить GitHub. Повторите позже.') })
    } finally { this.schedule() }
  }

  async install() {
    const { latest, status, canInstall } = this.state
    if (!latest || !canInstall || status !== 'available') return
    this.emit({ status: 'installing' })
    const failed = () => this.emit({ status: 'error', error: t('Update incomplete. Check for updates again.', 'Обновление не завершено. Проверьте версию ещё раз.') })
    try {
      await launchUpdate(latest)
      // A successful update closes this WebView when Rainmeter restarts.
      setTimeout(failed, 120000)
    } catch { failed() }
  }
}

export const updates = new UpdateService()
