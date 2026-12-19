import { spaceArt } from './space.ts'
// Статичные векторные украшения используют ту же сетку, что и пейзаж.
function burst(cx: number, cy: number, r: number, color: string) {
  const sparks = Array.from({ length: 18 }, (_, i) => {
    const ang = i * 20
    const length = r * (i % 2 ? 0.78 : 1)
    return `<g transform="rotate(${ang})"><path d="M0 ${length * 0.32}v${length * 0.42}" stroke="${color}" stroke-width="1.2" stroke-linecap="round"/><circle cy="${length}" r="1" fill="#ffedc0"/></g>`
  })
  return `<g transform="translate(${cx} ${cy})">${sparks.join('')}</g>`
}

function petals() {
  return Array.from({ length: 18 }, (_, i) => {
    const x = (i * 73) % 385,
      y = 205 + Math.sin(i * 18) * 10 + Math.abs(190 - x) * 0.27
    return `<path transform="translate(${x} ${y}) rotate(${i * 31})" fill="${i % 2 ? '#ffb8cf' : '#ffe6ed'}" d="M0 0q4-6 8-3Q7 2 0 0Z"/>`
  }).join('')
}

function earthDay(): string {
  return `<defs>
    <radialGradient id="earth-day-halo">
      <stop offset=".46" stop-color="#94e5bc" stop-opacity=".34"/>
      <stop offset="1" stop-color="#72cfa4" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="earth-day-water" cx=".29" cy=".23" r=".86">
      <stop stop-color="#7fe7d3"/><stop offset=".48" stop-color="#278f94"/>
      <stop offset=".82" stop-color="#195e70"/><stop offset="1" stop-color="#143c53"/>
    </radialGradient>
    <linearGradient id="earth-day-land" x2=".88" y2="1">
      <stop stop-color="#e5f4af"/><stop offset=".5" stop-color="#a2d883"/><stop offset="1" stop-color="#44866d"/>
    </linearGradient>
    <linearGradient id="earth-day-leaf-fill" x2=".9" y2="1">
      <stop stop-color="#d4ed95"/><stop offset=".6" stop-color="#68b874"/><stop offset="1" stop-color="#327967"/>
    </linearGradient>
    <clipPath id="earth-day-disc"><circle r="43"/></clipPath>
    <g id="earth-day-leaf">
      <path d="M0 0C2-12 9-16 25-17 24-7 17 1 0 0Z" fill="url(#earth-day-leaf-fill)"/>
      <path d="M.5-.4Q10-8 21-14M7-5q6 1 10-1m-5-3 2-4" fill="none" stroke="#e6f3ba" stroke-linecap="round" stroke-width=".65" opacity=".72"/>
    </g>
  </defs>
  <g class="earth-day" transform="translate(294 151)">
    <circle r="66" fill="url(#earth-day-halo)"/>
    <g fill="none" stroke="#d4f9d4" stroke-linecap="round">
      <path d="M-49-13A51 51 0 0 1 23-45M48 17A51 51 0 0 1 20 47" stroke-opacity=".76"/>
      <path d="M-55 9A56 56 0 0 0-23 51M28-49A56 56 0 0 1 53-15" stroke-opacity=".42" stroke-dasharray="1 4"/>
    </g>
    <g clip-path="url(#earth-day-disc)">
      <circle r="43" fill="url(#earth-day-water)"/>
      <path d="M-43-13Q-15 0 42-13M-43 12Q-9 25 42 12M-9-43C-28-25-28 26-9 43M9-43C28-25 28 26 9 43" fill="none" stroke="#c1ede2" stroke-width=".6" opacity=".26"/>
      <path fill="url(#earth-day-land)" d="M-43-30l17-7 5 4 7-5 9 3-2 5-9 4 2 6-8 4-2 7 5 4-3 5-7-4-3-7-10-6ZM-22-2l7 2 6 7 11 4-2 9-7 6-4 10-4 1-3-12 1-7-7-9-2-7ZM-4-34l6-8 10-2-2 10-7 6-8-2ZM10-22l7-5 5 1 3-6 9 1 10 7 2 18-9-3-4 2-8-7-5 5-7-2-2 4-6-3 1-7ZM11-7l9 4 8 1-1 11-6 4-5 12-4-1-2-11-6-9 2-8ZM34 15l5-5 8 2 1 11-8 4-8-3ZM-29 40l13-3 12 2 9-2 15 4 5 5h-58Z"/>
      <path d="M-35-24q9 3 20-1m-14 16q9 3 14 0m22-13q10-4 21 1m-8 22q12 5 23 3m-75 16q6 4 16 3" fill="none" stroke="#e9ffea" stroke-linecap="round" stroke-width="1.45" opacity=".48"/>
      <path d="M18-39A43 43 0 0 1-1 43Q34 25 18-39Z" fill="#123a53" opacity=".2"/>
    </g>
    <circle r="43" fill="none" stroke="#b6f5d4" stroke-opacity=".86" stroke-width="1.2"/>
    <path d="M-40-4A40 40 0 0 1-5-40" fill="none" stroke="#f0ffdd" stroke-width="1.45" stroke-linecap="round" opacity=".88"/>
    <g fill="none" stroke="#acd889" stroke-linecap="round" stroke-width="1.6">
      <path d="M-13 53Q-52 50-60 8M5 54Q43 53 58 23"/>
      <path d="M-29 48l-18 2m9-8-8-17m-1 8-15 4m9-15-4-16M26 51l8-14m4 8 19-5m-11-1 5-14m2 7 13-7" stroke-width=".85"/>
    </g>
    <use href="#earth-day-leaf" transform="translate(-25 48) rotate(169) scale(.88)"/>
    <use href="#earth-day-leaf" transform="translate(-41 40) rotate(-78) scale(.75)"/>
    <use href="#earth-day-leaf" transform="translate(-49 32) rotate(183) scale(.65)"/>
    <use href="#earth-day-leaf" transform="translate(-55 21) rotate(-92) scale(.64)"/>
    <use href="#earth-day-leaf" transform="translate(25 52) rotate(-44) scale(.65)"/>
    <use href="#earth-day-leaf" transform="translate(35 46) rotate(0) scale(.82)"/>
    <use href="#earth-day-leaf" transform="translate(46 37) rotate(-55) scale(.62)"/>
    <use href="#earth-day-leaf" transform="translate(54 30) rotate(-11) scale(.62)"/>
  </g>`
}

function mayDay(): string {
  const blooms = [
    [253, 113, 0.94, -28], [274, 131, 1.05, 14], [291, 111, 0.76, 33],
    [308, 146, 1.08, -15], [344, 128, 0.96, 34], [361, 158, 0.82, 8],
    [327, 177, 1.18, 23], [278, 194, 1, -13], [254, 178, 0.72, 36],
    [302, 214, 0.78, 11],
  ]
  return `<defs>
    <linearGradient id="may-day-bark" x2="0" y2="1">
      <stop stop-color="#c89379"/><stop offset=".44" stop-color="#9e6559"/><stop offset="1" stop-color="#4e3d49"/>
    </linearGradient>
    <radialGradient id="may-day-petal" cx=".47" cy=".28" r=".75">
      <stop stop-color="#fff9df"/><stop offset=".56" stop-color="#f9d9c7"/><stop offset="1" stop-color="#e89baa"/>
    </radialGradient>
    <linearGradient id="may-day-leaf-fill" x2="1" y2="1">
      <stop stop-color="#d5ed9d"/><stop offset="1" stop-color="#4a8a63"/>
    </linearGradient>
    <g id="may-day-leaf">
      <path d="M0 0Q4-10 18-13 16-2 0 0Z" fill="url(#may-day-leaf-fill)"/>
      <path d="M1-.5Q7-5 15-10" stroke="#daf0b3" stroke-width=".65" fill="none" stroke-linecap="round"/>
    </g>
    <g id="may-day-blossom">
      ${[0, 72, 144, 216, 288].map((angle) => `<path transform="rotate(${angle})" d="M0 1C-3-1-9-7-7-12Q-6-17-1-15 2-18 5-14C9-9 4-3 0 1Z" fill="url(#may-day-petal)" stroke="#fff2db" stroke-width=".65"/>`).join('')}
      <g fill="none" stroke="#bf627c" stroke-width=".65" opacity=".8">
        <path d="M-2 1-6-3M-1-1-2-6M1-1 4-5M2 1l5 .5M.5 2l2 4M-1 2l-4 2"/>
      </g>
      <circle r="2.1" fill="#c97986"/><circle cx="-2" cy="-5.7" r="1" fill="#efb95f"/>
      <circle cx="4" cy="-5" r="1" fill="#efb95f"/><circle cx="6.5" cy="1.5" r="1" fill="#eaa962"/>
      <circle cx="2" cy="6" r=".9" fill="#fbc885"/><circle cx="-5" cy="4" r=".9" fill="#fbc885"/>
      <circle cx="-5.6" cy="-3" r=".9" fill="#fbc885"/>
    </g>
  </defs>
  <g class="may-day">
    <g fill="none" stroke="url(#may-day-bark)" stroke-linecap="round" stroke-linejoin="round">
      <path d="M387 266Q344 239 322 201T268 142Q257 130 247 113" stroke-width="7"/>
      <path d="M341 227Q323 212 298 207T254 178M324 200q16-25 13-42t7-30M301 179q8-20 3-39t-15-28" stroke-width="3.8"/>
      <path d="M320 211q-11 9-20 2m-10-9-12-10m59-31 23-5m-57-1 7-10m-39 0 4-16m-13 54-15 2m100-39 4-15" stroke-width="1.8"/>
      <path d="M265 138q18 22 37 44t29 33q20 27 50 42" stroke="#d6a48c" stroke-opacity=".54" stroke-width="1.1"/>
    </g>
    <use href="#may-day-leaf" transform="translate(354 240) rotate(-42) scale(1.15)"/>
    <use href="#may-day-leaf" transform="translate(338 223) rotate(104) scale(.93)"/>
    <use href="#may-day-leaf" transform="translate(333 193) rotate(-25) scale(.95)"/>
    <use href="#may-day-leaf" transform="translate(311 188) rotate(192) scale(.9)"/>
    <use href="#may-day-leaf" transform="translate(293 164) rotate(-49) scale(.73)"/>
    <use href="#may-day-leaf" transform="translate(284 198) rotate(204) scale(.68)"/>
    <use href="#may-day-leaf" transform="translate(266 146) rotate(170) scale(.7)"/>
    <use href="#may-day-leaf" transform="translate(343 151) rotate(-45) scale(.71)"/>
    ${blooms.map(([x, y, scale, angle]) => `<use href="#may-day-blossom" transform="translate(${x} ${y}) rotate(${angle}) scale(${scale})"/>`).join('')}
    <g fill="#f2bac3" stroke="#fff0dd" stroke-width=".65">
      <path d="M248 114q-9 0-9-7 6-4 9 7ZM352 134q-2-8 3-10 5 5-3 10ZM248 187q-7 5-12 0 3-6 12 0Z"/>
    </g>
    <g fill="#f9d5cb" opacity=".88">
      <path d="M241 157q-4-8 4-9 3 5-4 9ZM233 201q-4-7 4-9 4 4-4 9ZM282 229q-2-8 5-8 3 5-5 8Z"/>
    </g>
  </g>`
}

export function celebrations(): string {
  return `<g class="celebrate">
    ${spaceArt()}
    ${earthDay()}
    ${mayDay()}
    <g class="victory">${burst(299, 125, 29, '#ffcd7e')}${burst(234, 148, 17, '#ff8174')}
      <path d="M46 238q14-8 29-1v5q-16-6-29 2" fill="#ff9b46"/>
      <path d="M46 240q14-8 29-1" fill="none" stroke="#33211f" stroke-width="2"/>
    </g>
    <g class="country">${burst(316, 142, 19, '#ff8983')}${burst(276, 123, 27, '#ecf7ff')}${burst(233, 151, 16, '#9ed7ff')}
      <path stroke="#cad7e9" stroke-width="1.4" d="M91 266v-43"/>
      <path fill="#fff" d="M91 223q8-3 15 0t14 0v5q-7 3-14 0t-15 0Z"/>
      <path fill="#5483ff" d="M91 228q8-3 15 0t14 0v5q-7 3-14 0t-15 0Z"/>
      <path fill="#ff5e62" d="M91 233q8-3 15 0t14 0v5q-7 3-14 0t-15 0Z"/>
    </g>
    <g class="school" transform="translate(293 153) rotate(19)">
      <path d="M0 0Q-4 37-41 62" fill="none" stroke="#ffe6b3" stroke-width="1"/>
      <path d="M0-26-19-7 0 15 17-7Z" fill="#ffbd50"/>
      <path d="M0-26V15L17-7Z" fill="#eb6a40"/>
      <path d="M-19-7H17L0-26Z" fill="#ffe6a3"/>
      <path d="M-14 32l11-5-1 10ZM-30 49l11-5v11Z" fill="#ff9c4e"/>
    </g>
    <g class="spring">${petals()}</g>
    <g class="hearts" fill="#ff93a7">
      <path d="M84 231c-14-10-3-15 0-9 4-6 13-1 0 9ZM95 215c-9-6-2-10 0-6 2-4 8 0 0 6Z"/>
    </g>
    <g class="halloween" fill="#1c1935">
      ${[0, 1, 2].map((i) => `<path transform="translate(${224 + i * 44} ${129 + 17 * Math.sin(i * 4)}) rotate(${i * 16 - 18}) scale(${0.6 + i * 0.24})" d="M-20-6Q-6-9-3 0L-2-5 0-2 3-5 3 0Q6-9 20-6Q11-4 13 3Q6 0 0 9Q-4 0-13 3Q-11-4-20-6Z"/>`).join('')}
    </g>
    <g class="christmas" stroke="#ffefb6" stroke-width="1" fill="#ffdf82">
      ${[206, 244, 282].map((x, i) => `<g transform="translate(${x} 0)"><path d="M0 6v${i === 1 ? 44 : 26}"/><path transform="translate(0 ${i === 1 ? 50 : 32})" d="M0-9 2-2 8 0 2 2 0 10-2 2-8 0-2-2Z"/></g>`).join('')}
    </g>
  </g><g class="custom-art"></g>`
}
