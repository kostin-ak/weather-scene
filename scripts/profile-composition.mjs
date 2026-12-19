// Compare production bundles without switching a live Rainmeter skin.
// node scripts/profile-composition.mjs [path/to/old/dist] [path/to/new/dist]
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const builds = process.argv.slice(2)
if (!builds.length) builds.push('skin/@Resources/dist')
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome'),
})
try {
  for (const build of builds) {
    const server = await preview({
      build: { outDir: resolve(build) },
      preview: { host: '127.0.0.1', open: false },
    })
    const page = await browser.newPage({ viewport: { width: 380, height: 620 } })
    try {
      await page.goto(server.resolvedUrls.local[0] + '?source=mock&scenario=blizzard')
      await page.click('.w-gallery')
      await page.click('[data-theme-id=newyear]')
      await page.click('.w-house')
      await page.waitForSelector('.lit .light-map')
      const session = await page.context().newCDPSession(page)
      const paints = new Map()
      let layers = []
      session.on('LayerTree.layerTreeDidChange', (e) => { layers = e.layers ?? [] })
      session.on('LayerTree.layerPainted', ({ layerId }) => {
        paints.set(layerId, (paints.get(layerId) ?? 0) + 1)
      })
      await session.send('LayerTree.enable')
      await page.waitForTimeout(3000)
      const events = []
      session.on('Tracing.dataCollected', ({ value }) => events.push(...value))
      await session.send('Tracing.start', { categories: 'devtools.timeline,cc' })
      paints.clear()
      await page.waitForTimeout(5000)
      const done = new Promise((r) => session.once('Tracing.tracingComplete', r))
      await session.send('Tracing.end')
      await done
      const count = (name) => events.filter((e) => e.name === name && e.ph === 'X').length
      console.log(build, {
        paint: count('Paint'),
        raster: count('RasterTask'),
        layers: layers.filter((l) => l.drawsContent).map((l) =>
          [l.width, l.height, paints.get(l.layerId) ?? 0]),
        probe: await page.evaluate(() => window.__wsProbe()),
      })
    } finally {
      await page.close()
      server.httpServer.close()
    }
  }
} finally {
  await browser.close()
}
