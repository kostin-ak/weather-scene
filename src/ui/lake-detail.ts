import type { LakeState } from '../scene/lake.ts'
import { icon } from './icons.ts'

export class LakeDetail {
  private last?: LakeState
  private button = document.createElement('button')
  private dialog = document.createElement('dialog')

  constructor(root: HTMLElement) {
    this.button.className = 'w-lake'
    this.button.title = 'Температура и лёд на озере'
    this.button.setAttribute('aria-label', this.button.title)
    this.button.setAttribute('aria-haspopup', 'dialog')
    this.dialog.className = 'lake-detail'
    this.dialog.setAttribute('aria-labelledby', 'lake-title')
    this.dialog.innerHTML = `<header><strong id="lake-title">Озеро</strong><button aria-label="Закрыть">${icon('close')}</button></header>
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
        ? 'Открытая вода'
        : lake.ice === 1
          ? 'Сплошной лёд'
          : lake.ice < 0.4
            ? 'Лёд у берегов'
            : 'Частичный ледостав'
    this.dialog.querySelector('strong')!.textContent = label
    this.dialog.querySelector('p')!.textContent = lake.hours
      ? 'Средняя температура за сутки'
      : 'Демонстрация по температуре выбранной сцены'
    const chart = this.dialog.querySelector<HTMLElement>('.lake-days')!
    chart.hidden = !lake.hours
    const range = Math.max(5, ...lake.daily.map((v) => Math.abs(v ?? 0)))
    chart.innerHTML = lake.daily
      .map((v, i) => {
        const size = v === null ? 0 : Math.max(2, (Math.abs(v) * 32) / range)
        return `<div><b>${v === null ? '·' : Math.round(v) + '°'}</b><span><i class="${v !== null && v > 0 ? 'warm' : 'cold'}" style="height:${size}px"></i></span>${i === 6 ? 'Сейчас' : '−' + (6 - i) + ' д.'}</div>`
      })
      .join('')
    const snow = lake.snow
    const snowLabel = this.dialog.querySelector<HTMLElement>('.lake-snow')!
    snowLabel.hidden = !snow.observedHours
    snowLabel.textContent =
      'Выпало снега за ' +
      snow.observedHours +
      ' ч · ' +
      snow.snowfallCm.toFixed(1).replace('.', ',') +
      ' см' +
      (snow.drip > 0 ? ' · Капель' : '')
    const rainLabel = this.dialog.querySelector<HTMLElement>('.lake-rain')!
    const n = lake.nature
    rainLabel.hidden = !n.rainHours || !lake.hours
    rainLabel.textContent =
      'Дождь за ' +
      n.rainHours +
      ' ч · ' +
      n.rainfallMm.toFixed(1).replace('.', ',') +
      ' мм' +
      (n.puddles > 0.04 ? ' · Лужи на берегу' : '')
    this.dialog.querySelector('small')!.textContent = lake.hours
      ? 'Учтено часов за неделю · ' +
        lake.hours +
        ' из 168. Недавние температуры влияют сильнее. Рисунок льда условный.'
      : 'В реальной погоде озеро учитывает до семи суток морозов и оттепелей.'
  }
}
