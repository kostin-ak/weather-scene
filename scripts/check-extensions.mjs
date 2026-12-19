import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { createServer } from 'vite'

// Тот же загрузчик, что и у виджета. Только чтение JSON, без загрузки погоды.
const paths = process.argv.slice(2)
if (!paths.length) paths.push('skin/@Resources/extensions')
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
try {
  const { registerExtension } = await server.ssrLoadModule('/src/ui/custom.ts')
  const { MAX_FILES, MAX_BYTES, isSafeName } = await server.ssrLoadModule('/src/platform/extensions.ts')
  const files = []
  for (const p of paths) {
    if ((await stat(p)).isDirectory()) {
      const names = (await readdir(p)).filter((name) => /\.json$/i.test(name)).sort()
      files.push(...names.map((name) => join(p, name)))
    } else files.push(p)
  }
  if (files.length > MAX_FILES) throw new Error('За один раз виджет принимает до 16 файлов')
  if (!files.length) console.log('В выбранной папке нет JSON-файлов.')
  for (const file of files) {
    try {
      if (!isSafeName(basename(file))) throw new Error('Недопустимое имя файла')
      if ((await stat(file)).size > MAX_BYTES) throw new Error('Размер больше 256 КиБ')
      const data = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
      registerExtension(data)
      console.log('OK', file, data.id)
    } catch (error) {
      console.error(file, error.message)
      process.exitCode = 1
    }
  }
} finally {
  await server.close()
}
