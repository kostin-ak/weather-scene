import { locale, t } from '../i18n.ts'
import type { LakeState } from '../scene/lake.ts'
import { icon } from './icons.ts'

export class LakeDetail {
  private last?: LakeState
  private button = document.createElement('button')
  private dialog = document.createElement('dialog')

  constructor(root: HTMLElement) {
    this.button.className = 'w-lake'
    this.button.title = t('Lake temperature and ice', 'Температура и лёд на озере')
    this.button.setAttribute('aria-label', this.button.title)
    this.button.setAttribute('aria-haspopup', 'dialog')
    this.dialog.className = 'lake-detail'
    this.dialog.setAttribute('aria-labelledby', 'lake-title')
    this.dialog.innerHTML = `<header><strong id="lake-title">${t('Lake', 'Озеро')}</strong><button aria-label="${t('Close', 'Закрыть')}">${icon('close')}</button></header>
      <p></p><div class="lake-days"></div><p class="lake-snow"></p><p class="lake-rain"></p><small></small>`
    this.button.onclick = () => this.dialog.showModal()
    this.dialog.querySelector('button')!.onclick = () => this.dialog.close()
    root.querySelector('.w-house')!.after(this.button, this.dialog)
  }

  update(lake: LakeState) {
    if (this.last === lake) return
    this.last = lake
    const label =
      lake.ice === 0
        ? t('Open water', 'Открытая вода')
        : lake.ice === 1
          ? t('Full ice cover', 'Сплошной лёд')
          : lake.ice < 0.4
            ? t('Ice near the shore', 'Лёд у берегов')
            : t('Partial ice cover', 'Частичный ледостав')
    this.dialog.querySelector('strong')!.textContent = label
    this.dialog.querySelector('p')!.textContent = lake.hours
      ? t('Daily average temperature', 'Средняя температура за сутки')
      : t('Preview based on the selected scene temperature', 'Демонстрация по температуре выбранной сцены')
    const chart = this.dialog.querySelector<HTMLElement>('.lake-days')!
    chart.hidden = !lake.hours
    const range = Math.max(5, ...lake.daily.map((v) => Math.abs(v ?? 0)))
    chart.innerHTML = lake.daily
      .map((v, i) => {
        const size = v === null ? 0 : Math.max(2, (Math.abs(v) * 32) / range)
        return `<div><b>${v === null ? '·' : Math.round(v) + '°'}</b><span><i class="${v !== null && v > 0 ? 'warm' : 'cold'}" style="height:${size}px"></i></span>${i === 6 ? t('Now', 'Сейчас') : '−' + (6 - i) + t(' d', ' д.')}</div>`
      })
      .join('')
    const snow = lake.snow
    const snowLabel = this.dialog.querySelector<HTMLElement>('.lake-snow')!
    snowLabel.hidden = !snow.observedHours
    snowLabel.textContent =
      t('Snowfall over ', 'Выпало снега за ') +
      snow.observedHours +
      t(' h · ', ' ч · ') +
      snow.snowfallCm.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) +
      t(' cm', ' см') +
      (snow.drip > 0 ? t(' · Melting snow', ' · Капель') : '')
    const rainLabel = this.dialog.querySelector<HTMLElement>('.lake-rain')!
    const n = lake.nature
    rainLabel.hidden = !n.rainHours || !lake.hours
    rainLabel.textContent =
      t('Rain over ', 'Дождь за ') +
      n.rainHours +
      t(' h · ', ' ч · ') +
      n.rainfallMm.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) +
      t(' mm', ' мм') +
      (n.puddles > 0.04 ? t(' · Puddles on the shore', ' · Лужи на берегу') : '')
    this.dialog.querySelector('small')!.textContent = lake.hours
      ? t('Hours recorded this week · ', 'Учтено часов за неделю · ') +
        lake.hours +
        t(' of 168. Recent temperatures count more. Ice cover is illustrative.', ' из 168. Недавние температуры влияют сильнее. Рисунок льда условный.')
      : t('In live weather, the lake reflects up to seven days of freezing and thawing.', 'В реальной погоде озеро учитывает до семи суток морозов и оттепелей.')
  }
}
