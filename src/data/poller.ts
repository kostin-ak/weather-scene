import type { WeatherSnapshot } from './types.ts'
import type { WeatherProvider } from './providers/types.ts'

interface PollHooks {
  intervalMinutes(): number
  onStart(): void
  onSnapshot(snapshot: WeatherSnapshot): void
  onError(error: unknown): void
}

interface PollSession {
  provider: WeatherProvider
  timer?: ReturnType<typeof setTimeout>
  running: boolean
  pending: boolean
  failures: number
}

export class WeatherPoller {
  private session: PollSession | undefined

  constructor(private readonly hooks: PollHooks) {}

  use(provider: WeatherProvider): void {
    clearTimeout(this.session?.timer)
    this.session = { provider, running: false, pending: false, failures: 0 }
    this.refresh()
  }

  refresh(): void {
    const session = this.session
    if (!session) return
    if (session.running) {
      session.pending = true
      return
    }
    void this.poll(session)
  }

  private async poll(session: PollSession): Promise<void> {
    clearTimeout(session.timer)
    session.running = true
    try {
      this.hooks.onStart()
      const snapshot = await session.provider.fetch(Date.now() / 1000)
      if (this.session !== session) return
      this.hooks.onSnapshot(snapshot)
      session.failures = 0
    } catch (error) {
      if (this.session !== session) return
      session.failures++
      this.hooks.onError(error)
    } finally {
      if (this.session === session) {
        session.running = false
        if (session.pending) {
          session.pending = false
          this.refresh()
        } else {
          this.schedule(session)
        }
      }
    }
  }

  private schedule(session: PollSession): void {
    const base = this.hooks.intervalMinutes() * 60_000
    const backoff = Math.min(8, 2 ** Math.max(0, session.failures - 1))
    const jitter = (Math.random() - 0.5) * 0.1 * base
    const delay = Math.min(2_147_483_647, Math.max(5_000, base * backoff + jitter))
    session.timer = setTimeout(() => this.refresh(), delay)
  }
}
