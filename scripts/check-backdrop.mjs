import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const server = await createServer({ server: { host: '127.0.0.1', port: 4197, open: false } })
await server.listen()
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome'),
})
try {
  const page = await browser.newPage()
  await page.route('**/blank.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }),
  )
  await page.goto(server.resolvedUrls.local[0] + 'blank.html')
  for (const [name, ice] of [
    ['blizzard', 1],
    ['heavy-rain-windy', 0],
    ['fog-valley', 0],
    ['wmo-48', 0.75],
  ]) {
    const result = await page.evaluate(
      async ([name, ice]) => {
        const { SceneRenderer } = await import('/src/scene/engine.ts')
        const { Wind } = await import('/src/scene/wind.ts')
        const { expandScenario, getScenario } = await import('/src/data/providers/mock.ts')
        const { deriveTargetParams, buildSceneFrame } = await import('/src/data/derive.ts')
        const scenario = getScenario(name)
        const loc = { lat: 50, lon: 0, realNow: 1770000000, locationName: 'Demo' }
        const snapshot = expandScenario(scenario, loc)
        const input = { ...loc, now: loc.realNow, snapshot }
        const params = { ...deriveTargetParams(input), ...scenario.overrides }
        const frame = buildSceneFrame({ ...input, params, width: 380, height: 620, quality: 1 })
        const wind = new Wind()
        const canvas = document.querySelector('canvas')
        const renderer = new SceneRenderer(canvas)
        const gl = canvas.getContext('webgl2')
        const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2')
        // Только в тестовом canvas снимаем лимит FPS и фиксируем фазу осадков.
        renderer.canRender = () => true
        const render = (cached, t) => {
          renderer.lattice.failed = !cached
          renderer.lightFailed = !cached
          renderer.lastRenderStart = performance.now()
          renderer.rainPhase = renderer.snowPhase = 0
          renderer.render({
            frame: cached ? frame : { ...frame },
            time: t,
            latitude: loc.lat,
            width: 380,
            height: 620,
            weatherCode: snapshot.code,
            wind,
            ice,
            seed: 107,
          })
        }
        const read = () => {
          const a = new Uint8Array(canvas.width * canvas.height * 4)
          gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, a)
          return a
        }
        let max = 0,
          error = 0,
          total = 0
        const original = performance.now.bind(performance)
        performance.now = () => 1000
        for (const [w, h] of [
          [320, 541],
          [380, 620],
        ]) {
          renderer.resize(w, h)
          const skip = Math.floor(h * 0.45)
          if (canvas.height !== h - skip || canvas.width !== w) throw Error('Canvas crop')
          for (let i = 0; i < 5; i++) {
            wind.cloudX = [i * 123.4, -i * 12.3, i * 48.7]
            wind.cloudY = [-i * 65.8, i * 42.7, -i * 25.3]
            wind.dx = -i * 1733.4
            wind.dz = i * 846.72
            wind.advance(params, i, 0.1, 107, false, frame.cloudSpeed)
            // Эталон в полном буфере без кэшей. Одинаковые координаты
            // видимых пикселей при переносе viewport в укороченный холст.
            canvas.height = h
            renderer.outputOffset = 0
            render(false, i)
            const ref = read().subarray(4 * w * skip)
            canvas.height = h - skip
            renderer.outputOffset = skip
            render(true, i)
            render(true, i)
            render(true, i)
            if (!renderer.backdrop.atlas) throw Error('cache inactive')
            const baked = read()
            if (
              renderer.floatOk &&
              frame.dropletDensity <= 0.001 &&
              frame.condensationFilm > 0 &&
              !renderer.lightKey
            )
              throw Error('Missing lighting')
            if (renderer.stats.qualityLevel !== 0 || renderer.stats.particles !== frame.particleCount)
              throw Error('Unexpected quality')
            for (let j = 3; j < ref.length; j += 4) {
              if (ref[j] !== baked[j]) throw Error('Alpha changed')
            }
            for (let j = 0; j < ref.length; j++) {
              if (j % 4 === 3 || ref[j + 3] === 0) continue
              const diff = Math.abs(ref[j] - baked[j])
              max = Math.max(max, diff)
              error += diff
              total++
            }
          }
        }
        performance.now = original
        const times = [[], []]
        if (timer && name === 'blizzard') {
          const batch = 64
          for (let pass = 0; pass < 28; pass++) {
            const mode = pass % 4 === 0 || pass % 4 === 3 ? 0 : 1
            wind.cloudX.fill(0)
            wind.cloudY.fill(0)
            wind.dx = wind.dz = 0
            render(mode, 0)
            render(mode, 0)
            const q = gl.createQuery()
            gl.beginQuery(timer.TIME_ELAPSED_EXT, q)
            for (let i = 0; i < batch; i++) {
              wind.advance(params, i, 0.033, 107, false, frame.cloudSpeed)
              render(mode, i)
            }
            gl.endQuery(timer.TIME_ELAPSED_EXT)
            gl.flush()
            while (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE))
              await new Promise((r) => setTimeout(r, 4))
            if (!gl.getParameter(timer.GPU_DISJOINT_EXT) && pass >= 4)
              times[mode].push(Math.round(gl.getQueryParameter(q, gl.QUERY_RESULT) / batch / 1000))
            gl.deleteQuery(q)
          }
        }
        if (name === 'blizzard') {
          const before = renderer.sceneFbo
          const create = gl.createFramebuffer.bind(gl)
          let remaining = 2
          gl.createFramebuffer = () => (--remaining === 0 ? null : create())
          renderer.resize(456, 744)
          gl.createFramebuffer = create
          if (!renderer.allocError || before !== renderer.sceneFbo || canvas.height !== 341 ||
              renderer.stats.backingWidth !== 380) throw Error('Failed allocation changed live buffers')
          const small = renderer.bloomA
          renderer.resize(381, 620)
          if (renderer.allocError || renderer.bloomA !== small || renderer.sceneFbo === before)
            throw Error('Buffer reuse')
          renderer.applyQuality(1)
          renderer.resetQuality()
          if (renderer.sceneFbo.width !== 381 || renderer.stats.qualityLevel !== 0)
            throw Error('Quality restore')
          render(true, 1)
        }
        const status = gl.getError()
        if (gl.getExtension('EXT_color_buffer_float') && !renderer.lattice.table)
          throw Error('Missing lattice')
        const sorted = times.map((a) => [...a].sort((x, y) => x - y))
        const median = sorted.map((a) =>
          a.length ? (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2 : null,
        )
        renderer.dispose()
        return { max, mean: error / total, total, status, times, median }
      },
      [name, ice],
    )
    console.log(name, result)
    assert.equal(result.status, 0)
    assert.ok(result.total > 1000000 && result.mean < 0.25 && result.max <= 4)
  }
} finally {
  await browser.close()
  await server.close()
}
