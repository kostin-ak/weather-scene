// Гарантирует, что файлы, которые читают нативные инструменты Windows,
// сохранены как UTF-8 с BOM, если содержат не-ASCII.
//
// Зачем это нужно:
//   .ps1  - PowerShell 5.1 при отсутствии BOM трактует файл как ANSI,
//           кириллица в строковых литералах превращается в мусор и ломает парсер.
//   .ini  - Rainmeter аналогично портит не-ASCII (например LocationName=Демо),
//   .inc    если файл сохранён без BOM.
//
// Запуск: node scripts/ensure-bom.mjs
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, extname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const TARGET_EXTENSIONS = new Set(['.ps1', '.ini', '.inc', '.example'])
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.vite', 'build'])
const BOM = Buffer.from([0xef, 0xbb, 0xbf])

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    // Local Rainmeter settings can be ANSI or UTF-16, even in a UTF-8 project.
    if (entry.name.toLowerCase() === 'settings.inc') continue
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      yield* walk(join(dir, entry.name))
    } else {
      yield join(dir, entry.name)
    }
  }
}

function hasBom(buf) {
  return buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
}

function hasNonAscii(buf) {
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] > 0x7f) return true
  }
  return false
}

let added = 0
let alreadyOk = 0
let asciiOnly = 0

for await (const file of walk(ROOT)) {
  if (!TARGET_EXTENSIONS.has(extname(file).toLowerCase())) continue

  const buf = await readFile(file)
  const rel = relative(ROOT, file)

  if (hasBom(buf)) {
    alreadyOk++
    continue
  }
  if (!hasNonAscii(buf)) {
    asciiOnly++
    continue
  }

  await writeFile(file, Buffer.concat([BOM, buf]))
  added++
  console.log(`  + BOM: ${rel}`)
}

console.log(
  `\nBOM добавлен: ${added}, уже с BOM: ${alreadyOk}, чисто ASCII (BOM не нужен): ${asciiOnly}`,
)
