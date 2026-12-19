import { celebrations } from './celebrations.ts'
import { tree, wire } from './lighting.ts'

// Передний план строится один раз. Все координаты заданы для окна 380 × 620.
function conifer(x: number, y: number, h: number, ornaments = ''): string {
  let branches = ''
  let caps = ''
  for (let i = 0; i < 12; i++) {
    const w = 3 + 1.6 * i
    const top = i * 7.2
    // Снег лежит на верхней стороне ветвей, просветы между ними остаются тёмными.
    for (const sign of [-1, 1]) {
      const edge = w * sign
      const lip = top + 18
      caps += `M${edge} ${lip}l${-edge * 0.51} -8 ${edge * 0.08} 4 ${-edge * 0.12} 1Z`
    }
    branches += `M0 ${top} l${w * 0.52} 10 -2 -.6 L${w} ${top + 18} l${-w * 0.45} -2 1 2 L0 ${top + 16} l${-w * 0.6} 3 1 -3 L${-w} ${top + 18} l${w * 0.55} -9 -2 1Z`
  }
  return `<g>
    <g transform="translate(${x} ${y - h}) scale(${h / 100})"><path d="M-1 15h2v85h-2Z${branches}"/><path class="snow-caps" d="${caps}"/></g>
    ${ornaments}
  </g>`
}

function grove(coords: number[][], decoratedX?: number): string {
  // Четыре небольших слоя. Опорная линия каждого скрыта за берегом.
  return [false, true].map(right => {
    const base = decoratedX ? (right ? 318 : 314) : (right ? 289 : 277)
    const trees = coords.filter(([x]) => (x! > 190) === right)
      .map(([x, y, h]) => conifer(x!, y!, h!, x === decoratedX ? treeOrnaments() : '')).join('')
    // Движется только компактная текстура своей части леса. Оставляем
    // запас за краем окна для веток, которые ветер заносит в кадр.
    const left = right ? 248 : -36
    return `<div class="conifer-sway" style="left:${left / 380 * 100}%;transform-origin:0 ${(base - 146) / 200 * 100}%">
      <svg class="landscape" viewBox="${left} 146 168 200" preserveAspectRatio="none">${trees}</svg>
    </div>`
  }).join('')
}

function stringLights(): string {
  return tree.map(({ x, y, color }) => `<circle cx="${x}" cy="${y}" r="1.45" fill="${color}"/>`).join('')
}

function garland(): string {
  const bulbs = wire
    .map(
      ({ x, y, color }) =>
        `<g transform="translate(${x},${y - 4})"><path stroke="#303d47" d="M0 0v3"/><ellipse cy="4" rx="1.6" ry="2.3" fill="${color}"/><circle cy="4" r=".9" fill="#fff9dc"/></g>`,
    )
    .join('')
  return `<path fill="none" stroke="#162634" stroke-width="1.2" d="M0 1q47 14 95 0 47 14 95 0 47 14 95 0 47 14 95 0"/>
    <g class="bulbs">${bulbs}</g>
    <path d="M49 255l12-12 10 12h21" stroke="#ffe1a1" stroke-width="2" stroke-linecap="round" stroke-dasharray=".3 4" fill="none"/>`
}

function treeOrnaments(): string {
  return `<g class="festive">
      <g class="tree-lights">${stringLights()}</g>
      <path class="tree-star" fill="#fff1ac" d="M345 191l2 6 6 .5-5 4 2 6-5-4-5 4 2-6-5-4 6-.5Z"/>
    </g>
    <g class="ornament" transform="translate(345 202)">
      <path class="hearts" fill="#ff8499" d="M0 8C-22-5-5-15 0-6C5-15 22-5 0 8Z"/>
      <g class="spring" fill="#ffc4d5">${[0, 72, 144, 216, 288].map((a) => `<ellipse transform="rotate(${a})" cy="-5" rx="3.6" ry="5"/>`).join('')}<circle r="3" fill="#ffdb72"/></g>
      <g class="halloween"><ellipse rx="10" ry="8" fill="#ff9438"/><path d="M-7 0l3-4 3 4M7 0 4-4 1 0M-5 2Q0 8 5 2" fill="#2a1729"/></g>
    </g>`
}

export function landscape(): string {
  const layer = '<svg class="landscape" viewBox="0 0 380 620" preserveAspectRatio="none">'
  return `<div class="landscape landscape-sway" aria-hidden="true">
    <div class="landscape far-trees">${grove([
      [1, 279, 85],
      [12, 276, 58],
      [21, 275, 63],
      [32, 275, 40],
      [42, 278, 61],
      [50, 274, 32],
      [77, 280, 44],
      [87, 277, 27],
      [95, 279, 31],
      [100, 278, 21],
      [109, 278, 20],
      [307, 287, 30],
      [320, 292, 45],
      [329, 291, 55],
      [355, 290, 52],
      [366, 290, 88],
      [378, 280, 122],
    ])}
    ${layer}<path d="M0 265Q62 260 124 278L76 281 0 287ZM380 272L282 288 380 298Z"/></svg></div>
    ${layer}<g class="cabin">
      <path fill="#382f36" d="M51 267v-13l10-10 28 10v13Z"/>
      <path fill="#101e2b" d="M61 243h22l10 12H71Z M78 240h4v9h-4Z"/>
      <path class="roof" d="M47 255l13-14h24l10 13H71l-10-10-11 12Z"/>
      <g class="roof-pack">
        <path class="roof-sheet" d="M47 255L60 241H84L94 254Q89 256 84 254T71 255L61 244 49 256Z"/>
        <path class="roof-ridge" d="M48 254L60 241Q67 240 73 241T84 241L93 253"/>
        <path fill="#ecfaff" d="M71 253Q75 251 77 253T85 252Q90 251 94 254Q88 255 84 254T71 255Z"/>
      </g>
      <path d="M52 264h37M52 262h37M52 256h15m-14-3h13" stroke="#957054" stroke-width=".65"/>
      <path d="M69 266v-10h4v10" fill="#201d28"/>
      <path d="M48 267h44m-43 2h47" stroke="#121d2b" stroke-width="1.5"/>
      <path class="windows" d="M56 256h3v5h-3Zm5 0h3v5h-3Zm14 1h4v5h-4Zm7 0h4v5h-4Z"/>
    </g></svg>
    <div class="landscape near-trees">
      ${layer}<path d="M0 260Q35 262 76 295L154 316H230L300 303 380 272V375H0Z"/></svg>
      ${grove([
        [0, 320, 148],
        [16, 303, 98],
        [29, 307, 65],
        [43, 309, 83],
        [55, 314, 45],
        [69, 317, 54],
        [82, 320, 39],
        [99, 322, 36],
        [113, 324, 26],
        [285, 329, 36],
        [304, 329, 56],
        [323, 321, 81],
        [345, 318, 119],
        [365, 321, 91],
        [380, 315, 144],
      ], 345)}
    </div>
    ${layer}<g class="nature-still"></g>
    ${celebrations()}
  </svg></div><svg class="landscape garland festive" viewBox="0 0 380 620" preserveAspectRatio="none" aria-hidden="true">${garland()}</svg>`
}
