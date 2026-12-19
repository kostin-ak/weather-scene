export const themes: Record<string, string> = {
  auto: 'По календарю',
  plain: 'Без декора',
  newyear: 'Новый год',
  christmas: 'Рождество',
  hearts: 'День влюблённых',
  spring: '8 Марта',
  space: 'День космонавтики',
  'earth-day': 'День Земли',
  'may-day': 'Праздник Весны и Труда',
  victory: 'День Победы',
  country: 'День России',
  moon: 'Высадка на Луну',
  school: 'День знаний',
  halloween: 'Хэллоуин',
}
export type Theme = string

export function calendarTheme(date: Date): Theme {
  const md = 100 * (date.getUTCMonth() + 1) + date.getUTCDate()
  if ((md >= 1224 && md <= 1226) || (md >= 106 && md <= 108)) return 'christmas'
  if (md >= 1215 || md <= 105 || md === 113 || md === 114) return 'newyear'
  const dates: Record<number, string> = {
    214: 'hearts',
    308: 'spring',
    412: 'space',
    422: 'earth-day',
    501: 'may-day',
    509: 'victory',
    612: 'country',
    720: 'moon',
    901: 'school',
    1031: 'halloween',
  }
  return dates[md] ?? 'plain'
}

export function seasonFor(date: Date, latitude: number): string {
  const month = (date.getUTCMonth() + (latitude < 0 ? 6 : 0)) % 12
  return ['winter', 'spring', 'summer', 'autumn'][Math.floor(((month + 1) % 12) / 3)]!
}
