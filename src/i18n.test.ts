import { expect, test } from 'vitest'
import { language, translate } from './i18n.ts'
import { allScenarios } from './data/providers/mock.ts'
import { wmo } from './data/wmo.ts'

test('English covers every bundled weather scene and forecast condition', () => {
  expect(language).toBe('en')
  for (const scene of allScenarios()) {
    expect(translate(scene.label)).not.toMatch(/[а-яё]/i)
    const weather = wmo(scene.current.code)
    expect(weather.short + weather.long).not.toMatch(/[а-яё]/i)
  }
  expect(translate('Custom / Моя сцена')).toBe('Custom / Моя сцена')
})

