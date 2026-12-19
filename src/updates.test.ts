import { afterEach, expect, test, vi } from 'vitest'
import { UpdateService, isNewer, parseRelease, type UpdateState } from './updates.ts'
import { launchUpdate } from './platform/update.ts'

const release = {
  tag_name: 'v5.12.0', prerelease: false, draft: false,
  body: '## Изменения\n- Снег\n**Full Changelog**: url',
  assets: [{ name: 'WeatherScene-Setup.exe', state: 'uploaded', digest: 'sha256:' + 'a'.repeat(64) }],
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

test('uses numeric stable versions', () => {
  expect(isNewer('1.10.0', '1.9.11')).toBe(true)
  expect(isNewer('0.0.1', '0.0.1')).toBe(false)
  expect(isNewer('0.3.2', '1.0.0')).toBe(false)
  expect(parseRelease(release)).toEqual({ latest: '5.12.0', notes: 'Изменения\n• Снег' })
})

test.each([{ prerelease: true }, { draft: true }, { assets: [] }, { tag_name: 'v1.3.5-beta' },
  { tag_name: 'v9.3.2"]' }, { tag_name: 'v1.3.02' }, { tag_name: 'v1.2.3\n' }])(
  'rejects malformed or unverified release %j', patch => {
    expect(() => parseRelease({ ...release, ...patch })).toThrow()
  })

function host() {
  vi.useFakeTimers()
  const store = new Map<string, string>()
  const Bang = vi.fn()
  const check = vi.fn(async () => Response.json(release))
  vi.stubGlobal('window', { RainmeterAPI: { Bang, ReadString: () => '1', ReplaceVariables: () => 'C:/Weather Scene/WeatherUpdate.exe' } })
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k), setItem: (k: string, v: string) => store.set(k, v) })
  vi.stubGlobal('fetch', check)
  return { check, Bang }
}

test('automatic discovery survives reload, never installs without a click', async () => {
  const { check, Bang } = host()
  const first = new UpdateService()
  await first.start()
  await vi.advanceTimersByTimeAsync(12000)
  expect(check).toHaveBeenCalledTimes(1)
  first.setAutomatic(false)
  const next = new UpdateService()
  const states: UpdateState[] = []
  next.subscribe(s => states.push(s))
  await next.start()
  expect(states.at(-1)).toMatchObject({ status: 'available', automatic: false })
  await vi.advanceTimersByTimeAsync(86400000)
  expect(check).toHaveBeenCalledTimes(1)
  expect(Bang).not.toHaveBeenCalled()
  await expect(launchUpdate('1.2.3"]')).rejects.toThrow()
  await Promise.all([next.install(), next.install()])
  expect(Bang.mock.calls).toEqual([['["C:/Weather Scene/WeatherUpdate.exe" "5.12.0"]']])
})

test('one check per day, manual retry recovers after network failure', async () => {
  const { check } = host()
  check.mockRejectedValueOnce(new Error('offline'))
  const service = new UpdateService()
  const states: UpdateState[] = []
  service.subscribe(s => states.push(s))
  await service.start()
  await vi.advanceTimersByTimeAsync(12000)
  expect(states.at(-1)?.status).toBe('error')
  await Promise.all([service.check(), service.check()])
  expect(states.at(-1)?.status).toBe('available')
  expect(check).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(86400000)
  expect(check).toHaveBeenCalledTimes(3)
})
