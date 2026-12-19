import { afterEach, describe, expect, it, vi } from 'vitest'
import { WeatherPoller } from './poller.ts'
import type { WeatherSnapshot } from './types.ts'

const oldSnapshot = { asOf: 1 } as WeatherSnapshot
const newSnapshot = { asOf: 2 } as WeatherSnapshot

function setup() {
  vi.useFakeTimers()
  const onStart = vi.fn()
  const onSnapshot = vi.fn()
  const onError = vi.fn()
  const poller = new WeatherPoller({ intervalMinutes: () => 1, onStart, onSnapshot, onError })
  return { poller, onSnapshot, onError }
}

function deferredSnapshot() {
  let resolve!: (snapshot: WeatherSnapshot) => void
  const promise = new Promise<WeatherSnapshot>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('WeatherPoller', () => {
  afterEach(() => vi.useRealTimers())

  it('commits only snapshots from the active source', async () => {
    const { poller, onSnapshot } = setup()
    const old = deferredSnapshot()
    poller.use({ id: 'openmeteo', fetch: () => old.promise })
    poller.use({ id: 'mock', fetch: async () => newSnapshot })
    old.resolve(oldSnapshot)

    await vi.advanceTimersByTimeAsync(0)

    expect(onSnapshot.mock.calls).toEqual([[newSnapshot]])
    expect(vi.getTimerCount()).toBe(1)
  })

  it('coalesces refresh events while a fetch is pending', async () => {
    const { poller, onSnapshot } = setup()
    const first = deferredSnapshot()
    const fetch = vi.fn<() => Promise<WeatherSnapshot>>()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(newSnapshot)
    poller.use({ id: 'owm', fetch })
    poller.refresh()
    poller.refresh()
    expect(fetch).toHaveBeenCalledTimes(1)

    first.resolve(oldSnapshot)
    await vi.advanceTimersByTimeAsync(0)

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(onSnapshot.mock.calls).toEqual([[oldSnapshot], [newSnapshot]])
    expect(vi.getTimerCount()).toBe(1)
  })

  it('retries after a failed initial fetch without a render loop', async () => {
    const { poller, onError, onSnapshot } = setup()
    const error = new Error('offline')
    const fetch = vi.fn<() => Promise<WeatherSnapshot>>()
      .mockRejectedValueOnce(error)
      .mockResolvedValue(newSnapshot)
    poller.use({ id: 'openmeteo', fetch })

    await vi.advanceTimersByTimeAsync(0)
    expect(onError.mock.calls).toEqual([[error]])
    expect(onSnapshot).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(63_001)
    expect(onSnapshot.mock.calls).toEqual([[newSnapshot]])
  })
})
