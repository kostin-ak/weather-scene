// npm install, then node scripts/gallery.mjs from the repository root.
import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'

const previews = new Set([
  'after-rain', 'autumn-leaves', 'blizzard', 'day-detail', 'fog-valley', 'gallery',
  'golden-hour-clear', 'heavy-rain-windy', 'hour-detail', 'lake', 'migrating-birds',
  'night', 'spring-orchard', 'theme-christmas', 'theme-earth-day', 'theme-may-day',
  'theme-moon', 'theme-school', 'theme-space', 'week', 'wet-snow-zero', 'wind-270', 'wind-90', 'wmo-48',
])
const pathFor = (name) => (previews.has(name) ? 'previews/' : 'gallery/') + name + '.png'
const events = {
  newyear: ['01-01', 'frost-clear-night'],
  christmas: ['01-07', 'wmo-71'],
  hearts: ['02-14', 'golden-hour-clear'],
  spring: ['03-08', 'wmo-02'],
  space: ['04-12', 'aurora-night'],
  'earth-day': ['04-22', 'wmo-02'],
  'may-day': ['05-01', 'clear-noon-summer'],
  victory: ['05-09', 'golden-hour-clear'],
  country: ['06-12', 'clear-noon-summer'],
  moon: ['07-20', 'aurora-night'],
  school: ['09-01', 'wmo-02'],
  halloween: ['10-31', 'aurora-night'],
}
const server = await createServer({
  server: { host: '127.0.0.1', port: 4221, open: false, hmr: false, watch: null },
})
await server.listen()
const origin = new URL(server.resolvedUrls.local[0]).origin
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome'),
}).catch(async (e) => { await server.close(); throw e })
const page = await browser.newPage({
  viewport: { width: 420, height: 660 }, timezoneId: 'UTC', locale: 'ru-RU',
  serviceWorkers: 'block', permissions: [],
})
const errors = []
page.on('pageerror', e => errors.push(e.message))
await page.route('**/*', route => {
  const url = new URL(route.request().url())
  if (url.origin !== origin || url.pathname.includes('/extensions/')) return route.abort()
  return route.continue()
})
page.setDefaultTimeout(10000)
const shotNames = new Set()
const open = async (scenario, date, extra = {}) => {
  await page.clock.setFixedTime(new Date('2030-' + date + 'T12:00:00Z'))
  const params = new URLSearchParams({ source: 'mock', name: 'Демо', lat: '45', lon: '0', scenario, ...extra })
  if (extra.source === 'openmeteo') params.delete('scenario')
  await page.goto(origin + '/?' + params)
  await page.waitForSelector('.w-root:not(.loading) .w-cond')
  await page.waitForTimeout(340)
  assert.match(await page.evaluate(() => window.__wsProbe()), /probe ok/)
}
async function snap(name) {
  await page.mouse.move(1, 1)
  assert.equal(await page.textContent('.w-loc'), 'Демо')
  assert.deepEqual(errors, [])
  const png = await page.locator('#widget').screenshot({ type: 'png' })
  assert.equal(png.readUInt32BE(16), 380)
  assert.equal(png.readUInt32BE(20), 620)
  for (let n = 8; n < png.length; n += png.readUInt32BE(n) + 12) {
    assert.ok(['IHDR', 'IDAT', 'IEND', 'sRGB'].includes(png.toString('ascii', n + 4, n + 8)))
  }
  await writeFile('docs/' + pathFor(name), png)
  shotNames.add(name)
  console.log(name)
}
const theme = async id => {
  await page.click('.w-gallery')
  await page.click('[data-theme-id="' + id + '"]')
  await page.waitForSelector('.w-root[data-theme="' + id + '"]')
}
try {
  await mkdir('docs/gallery', { recursive: true })
  await mkdir('docs/previews', { recursive: true })
  await open('clear-noon-summer', '07-15')
  await theme('plain')
  const scenarios = await page.evaluate(async () => {
    const { allScenarios } = await import('/src/data/providers/mock.ts')
    return allScenarios().map(({ id, current }) => [id, current.code, current.tempC])
  })
  for (const [id, code, temp] of scenarios) {
    const date = temp <= 0 ? '01-18' : temp <= 11 ? '10-17' : '07-15'
    await open(id, date)
    assert.match(await page.evaluate(() => window.__wsProbe()), new RegExp('code=' + code + ' '))
    await page.click('.w-house')
    if (['spring-orchard', 'autumn-leaves', 'migrating-birds', 'wet-snow-zero'].includes(id)) {
      await page.waitForFunction(selector => {
        const c = document.querySelector(selector)
        return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(x => x)
      }, id === 'wet-snow-zero' ? '.thaw' : '.nature-motion')
    }
    await snap(id)
  }
  for (const dir of [90, 270]) {
    await open('heavy-rain-windy', '07-02', { p_windNorm: '0.8', p_windDirDeg: String(dir) })
    await page.waitForFunction(sign =>
      new DOMMatrix(getComputedStyle(document.querySelector('.near-trees .conifer-sway')).transform).c * sign > 0.01,
      dir === 90 ? 1 : -1)
    await snap('wind-' + dir)
  }
  for (const [id,[date,scenario]] of Object.entries(events)) {
    await open(scenario, date)
    await theme(id)
    if (id !== 'moon') await page.click('.w-house')
    await page.waitForTimeout(150)
    await snap(id === 'newyear' ? 'night' : 'theme-' + id)
  }
  await theme('plain')
  await open('after-rain', '07-15')
  for (const [key, selector] of [['hour-detail','.w-hour:nth-child(2)'],
    ['week','.by-day'], ['day-detail','.w-daily-row:nth-child(2)'], ['gallery','.w-gallery']]) {
    await page.click(selector)
    await snap(key)
    if (key !== 'week') await page.keyboard.press('Escape')
  }
  await page.click('.w-settings')
  await page.waitForSelector('.sp.is-open')
  await page.evaluate(() => {
    document.querySelector('#sp-city').placeholder = 'Демо'
    for (const key of ['latitude', 'longitude', 'owmApiKey']) document.querySelector('[data-f="' + key + '"]').value = ''
  })
  await snap('settings')
  await open('blizzard','01-18', {dev:'1'})
  await page.waitForSelector('.dp')
  await page.addStyleTag({content:'.dp-stats {display:none !important}'})
  await snap('dev')
  // Fulfil the history request locally, without contacting the provider.
  const end = Date.UTC(2030, 0, 18, 12) / 1000
  const time = Array.from({length: 192}, (_, i) => end + (i - 167) * 3600)
  const fixture = {
    latitude: 45, longitude: 0,
    current: {time: end, temperature_2m: 1, weather_code: 2, wind_speed_10m: 3},
    hourly: {time, temperature_2m: time.map((_,i) => [-15,-21,-17,-12,-8,-3,1,2][Math.floor(i / 24)]),
      snowfall: time.map((_,i) => i === 142 ? 8 : 0),
      rain: time.map((_,i) => i === 165 ? 3 : 0),
      showers: time.map(() => 0)},
  }
  await page.route('**/api.open-meteo.com/**', route => route.fulfill({
    json: fixture, headers: {'access-control-allow-origin':'*'},
  }))
  await open('blizzard','01-18',{source:'openmeteo'})
  await page.click('.w-lake')
  await page.waitForSelector('.lake-days > div')
  assert.match(await page.textContent('.lake-detail small'), /168 из 168/)
  await snap('lake')
  assert.ok([...previews].every(name => shotNames.has(name)))
  console.log('OK', shotNames.size)
} finally {
  await browser.close()
  await server.close()
}
