import { afterEach, describe, expect, it, vi } from 'vitest'
import { readExtensionFiles } from './extensions.ts'

function mockRainmeter(names: string[]) {
  const host = {
    location: new URL('https://weatherscene/dist/index.html'),
    setTimeout,
    clearTimeout,
    __wsExtensionFilesIndexed: undefined as (() => void) | undefined,
    RainmeterAPI: {
      ReplaceVariables: vi.fn(() => Promise.resolve(names.join('\n'))),
      Bang: vi.fn(async (command: string) => {
        await Promise.resolve()
        if (command === '!UpdateMeasure MeasureExtensionFolder') {
          host.__wsExtensionFilesIndexed?.()
        }
      }),
    },
  }
  vi.stubGlobal('window', host)
  return host
}

afterEach(() => vi.unstubAllGlobals())

describe('локальные расширения Rainmeter', () => {
  it('запрашивает один индекс для параллельных вызовов, пропускает дубликаты и неподходящие имена', async () => {
    const host = mockRainmeter(['one.json', 'ONE.JSON', '../outside.json', 'CON.json', 'script.lua', 'two.JSON'])
    const fetchFile = vi.fn((url: URL) => Promise.resolve(new Response(JSON.stringify(url.pathname))))
    vi.stubGlobal('fetch', fetchFile)

    const [first, second] = await Promise.all([readExtensionFiles(), readExtensionFiles()])
    expect(first).toEqual([
      { name: 'one.json', data: '/extensions/one.json' },
      { name: 'two.JSON', data: '/extensions/two.JSON' },
    ])
    expect(second).toEqual(first)
    expect(fetchFile).toHaveBeenCalledTimes(2)
    expect(host.RainmeterAPI.Bang.mock.calls).toEqual([
      ['!CommandMeasure MeasureExtensionFileList "RequestIndex()"'],
      ['!CommandMeasure MeasureExtensionFolder "Update"'],
      ['!UpdateMeasure MeasureExtensionFolder'],
    ])
    expect(host.__wsExtensionFilesIndexed).toBeUndefined()
  })

  it('сохраняет корректные файлы при битых, слишком больших и недоступных соседних файлах', async () => {
    mockRainmeter(['broken.json', 'too-large.json', 'absent.json', 'ok.json'])
    const fetchFile = vi.fn((url: URL) => {
      const filename = url.pathname.split('/').at(-1)
      switch (filename) {
        case 'broken.json': return Promise.resolve(new Response('{['))
        case 'too-large.json': return Promise.resolve(new Response(JSON.stringify('а'.repeat(256 * 1024))))
        case 'absent.json': return Promise.resolve(new Response(null, { status: 404 }))
        default: return Promise.resolve(new Response('\uFEFF{"label":"Дождь"}'))
      }
    })
    vi.stubGlobal('fetch', fetchFile)

    expect(await readExtensionFiles()).toEqual([{ name: 'ok.json', data: { label: 'Дождь' } }])
  })

  it('читает максимум 16 файлов', async () => {
    mockRainmeter(Array.from({ length: 20 }, (_, index) => `extension-${index}.json`))
    const fetchFile = vi.fn(() => Promise.resolve(new Response('null')))
    vi.stubGlobal('fetch', fetchFile)

    expect(await readExtensionFiles()).toHaveLength(16)
    expect(fetchFile).toHaveBeenCalledTimes(16)
  })

  it('повторяет сканирование после ошибки моста', async () => {
    const host = mockRainmeter(['ready.json'])
    host.RainmeterAPI.Bang.mockRejectedValueOnce(new Error('host unavailable'))
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('true'))))

    expect(await readExtensionFiles()).toEqual([])
    expect(await readExtensionFiles()).toEqual([{ name: 'ready.json', data: true }])
  })
})
