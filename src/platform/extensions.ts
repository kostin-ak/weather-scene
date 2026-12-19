import type { RainmeterApiBridge } from './rainmeter-api.d.ts'

interface ExtensionFile {
  name: string
  data: unknown
}

export const MAX_FILES = 16
export const MAX_BYTES = 256 * 1024
const TIMEOUT_MS = 3000

declare global {
  interface Window {
    __wsExtensionFilesIndexed?: () => void
  }
}

let pending: Promise<ExtensionFile[]> | undefined

/** Lists and parses local extension files. Schema validation belongs to the caller. */
export async function readExtensionFiles(): Promise<ExtensionFile[]> {
  if (!pending) {
    const api = window.RainmeterAPI
    pending = (api ? readRainmeterFiles(api) : readDevFiles()).finally(() => {
      pending = undefined
    })
  }
  return pending
}

export function isSafeName(name: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{0,79}\.json$/i.test(name)
    && !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])\./i.test(name)
}

function pickNames(names: string[]): string[] {
  const seen = new Set<string>()
  const selected: string[] = []
  for (const name of names) {
    const key = name.toLowerCase()
    if (!isSafeName(name) || seen.has(key)) continue
    seen.add(key)
    selected.push(name)
    if (selected.length === MAX_FILES) break
  }
  return selected
}

function parseExtension(name: string, text: string): ExtensionFile | null {
  try {
    return { name, data: JSON.parse(text.replace(/^\uFEFF/, '')) as unknown }
  } catch {
    return null
  }
}

async function readRainmeterFiles(api: RainmeterApiBridge): Promise<ExtensionFile[]> {
  try {
    if (!(await indexFolder(api))) return []

    const list = await api.ReplaceVariables('[MeasureExtensionFileList]')
    const names = pickNames(list.split('\n'))
    const files = await Promise.all(names.map(readRainmeterFile))
    return files.filter((file) => file !== null)
  } catch {
    return []
  }
}

function indexFolder(api: RainmeterApiBridge): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (ready: boolean): void => {
      window.clearTimeout(timer)
      if (window.__wsExtensionFilesIndexed === onIndexed) {
        delete window.__wsExtensionFilesIndexed
      }
      resolve(ready)
    }
    const onIndexed = (): void => finish(true)
    const timer = window.setTimeout(() => finish(false), TIMEOUT_MS)
    window.__wsExtensionFilesIndexed = onIndexed

    // Update marks the index dirty. UpdateMeasure starts the scan with UpdateDivider=-1.
    // The index data stays in the script measure.
    try {
      void Promise.resolve(api.Bang('!CommandMeasure MeasureExtensionFileList "RequestIndex()"'))
        .then(() => api.Bang('!CommandMeasure MeasureExtensionFolder "Update"'))
        .then(() => api.Bang('!UpdateMeasure MeasureExtensionFolder'))
        .catch(() => finish(false))
    } catch {
      finish(false)
    }
  })
}

async function readRainmeterFile(name: string): Promise<ExtensionFile | null> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const url = new URL(`../extensions/${encodeURIComponent(name)}`, window.location.href)
    const response = await fetch(url, { cache: 'no-store', redirect: 'error', signal: controller.signal })
    if (!response.ok || !response.body || Number(response.headers.get('Content-Length')) > MAX_BYTES) {
      return null
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let bytes = 0
    let text = ''
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        bytes += value.byteLength
        if (bytes > MAX_BYTES) return null
        text += decoder.decode(value, { stream: true })
      }
      return parseExtension(name, text + decoder.decode())
    } finally {
      reader.releaseLock()
    }
  } catch {
    return null
  } finally {
    window.clearTimeout(timeout)
    controller.abort()
  }
}

async function readDevFiles(): Promise<ExtensionFile[]> {
  if (!import.meta.env.DEV) return []
  const modules = import.meta.glob<string>('../../skin/@Resources/extensions/*.json', {
    query: '?raw',
    import: 'default',
  })
  const paths = new Map(
    Object.entries(modules).map(([path, loader]) => [path.slice(path.lastIndexOf('/') + 1), loader]),
  )
  const names = pickNames([...paths.keys()].sort())
  const files = await Promise.all(names.map(async (name) => {
    try {
      const text = await paths.get(name)!()
      if (text.length > MAX_BYTES || new TextEncoder().encode(text).byteLength > MAX_BYTES) return null
      return parseExtension(name, text)
    } catch {
      return null
    }
  }))
  return files.filter((file) => file !== null)
}
