import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { mkdir, readFile } from 'node:fs/promises'

const server = await preview({ preview: { host: '127.0.0.1', port: 4188, open: false } })
const url = server.resolvedUrls.local[0]
const channel = process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome')
const browser = await chromium.launch({ channel }).catch((error) => {
  server.httpServer.close()
  throw error
})
const errors = []
const page = await browser.newPage({ viewport: { width: 480, height: 720 } })
page.setDefaultTimeout(5500)
page.on('pageerror', (error) => errors.push(error.message))
const visible = async (selector) => page.locator(selector).waitFor({ state: 'visible' })
const snap = async (name) => {
  if (!process.env.WEATHER_SHOTS) return
  await mkdir(process.env.WEATHER_SHOTS, { recursive: true })
  await page.locator('#widget').screenshot({ path: process.env.WEATHER_SHOTS + '/' + name + '.png' })
}
const ready = async () => {
  await visible('.w-root:not(.loading) .w-cond')
  assert.equal(await page.locator('.dp').isVisible(), false)
  assert.equal(await page.locator('.w-hour').count(), 6)
}
try {
  await page.goto(url + '?source=mock&scenario=frost-clear-night')
  await ready()
  assert.equal(await page.getAttribute('html', 'lang'), 'en')
  assert.equal(await page.textContent('.w-cond'), 'Clear')
  await page.click('.w-settings')
  await page.selectOption('[data-f=language]', 'ru')
  await visible('html[lang=ru] .w-root:not(.loading) .w-cond')
  assert.equal(await page.textContent('.w-cond'), 'Ясно')
  await page.reload()
  await ready()
  assert.equal(await page.getAttribute('html', 'lang'), 'ru')
  await page.click('.w-gallery')
  await page.click('[data-theme-id=newyear]')
  await page.click('.w-house')
  await visible('.lit .light-map')
  const layout = await page.evaluate(() => {
    const c = document.getElementById('scene')
    const groups = [...document.querySelectorAll('.conifer-sway')]
    return {
      canvas: [c.width, c.height, c.clientHeight],
      groups: groups.map((el) => [el.clientWidth, el.clientHeight, el.querySelectorAll('path').length > 0]),
    }
  })
  assert.deepEqual(layout.canvas, [380, 341, 341])
  assert.deepEqual(layout.groups, Array(4).fill([168, 200, true]))
  const scaleSession = await page.context().newCDPSession(page)
  for (const [deviceScaleFactor, width, height] of [[1.5, 570, 930], [1, 380, 341]]) {
    await scaleSession.send('Emulation.setDeviceMetricsOverride', {
      width: 480, height: 720, deviceScaleFactor, mobile: false,
    })
    await page.waitForFunction(([w, h]) => {
      const canvas = document.getElementById('scene')
      return canvas.width === w && canvas.height === h
    }, [width, height])
  }
  await scaleSession.send('Emulation.clearDeviceMetricsOverride')
  await scaleSession.detach()
  const measure = async (enabled) => {
    await page.locator('.light-map').evaluate((el, on) => {
      el.hidden = !on
    }, enabled)
    await page.waitForTimeout(2450)
    const probe = await page.evaluate(() => window.__wsProbe())
    assert.match(probe, /probe ok/)
    assert.match(probe, /gapBelow=0/)
    console.log('light', enabled, probe)
  }
  await measure(false)
  await measure(true)
  await snap('night')
  await page.click('.w-hour:nth-child(2)')
  await visible('.w-period-detail')
  await snap('hour-detail')
  await page.keyboard.press('Escape')
  await page.locator('.w-period-detail').waitFor({ state: 'hidden' })
  for (const id of [
    'earth-day',
    'may-day',
    'space',
    'moon',
    'country',
    'spring',
    'christmas',
    'school',
    'halloween',
    'victory',
    'hearts',
    'plain',
    'newyear',
  ]) {
    await page.click('.w-gallery')
    await page.click('[data-theme-id=' + id + ']')
    await visible('.w-root[data-theme=' + id + ']')
    if (id === 'plain' || id === 'newyear' || id === 'christmas') {
      const lighting = await page.locator('.light-map').evaluate((c) => {
        const y = c.height === 80 ? 259 - 232 : 259
        const alpha = c.getContext('2d').getImageData(59, y, 1, 1).data[3]
        return [c.width, c.height, alpha > 0]
      })
      assert.deepEqual(lighting, id === 'plain' ? [160, 80, true] : [380, 320, true])
    }
    await snap('theme-' + id)
    if (['space', 'moon', 'earth-day', 'may-day'].includes(id)) {
      await visible('.celebrate .' + id)
      assert.equal(await page.locator('.celebrate > :not(defs):visible').count(), 1)
      assert.ok(
        await page
          .locator('.celebrate defs')
          .evaluateAll(
            (nodes) => nodes.length > 0 && nodes.every((el) => getComputedStyle(el).display !== 'none'),
          ),
      )
    }
    if (id === 'moon') {
      await visible('[data-theme=moon] .moon')
      assert.equal(await page.locator('.w-house').isVisible(), false)
    }
  }
  await page.click('.w-pages button:last-child')
  assert.equal(await page.locator('.is-now').count(), 0)
  await page.click('.by-day')
  assert.equal(await page.locator('.w-daily-row').count(), 7)
  await snap('week')
  await page.click('.w-daily-row:nth-child(2)')
  await visible('.w-period-detail')
  await snap('day-detail')
  await page.click('.w-period-detail button')
  await page.click('.by-hour')
  await page.click('.w-gallery')
  const scenes = await page
    .locator('[data-scene]')
    .evaluateAll((items) => items.map((i) => i.dataset.scene))
  assert.ok(scenes.length >= 28)
  await snap('gallery')
  await page.fill('.scene-search input', 'метель')
  assert.equal(await page.locator('[data-scene]:visible').count(), 1)
  await page.fill('.scene-search input', '')
  await page.click('[data-theme-id=plain]')
  await page.click('.w-gallery')
  for (const id of scenes) {
    await page.click('[data-scene="' + id + '"]')
    await ready()
    await page.waitForTimeout(110)
    await visible('.w-return')
    const probe = await page.evaluate(() => window.__wsProbe())
    assert.match(probe, /probe ok/)
    assert.doesNotMatch(probe, /NaN|ALLOCERR/)
    if (id === 'spring-orchard') await visible('.foliage-sway-right .ws-foliage-bloom')
    if (id === 'autumn-leaves') await visible('.ws-foliage-litter')
    if (id === 'after-rain') {
      await visible('.pools')
      const shapes = await page.locator('.pools clipPath path').evaluateAll(paths =>
        paths.map(path => path.getAttribute('d')))
      assert.equal(new Set(shapes).size, 2)
      await page.click('.w-house')
      assert.equal(await page.locator('.pool-light').first().isVisible(), await page.locator('.w-root.lit').count() > 0)
      await page.click('.w-house')
    }
    if (id === 'clear-noon-summer') assert.equal(await page.locator('.pools').count(), 0)
    if (['migrating-birds', 'autumn-leaves', 'spring-orchard'].includes(id)) {
      await page.waitForFunction(() => {
        const c = document.querySelector('.nature-motion')
        return c
          .getContext('2d')
          .getImageData(0, 0, c.width, c.height)
          .data.some((v) => v > 0)
      })
    }
    if (id === 'autumn-leaves') {
      const art = () => page.locator('.nature-motion').evaluate((c) => c.toDataURL())
      const sway = () =>
        page
          .locator('.near-trees .conifer-sway')
          .first()
          .evaluate((el) => getComputedStyle(el).transform)
      await page.waitForFunction(
        () => getComputedStyle(document.querySelector('.near-trees .conifer-sway')).transform !== 'none',
      )
      const before = await art()
      await page.waitForTimeout(250)
      assert.notEqual(await art(), before)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.waitForTimeout(300)
      assert.equal(await sway(), 'none')
      const paused = await art()
      await page.waitForTimeout(280)
      assert.equal((await art()) === paused, true)
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await page.waitForTimeout(280)
      assert.notEqual((await art()) === paused, true)
      assert.notEqual(await sway(), 'none')
    }
    if (id.startsWith('wmo-'))
      assert.ok(probe.includes('code=' + Number(id.slice(4)) + ' '), id + ' ' + probe)
    if (['blizzard', 'clear-noon-summer', 'wet-snow-zero'].includes(id)) {
      assert.equal(await page.locator('.thaw').isVisible(), id === 'wet-snow-zero')
      if (id === 'wet-snow-zero') {
        await page.waitForFunction(() =>
          document
            .querySelector('.thaw')
            .getContext('2d')
            .getImageData(0, 0, 52, 22)
            .data.some((v) => v > 0),
        )
        await page.emulateMedia({ reducedMotion: 'reduce' })
        assert.equal(await page.locator('.thaw').isVisible(), false)
        await page.emulateMedia({ reducedMotion: 'no-preference' })
      }
      const cover = await page.locator('.roof-pack').evaluate((el) => Number(getComputedStyle(el).opacity))
      assert.equal(cover > 0, id !== 'clear-noon-summer')
    }
    if (id === 'blizzard' || id === 'clear-noon-summer') {
      assert.equal(await page.locator('.w-root.icy-shore').count(), id === 'blizzard' ? 1 : 0)
    }
    if (id === 'blizzard') {
      await measure(false)
      await measure(true)
    }
    await snap(id)
    if (id !== scenes.at(-1)) await page.click('.w-gallery')
  }
  await page.click('.w-return')
  await ready()
  assert.equal(await page.locator('.w-return').isVisible(), false)
  await page.click('.w-settings')
  await visible('.sp.is-open')
  await snap('settings')
  await page.keyboard.press('Escape')
  await page.locator('.sp').waitFor({ state: 'hidden' })
  await page.click('.w-settings')
  await page.fill('[data-f=locationName]', 'Тест города')
  await page.selectOption('[data-f=mockScenario]', 'blizzard')
  await page.click('[data-act=save]')
  await ready()
  await page.goto(url)
  await ready()
  assert.equal(await page.textContent('.w-loc'), 'Тест города')
  assert.equal(await page.textContent('.w-cond'), 'Сильный снег')
  await page.setViewportSize({ width: 320, height: 540 })
  await snap('small')
  await page.route('**/api.open-meteo.com/**', (route) => route.abort())
  await page.goto(url + '?source=openmeteo')
  await visible('.w-status button')
  await page.unroute('**/api.open-meteo.com/**')
  const history = JSON.parse(await readFile('tests/fixtures/openmeteo-demo.json', 'utf8'))
  const end = Math.floor(history.current.time / 3600) * 3600
  const past = Array.from({ length: 168 }, (_, i) => end - (167 - i) * 3600)
  const times = history.hourly.time
  for (const [key, series] of Object.entries(history.hourly)) {
    const values = past.map((t, i) =>
      key === 'time'
        ? t
        : key === 'temperature_2m'
          ? [-15, -21, -17, -12, -8, -3, 1][Math.floor(i / 24)]
          : null,
    )
    history.hourly[key] = [...values, ...series.filter((_, i) => times[i] > end)]
  }
  history.hourly.snowfall = [
    ...past.map((_, i) => (i === 142 ? 8 : 0)),
    ...times.filter((t) => t > end).map(() => 20),
  ]
  history.hourly.rain = history.hourly.time.map((t) => (t === end - 7200 ? 2 : t > end ? 50 : 0))
  history.hourly.showers = history.hourly.time.map((t) => (t === end - 7200 ? 1 : 0))
  history.current.temperature_2m = 1
  await page.route('**/api.open-meteo.com/**', (route) =>
    route.fulfill({
      json: history,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
    }),
  )
  await page.click('.w-status button')
  await visible('.w-root:not(.loading)')
  assert.equal(await page.textContent('.w-source span'), 'Open-Meteo')
  await page.setViewportSize({ width: 380, height: 620 })
  await page.click('.w-lake')
  await visible('.lake-detail')
  assert.equal(await page.locator('.lake-days > div').count(), 7)
  assert.match(await page.textContent('.lake-detail small'), /168 из 168/)
  assert.match(await page.textContent('.lake-snow'), /8,0 см/)
  assert.match(await page.textContent('.lake-rain'), /168 ч · 3,0 мм · Лужи/)
  await snap('lake')
  await page.keyboard.press('Escape')
  await page.locator('.lake-detail').waitFor({ state: 'hidden' })
  for (const dir of [90, 270]) {
    await page.goto(url + `?source=mock&scenario=heavy-rain-windy&p_windNorm=0.8&p_windDirDeg=${dir}`)
    await ready()
    await page.waitForFunction(
      (sign) => {
        const tree = document.querySelector('.near-trees .conifer-sway')
        return tree && new DOMMatrix(getComputedStyle(tree).transform).c * sign > 0.01
      },
      dir === 90 ? 1 : -1,
    )
    await page.waitForTimeout(450)
    await snap('wind-' + dir)
  }
  // Count actual WebGL draws. The FPS probe retains the last visible sample.
  const wake = await page.evaluate(async () => {
    const gl = document.getElementById('scene').getContext('webgl2')
    const draw = gl.drawArrays
    let calls = 0
    let first = 0
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    gl.drawArrays = function (...args) {
      calls++
      if (!first) first = performance.now()
      return draw.apply(this, args)
    }
    try {
      window.__wsCover(true)
      window.__wsCover(true)
      await wait(300)
      const paused = calls
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      window.__wsCover(false)
      await wait(160)
      const stillHidden = calls
      delete document.hidden
      const start = performance.now()
      document.dispatchEvent(new Event('visibilitychange'))
      window.__wsCover(false)
      window.__wsCover(false)
      await wait(350)
      return { paused, stillHidden, calls, delay: first - start }
    } finally {
      delete document.hidden
      gl.drawArrays = draw
    }
  })
  assert.equal(wake.paused, 0)
  assert.equal(wake.stillHidden, 0)
  assert.ok(wake.calls > 0 && wake.delay >= 0 && wake.delay < 250, JSON.stringify(wake))
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === 'webgl2' ? null : getContext.call(this, type, ...args)
    }
  })
  await page.goto(url + '?scenario=frost-clear-night')
  await ready()
  await visible('#widget[data-fallback=night]')
  await snap('fallback')
  assert.deepEqual(errors, [])
  console.log('OK', scenes.length, 'scenes, forecast, gallery, persistence, retry, WebGL fallback')
} finally {
  await browser.close()
  server.httpServer.close()
}
