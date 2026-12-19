// Статические иллюстрации в координатах виджета. Градиенты не требуют покадрового JS.
export function spaceArt() {
  return `<defs>
    <linearGradient id="hull">
      <stop stop-color="#9daeb8"/><stop offset=".22" stop-color="#fffef2"/><stop offset=".5" stop-color="#e6ebef"/><stop offset=".84" stop-color="#788698"/><stop offset="1" stop-color="#384763"/>
    </linearGradient>
    <linearGradient id="jet" x2="0" y2="1">
      <stop stop-color="#fff"/><stop offset=".24" stop-color="#fffbd5"/><stop offset=".53" stop-color="#ffb042"/><stop offset="1" stop-color="#f86b25" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="trail" x2="0" y2="1">
      <stop stop-color="#ffe1b5" stop-opacity=".65"/><stop offset="1" stop-color="#ffe4d3" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="flare"><stop stop-color="#ffed93"/><stop offset=".35" stop-color="#ff9c44" stop-opacity=".64"/><stop offset="1" stop-color="#f34a21" stop-opacity="0"/></radialGradient>
    <radialGradient id="orbit" cx=".9" cy=".8" r=".92">
      <stop stop-color="#284576"/><stop offset=".48" stop-color="#0c1935"/><stop offset="1" stop-color="#040a18"/>
    </radialGradient>
    <radialGradient id="globe" cx=".28" cy=".27" r=".76">
      <stop stop-color="#62d5ff"/><stop offset=".5" stop-color="#246fcd"/><stop offset=".88" stop-color="#112454"/><stop offset="1" stop-color="#060c22"/>
    </radialGradient>
    <linearGradient id="dust" x2=".1" y2="1"><stop stop-color="#caced7"/><stop offset=".58" stop-color="#82899e"/><stop offset="1" stop-color="#3b4966"/></linearGradient>
    <linearGradient id="foil" x2=".85" y2=".4"><stop stop-color="#fff3ad"/><stop offset=".42" stop-color="#ffb536"/><stop offset="1" stop-color="#9e5420"/></linearGradient>
  </defs>
  <g class="space" transform="translate(292 115) rotate(29)">
    <path fill="url(#trail)" d="M-6 52Q-10 74-17 83Q-22 87-20 93Q-28 95-26 106Q-37 113-33 121L-42 142H42Q37 121 30 115Q30 107 24 101Q26 92 18 86Q10 72 6 52Z"/>
    <ellipse cy="50" rx="38" ry="40" fill="url(#flare)"/>
    ${[-9, 0, 9].map((x) => `<path transform="translate(${x} 37)" fill="url(#jet)" d="M-3 0Q-6 9-1 24L0 34 3 18 4 20 3 0Z"/>`).join('')}
    <path fill="url(#hull)" d="M0-51Q-6-44-6-37V-20L-4-17V-8L-7 8V34H7V8L4-8V-17L6-20V-37Q6-44 0-51"/>
    <path d="M0-51V-56M-6-34H6M-6-21H6M-4-8H4M-6 4H6" stroke="#49566a" stroke-width=".85"/>
    <path fill="#d34b32" d="M-6-26H6v2H-6ZM-7 29H7v4H-7Z"/>
    <path stroke="#192c48" stroke-width="1.3" d="M-4-17H4L-4-12H4L-4-17"/>
    ${[-1, 1]
      .map(
        (sign) => `<g transform="scale(${sign} 1)">
      <path d="M4-7L12 15 15 34H5Z" fill="url(#hull)"/>
      <path d="M13 25L18 34H13Z" fill="#697688"/>
      <path d="M5 29H14L15 33H5Z" fill="#db6541"/>
      <path d="M6 34H13L14 38H5Z" fill="#252c41"/>
      <path d="M6 38H13" stroke="#ffdf82"/>
    </g>`,
      )
      .join('')}
    <path d="M0-2L5 25 4 35H-4L-5 25Z" fill="url(#hull)"/>
    <path fill="#c54f32" d="M-5 29H5V33H-5Z"/><path d="M-3 35H3L4 38H-4Z" fill="#22293a"/>
  </g>
  <g class="moon">
    <path fill="url(#orbit)" d="M0 0H380V320H0Z"/>
    ${Array.from({ length: 102 }, (_, i) => `<circle cx="${(i * 197) % 379}" cy="${(i * i * 37) % 211}" r="${i % 9 === 0 ? 1 : 0.55}" fill="#deefff" opacity="${0.22 + (i % 6) * 0.12}"/>`).join('')}
    <g transform="translate(269 98) rotate(-23)">
      <circle r="31" fill="url(#globe)" stroke="#76dfff" stroke-width=".8"/>
      <path fill="#99c5ae" d="M-28-11Q-22-28-5-30L5-25-2-21-1-15-9-12-13-6-19-9ZM-15-4L-7-8 2-3 11-1 5 8-1 8-5 20-10 16-9 8-17 3Z"/>
      <path fill="none" stroke="#e7faff" stroke-linecap="round" d="M-26-14Q-16-10-11-17T14-20M-30-4Q-24 3-13-3T6-7M-19 16Q-12 22 1 15T20 15M-17 23L-1 25" stroke-width="2.4"/>
      <path fill="#071029" opacity=".65" d="M6-30A31 31 0 0 1 0 31Q24 4 6-30"/>
      <path d="M-31 0A31 31 0 0 1 12-29" stroke="#cbf8ff" stroke-width="1.7" fill="none"/>
    </g>
    <path fill="#727e97" d="M0 205L39 219 102 211 132 216 177 197 194 202 225 192 262 206 329 193 371 171 380 172V270H0Z"/>
    <path fill="#374560" d="M0 203L88 221 178 197 144 217 221 195 197 212 272 207 371 171 341 195 380 187V249H0Z"/>
    <path fill="url(#dust)" d="M0 225Q95 205 194 221T380 202V329H0Z"/>
    <path fill="#515e78" d="M0 239L164 224 63 241 123 238 0 258ZM380 232L272 249 364 240 308 250 380 246Z"/>
    ${[
      [46, 269, 30],
      [343, 269, 18],
      [156, 241, 12],
      [35, 230, 6],
      [158, 304, 38],
      [359, 224, 10],
      [107, 252, 5],
    ]
      .map(
        ([x, y, r]) =>
          `<g transform="translate(${x} ${y}) scale(${r} ${r! * 0.21})"><ellipse rx="1" ry="1" fill="#c6ccd6"/><path d="M-1 0Q0-2 1 0Q0-.5-.65.65Z" fill="#38465d"/></g>`,
      )
      .join('')}
    ${Array.from({ length: 82 }, (_, i) => `<path transform="translate(${(i * 89) % 380} ${222 + ((i * i * 31) % 93)}) scale(${0.3 + (i % 5) * 0.2})" fill="#414d65" d="M-2 0L0-1 5 0Z"/>`).join('')}
    ${lander()}
    ${explorer()}
  </g>`
}

function lander() {
  return `<g transform="translate(277 219)">
    <path fill="#18253e" d="M-40 36L-12 28 23 25 101 33 39 37 60 42Z"/>
    <g stroke="#d3dae4" stroke-width="2" fill="none"><path d="M-18 3L-39 36 -8 12M19 2L39 36 8 12M0 7L-7 40M-17-19L-29-44M12-24V-53"/></g>
    <path fill="#f0f1f6" d="M-39-39Q-26-31-20-51Z"/><path d="M-30-44L-38-52M7-48H17" stroke="#f2f5ff"/>
    <path d="M-8 15H8L13 26H-12Z" fill="#282a39"/>
    <path d="M-25-4H24V15L10 21H-13L-25 16Z" fill="url(#foil)"/>
    <path fill="#844220" d="M9-4L20 13 24-3V16L9 21ZM-21 1L-14 16-25 11Z"/>
    <path d="M-17-3L-11 17 1 1 9 17 21 2M-16 4L14 14" stroke="#ffe79a" stroke-width="1" fill="none"/>
    <path d="M-22-4L-24-22-15-36H10L22-27V-7L12-3Z" fill="#eef3f7"/>
    <path d="M3-36L18-33 27-21 21-5H5L11-22Z" fill="#647188"/>
    <path d="M-22-25L-11-27-7-18H-22ZM-2-27L7-25 8-18H0Z" fill="#10182b"/>
    <path fill="#a6b2bf" d="M-15-15H-2V-5H-15Z"/>
    <path fill="#eca443" d="M-45 34H-33V37H-45ZM33 34H45V37H33ZM-13 39H-2V42H-13Z"/>
    <path d="M-10-4L-17 32M-3-4L-10 32${Array.from({ length: 8 }, (_, i) => 'M' + (-10 - i * 0.8) + ' ' + i * 4 + 'h7').join('')}" stroke="#394053" fill="none"/>
  </g>`
}

function explorer() {
  return `<g transform="translate(143 254)">
    ${Array.from({ length: 20 }, (_, i) => `<ellipse transform="translate(${82 - i * 4 + 6 * Math.sin(i * 0.4)} ${4 + i * 1.6 + (i % 2) * 4}) rotate(-20)" rx="2" ry="1" fill="#394761"/>`).join('')}
    <path fill="#17253c" d="M-19 31L9 29 73 38 51 41Z"/>
    <path d="M-26 30V-38" stroke="#e1ebf9" stroke-width="1.7"/>
    <path d="M-25-37Q-13-41 2-36V-23Q-13-28-25-24Z" fill="#edf4ff"/>
    <path fill="#3666c2" d="M-17-27L-12-36-7-28-12-31Z"/>
    <rect x="-16" y="-9" width="21" height="23" rx="3" fill="#8291a7"/>
    <path d="M-6 7L-11 26M5 7L10 26" stroke="#e0eaf4" stroke-width="10"/>
    <path d="M-16 26H-6V32H-18ZM6 26H14L19 31H6Z" fill="#505c70"/>
    <path d="M-7-5L-16-1-25-12M8-5L16 7" stroke="#ecf5ff" fill="none" stroke-width="7" stroke-linecap="round"/>
    <rect x="-10" y="-10" width="21" height="23" rx="5" fill="#f6f8ff"/>
    <path d="M-7-5H5V4H-7Z" fill="#7e91a9"/><path stroke="#d65636" stroke-width="2" d="M-13 16L-5 18M4 18L13 16M10 3L16-1"/>
    <circle cy="-17" r="12" fill="#e9f2ff"/>
    <rect x="-8" y="-24" width="18" height="14" rx="6" fill="#573223"/>
    <path d="M-7-16Q-8-26 6-22L9-17Q2-20-7-16" fill="url(#foil)"/>
    <path d="M-5-20L0-22" stroke="white" stroke-width="1.4"/>
  </g>`
}
