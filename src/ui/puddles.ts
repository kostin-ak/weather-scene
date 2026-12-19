// All coordinates are in the landscape's 380 × 620 viewBox. Each basin has a
// different contour. Its reflection stays in world space as the water recedes.
const hollow = `M30 290q8-2 20-1l14-2 16 1 5 2 16 1-4 2-15 1
  q-6 2 7 3l20-1 15 3-8 2-16 1q-8 2 7 3l28 1 9 3-15 2-21-2
  -12 1-17-3 6-3-14-1-10-3 7-2-9-2-19-1-9-2 8-1Z`
const channel = `M234 314l12-3 19-1 4-2-7-2 10-2 19-1 9-2 21 1 7 2-12 1
  -6 2-15-1-13 2 8 2-6 2-23 1-7 2Z`

function basin(id: string, shape: string, x: number, y: number, amount: number, reflection: string) {
  if (amount <= 0) return ''
  const scale = Math.sqrt(amount)
  return `<clipPath id="${id}"><path transform="translate(${x} ${y}) scale(${scale}) translate(-${x} -${y})" d="${shape}"/></clipPath>
    <g clip-path="url(#${id})">
      <rect y="284" width="380" height="34" fill="url(#wet-sky)"/>
      ${reflection}
    </g>`
}

export function pools(water: number): string {
  if (!(water > 0.04)) return ''
  const wet = Math.min(1, water)
  const left = basin('wet-west', hollow, 77, 298, wet, `
    <path fill="#19334c" opacity=".85" d="M24 285H85L78 289 72 289 70 292 66 290 62 291 59 294 58 290 53 292 51 296 46 291 43 298 32 294Z"/>
    <path fill="url(#wet-lamp)" class="pool-light" d="M54 286h27v14H54Z"/>
    <path class="pool-light" stroke="#ffe1a2" stroke-width=".8" d="M59 290h5m8 0h5m-16 2h6m2 1h8m-12 1h4"/>
    <path stroke="#ede5fa" opacity=".55" stroke-width=".65" d="M79 292h11m-11 7h6m14 1h7m-3 7h12"/>
    <g stroke="#f5eaff" stroke-width=".65" opacity=".78" fill="none">
      <ellipse cx="92" cy="299.4" rx="5.4" ry="1.25"/>
      <path d="M86 298q7-2 13 .4m-13 2q4 2 12 .5"/>
    </g>
    <path fill="#1b3348" d="M122 295l-18 4 7 1 17-1ZM125 305l5 3 12 1-5-4Z"/>`)
  const right = basin('wet-east', channel, 282, 305, (wet - .27) / .73, `
    <path fill="#182c40" opacity=".8" d="M276 299l9 7 3-3 6 1 3 3 2-3 6 5 4-6 4 3 4-1 5 4 16-10Z"/>
    <path stroke="#efe3ff" opacity=".65" stroke-width=".7" d="M273 306h10m11-1h9m-44 6h13"/>`)
  return `<g class="pools" opacity="${Math.min(1, (wet - .04) * 6)}">
    <defs>
      <linearGradient id="wet-soil" x2="0" y2="1">
        <stop stop-color="#344356"/><stop offset=".46" stop-color="#243447"/><stop offset="1" stop-color="#0b1c2b"/>
      </linearGradient>
      <linearGradient id="wet-sky" x2="0" y2="1">
        <stop stop-color="#526783"/><stop offset=".43" stop-color="var(--wet-sky, #c0bed4)"/><stop offset="1" stop-color="#7694b7"/>
      </linearGradient>
      <radialGradient id="wet-lamp">
        <stop stop-color="#ffc56d" stop-opacity=".88"/><stop offset="1" stop-color="#ffac58" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <path fill="url(#wet-soil)" d="M0 311L12 301 20 298 23 294Q40 285 56 284L67 282 91 285 110 288 112 293 129 295 137 299 134 302 151 304 165 309 184 312 223 311 248 303 271 301 282 297 307 298 328 295 342 298 347 303 366 309 380 322V328H0Z"/>
    <path fill="#132638" d="M0 309L19 298 32 288 55 286 37 290 54 298 77 301 63 304 86 308 87 312 0 322ZM380 311L361 308L337 297 322 300 336 306 304 308 285 314 380 323Z"/>
    <path fill="none" stroke="#94a4b4" opacity=".34" stroke-width=".8" d="M51 285l20-1 17 2m11 2l6 1m14 7l8 1 7 3m133 3l13-4 25 1m6-1 14-4"/>
    ${left}${right}
    <path fill="#0e1f30" d="M38 300q6-6 12-1l7 1zm17 2q2-3 7-1zm38-9q2-2 6 0zm28 12q4-4 9 0zm157-1q3-4 8-1zm12 7q5-4 10 0z"/>
    <path stroke="#85909e" stroke-width=".8" opacity=".65" fill="none" d="M41 298l4-1 4 1m74 5h4m153-1h4m9 7h4"/>
    <path fill="none" stroke="#5a766d" stroke-width=".8" d="M35 294l3-5m-4 5-2-5m12 1 2-3m5 1-1-3m261 20-1-5m3 5 3-6m4 5 3-3m-190 5 2-3m-4 3-1-3"/>
    <path fill="#132535" d="M24 298l-5-11 7 9-1-14 4 11 6-7-3 7 6-3-4 5 18 3ZM300 310l7-1-3-5 6 4 3-7 1 6 6-5-2 5 12 1Z"/>
  </g>`
}
