const aspenOutline = 'M0 0Q-.7-4 1-6.3l-.5-1.2 2-.6-.2-1.4 2.3.1.6-1.5 1.8.5 1.6-1.6 2.3.3 2.8-1.5-.4 3.6-1 1.1.4 1.4-1.3 1 .1 1.4-1.6.8-.5 1.4-1.4.1-1 1.3Q3.4.6 0 0Z'
const mapleOutline = 'M0 0-1-3-3-5.7l3.1.2 1.4-1.7L.8-10l3 1.2 1.2-4 1.6 2 2.9-3.5.5 4.5 2.8-1.2-.9 3.2 2.7.9-2.8 1.9.8 2-3.4.4L7.8-1l-3.6-.7Z'

const symbols = `<defs>
  <linearGradient id="ws-foliage-bark" x1="0" y1="0" x2=".65" y2="1">
    <stop stop-color="#b08a6d"/>
    <stop offset=".46" stop-color="#896653"/>
    <stop offset="1" stop-color="#503c3b"/>
  </linearGradient>
  <linearGradient id="ws-foliage-leaf-sheen" x1=".2" y1="0" x2=".75" y2="1">
    <stop stop-color="#ffe8a2" stop-opacity=".57"/>
    <stop offset=".53" stop-color="#ffcd85" stop-opacity=".06"/>
    <stop offset="1" stop-color="#532d43" stop-opacity=".42"/>
  </linearGradient>
  <radialGradient id="ws-foliage-petal" cx=".3" cy=".18" r=".86">
    <stop stop-color="#fff7e0"/>
    <stop offset=".5" stop-color="#f8dfcf"/>
    <stop offset="1" stop-color="#db91a6"/>
  </radialGradient>
  <g id="ws-foliage-aspen">
    <path d="${aspenOutline}" fill="currentColor"/>
    <path d="${aspenOutline}" fill="url(#ws-foliage-leaf-sheen)"/>
    <path d="M-2 1.7Q5-4.5 11.2-10.8M3.8-3.6l.3-4.2m2 2.2 4.2.3M7.6-7.3l.6-2.9" stroke="#ffefbc" stroke-opacity=".57" stroke-width=".5" stroke-linecap="round" fill="none"/>
  </g>
  <g id="ws-foliage-maple">
    <path d="${mapleOutline}" fill="currentColor"/>
    <path d="${mapleOutline}" fill="url(#ws-foliage-leaf-sheen)"/>
    <path d="M-2 1.7 3-2.2 8-10.7M3-2.3l-1-5.2m1.5 4.6 7.4-3.1" stroke="#ffefbc" stroke-opacity=".59" stroke-width=".5" stroke-linecap="round" fill="none"/>
  </g>
  <g id="ws-foliage-spring-leaf">
    <path d="M0 0Q3-8 12-9 10-1 0 0Z" fill="#9ac38a"/>
    <path d="M0 0Q5-4 10-7" stroke="#e9efb4" stroke-width=".55" stroke-linecap="round" fill="none"/>
  </g>
  <g id="ws-foliage-blossom">
    <g fill="url(#ws-foliage-petal)" stroke="#ffeada" stroke-width=".35">
      <path d="M0 .4Q-4.6-1.4-4-4.6-3.6-6.4-1.7-5.9-.5-7.5.9-6.1 2.4-4.7 0 .4Z"/>
      <path d="M0 .2Q1-5 3.7-4.6 6.4-4.8 5.4-2.3 7-.1 4.6 1.3 2.7 2 0 .2Z"/>
      <path d="M.2 .2Q5.4.5 4.8 3.8 4.1 5.7 2.3 4.6.5 6.1-.6 4.5-1.8 3 .2.2Z"/>
      <path d="M.2 .1Q.8 4.3-2.6 4.6-4.6 4.2-4.2 2.6-6.2 1.7-4.9-.4-3.5-2.1.2.1Z"/>
    </g>
    <path d="M0 0l-2.2-2.1M0 0l1-2.7M0 0l2.8-1M0 0l1.4 2M0 0l-2.2 1.5" fill="none" stroke="#a55768" stroke-width=".51" stroke-linecap="round"/>
    <circle cx=".12" cy=".1" r="1" fill="#dba36b"/>
    <circle cx="-.9" cy="-1" r=".53" fill="#ffe1a3"/>
  </g>
  <g id="ws-foliage-spray">
    <path d="M-1 5Q2 2 1-3m0 6 6-4m-7 6-5-2" fill="none" stroke="#9f9d6a" stroke-width=".65" stroke-linecap="round"/>
    <use href="#ws-foliage-blossom" transform="translate(1 -2) rotate(-16) scale(.85)"/>
    <use href="#ws-foliage-blossom" transform="translate(6 -1) rotate(21) scale(.61)"/>
    <path d="M-3.8 3.7Q-8 3.2-6.5.1-4.2-.5-3.8 3.7Z" fill="#d393a1" stroke="#ffe4d5" stroke-width=".35"/>
  </g>
</defs>`

const branchPaths = {
  right: [
    'M386 164C373 158 362 152 351 141 337 126 323 113 308 110',
    'M372 156Q348 145 332 151L316 153M354 143Q354 134 361 126T367 112M341 131Q331 115 334 101M328 120Q313 124 302 120',
    'M379 159q-10-9-9-19m-9 10q-5 9-14 12m-13-11q-7-5-12-5m35-16 13-5m-36-14 6-9m-16 15-11-9',
    'M385 161q-18-8-29-19c-16-15-29-27-43-31',
  ],
  left: [
    'M-5 303Q4 285 7 268C11 253 11 234 17 217',
    'M-1 284Q16 273 21 256T37 229M8 264Q3 248 4 234M12 246Q22 241 26 227M18 265q11-1 17-10M5 275q8 3 16-1',
    'M3 277l-3-14m15-7 11-7m-4-6 10-2m-24 12 6-23m10 32 12 1',
    'M-.5 293q8-18 11-36 2-19 6-29',
  ],
} as const

function bark(side: keyof typeof branchPaths): string {
  const [trunk, limbs, twigs, highlight] = branchPaths[side]
  return `<g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="${trunk}" stroke="url(#ws-foliage-bark)" stroke-width="4.2"/>
    <path d="${limbs}" stroke="url(#ws-foliage-bark)" stroke-width="2.15"/>
    <path d="${twigs}" stroke="#967757" stroke-width=".8"/>
    <path d="${highlight}" stroke="#d5b186" stroke-width=".75" opacity=".52"/>
  </g>`
}

const branches = { left: bark('left'), right: bark('right') }

const palette = ['#e9b061', '#c97147', '#b8584b', '#f2cb76', '#d78a48', '#ae623e'] as const

type Placement = readonly [x: number, y: number, angle: number, scale: number]
type Leaf = readonly [...Placement, tone: number, maple?: boolean]

const springSprays: readonly Placement[] = [
  [307, 110, -38, .70], [314, 117, 11, .80], [302, 120, -22, .58],
  [322, 127, -29, .55], [334, 101, 24, .72], [338, 108, 43, .75],
  [333, 151, -116, .83], [319, 152, -54, .70], [346, 161, 28, .69],
  [354, 136, 17, .84], [362, 125, 52, .72], [367, 113, 14, .76],
  [367, 143, 56, .68], [378, 154, 87, .57],
  [17, 217, 21, .66], [13, 231, -8, .59], [4, 236, -41, .66],
  [27, 225, 19, .82], [33, 233, 46, .52], [38, 229, 34, .62],
  [25, 248, 0, .69], [35, 254, 52, .62], [20, 273, 85, .51],
]

const springLeaves: readonly Placement[] = [
  [310, 112, 186, .67], [326, 121, 15, .61], [335, 111, 170, .73],
  [326, 151, 117, .70], [353, 138, -45, .69], [360, 131, 18, .87],
  [371, 154, -40, .63], [18, 222, -67, .49], [17, 243, -21, .64],
  [29, 240, 4, .67], [25, 261, 62, .73], [12, 268, 169, .67],
]

const autumnLeaves: readonly Leaf[] = [
  [308, 110, 179, .78, 2, true], [312, 112, 272, .67, 3], [316, 115, -22, .78, 0],
  [302, 119, 208, .55, 1], [314, 123, 105, .64, 5], [323, 121, 266, .74, 4, true],
  [334, 102, -61, .69, 3], [336, 106, 35, .73, 2], [333, 111, 226, .66, 1, true],
  [332, 125, 103, .74, 0], [340, 129, 35, .91, 4, true], [345, 135, -29, .68, 5],
  [323, 146, 218, .79, 0], [316, 153, 216, .64, 2], [327, 152, 116, .7, 1, true],
  [337, 150, 244, .75, 3], [343, 151, 103, .67, 4], [347, 162, 105, .56, 0],
  [357, 135, 1, .82, 2, true], [355, 133, 253, .67, 0], [364, 126, 38, .70, 4],
  [364, 117, -34, .72, 1, true], [367, 112, 16, .53, 3], [369, 141, -14, .75, 0],
  [368, 148, 101, .70, 2, true], [371, 153, 48, .68, 5], [377, 157, 130, .60, 3],
  [5, 237, 223, .62, 0], [14, 231, 180, .56, 4, true], [17, 218, -32, .64, 3],
  [12, 239, 294, .53, 5], [16, 244, 26, .65, 2], [26, 229, -24, .66, 1, true],
  [28, 239, 11, .60, 0], [36, 230, 21, .55, 4], [28, 249, 105, .62, 2, true],
  [5, 252, 200, .65, 4], [13, 263, 153, .69, 1, true], [34, 256, 44, .63, 3],
  [20, 266, 145, .58, 2], [20, 273, 66, .62, 5],
]

const litterLeaves: readonly Leaf[] = [
  [5, 300, 111, .56, 5], [13, 307, 169, .61, 4], [21, 301, 46, .49, 2, true],
  [28, 309, 27, .55, 3], [36, 312, 218, .57, 1], [44, 309, -45, .41, 5],
  [51, 314, 54, .53, 0, true], [64, 316, 16, .39, 1],
  [318, 316, 119, .43, 5], [329, 311, 106, .52, 1], [344, 313, 162, .62, 4, true],
  [351, 307, 231, .44, 3], [358, 303, 39, .47, 5], [366, 312, 29, .58, 2],
  [375, 304, 122, .46, 0, true], [380, 297, 160, .47, 4],
]

function place(symbol: string, [x, y, angle, scale]: Placement): string {
  return `<use href="#ws-foliage-${symbol}" transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})"/>`
}

function leaf([x, y, angle, scale, tone, maple]: Leaf, flat = false): string {
  const symbol = maple ? 'maple' : 'aspen'
  const flatten = flat ? ' scale(1 .49)' : ''
  return `<use href="#ws-foliage-${symbol}" color="${palette[tone]}" transform="translate(${x} ${y})${flatten} rotate(${angle}) scale(${scale})"/>`
}

// При слабом цветении раскрывается часть почек. Расположение каждой почки
// постоянно, поэтому при изменении температуры она не перескакивает на другую ветку.
function density<T>(items: readonly T[], amount: number, render: (item:T)=>string):string {
  if(amount<=0)return ''
  return items.map((item,i)=>((i*0.618034)%1)<amount?render(item):'').join('')
}

function strength(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
}

function layer(name: string, opacity: number, art: string): string {
  return opacity > 0 ? `<g class="ws-foliage-${name}" opacity="${opacity.toFixed(3)}">${art}</g>` : ''
}

/** Статические детали по краям пейзажа в координатах 380 × 620. */
export function foliage(bloom: number, autumn: number, litter: number = autumn): string {
  bloom = strength(bloom)
  autumn = strength(autumn)
  litter = strength(litter)
  if (bloom === 0 && autumn === 0 && litter === 0) return ''

  const canopy = bloom > 0 || autumn > 0 ? (['left', 'right'] as const).map((side) => {
    const onSide = (x: number): boolean => (x < 190) === (side === 'left')
    const blooms = density(springLeaves, bloom, (p) => onSide(p[0]) ? place('spring-leaf', p) : '')
      + density(springSprays, bloom, (p) => onSide(p[0]) ? place('spray', p) : '')
    const crown = density(autumnLeaves, autumn, (p) => onSide(p[0]) ? leaf(p) : '')
    return `<g class="foliage-sway foliage-sway-${side}">
      ${layer('branches', Math.min(1, Math.max(bloom, autumn) * 4), branches[side])}
      ${layer('autumn', Math.min(1, autumn * 3), crown)}
      ${layer('bloom', Math.min(1, bloom * 3), blooms)}
    </g>`
  }).join('') : ''
  const carpet = density(litterLeaves, litter, (item) => leaf(item, true))
  return symbols + canopy + layer('litter', Math.min(.9, litter * 2), carpet)
}
