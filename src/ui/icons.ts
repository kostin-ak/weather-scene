const paths = {
  location: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  settings:
    'M3 6h4m4 0h10M3 18h10m4 0h4M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0M3 12h12m4 0h2M19 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  gallery:
    'M4 3h16q2 0 2 2v14q0 2-2 2H4q-2 0-2-2V5q0-2 2-2M2 17l6-6 4 4 3-3 7 7M18 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  close: 'M5 5l14 14M5 19 19 5',
  wind: 'M3 8h9a3 3 0 1 0-3-3M2 12h17a2.5 2.5 0 1 0-2.5-2.5M4 16h9a3 3 0 1 1-3 3',
  humidity: 'M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13ZM9 15q0 3 3 3',
  pressure: 'M4 19a10 10 0 1 1 16 0ZM12 15l5-7M6 13h1m5-8v2m6 6h1',
  uv: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  visibility: 'M2 12q10-15 20 0-10 15-20 0ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  dew: 'M14 13V5a3 3 0 0 0-6 0v8a5 5 0 1 0 6 0ZM11 10v7m7-12h3m-3 4h2',
  sunrise: 'M2 18h20M5 21h14M6 18a6 6 0 0 1 12 0M12 9V2m-3 3 3-3 3 3M3 10l2 2m16-2-2 2',
  sunset: 'M2 18h20M5 21h14M6 18a6 6 0 0 1 12 0M12 2v7m-3-3 3 3 3-3M3 10l2 2m16-2-2 2',
  refresh: 'M20 4v6h-6M4 20v-6h6M4 10a8 8 0 0 1 16-1M20 14a8 8 0 0 1-16 1',
}

export function icon(name: keyof typeof paths): string {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
