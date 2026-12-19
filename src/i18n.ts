type Language = 'en' | 'ru'
const key = 'weather-scene:language'

async function initialLanguage(): Promise<Language> {
  if (typeof window === 'undefined') return 'en'
  try {
    const saved = window.localStorage.getItem(key)
    if (saved === 'en' || saved === 'ru') return saved
  } catch { /* Storage may be unavailable. */ }
  try {
    if (await window.RainmeterAPI?.ReadString('Language', 'en') === 'ru') return 'ru'
  } catch { /* Fall back to English. */ }
  return 'en'
}

export const language = await initialLanguage()
export const locale = language === 'ru' ? 'ru-RU' : 'en-GB'
if (typeof document !== 'undefined') document.documentElement.lang = language
export const t = (en: string, ru: string) => language === 'ru' ? ru : en

export async function setLanguage(value: Language) {
  if (value === language || (value !== 'en' && value !== 'ru')) return
  try { localStorage.setItem(key, value) } catch { /* Rainmeter also stores the preference. */ }
  const api = window.RainmeterAPI
  if (api) {
    try {
      const path = await api.ReplaceVariables('#@#config/settings.inc')
      await api.Bang(`!WriteKeyValue Variables Language "${value}" "${path}"`)
      await api.Bang('!Refresh')
      return
    } catch { /* Reload the WebView if the bridge was interrupted. */ }
  }
  window.location.reload()
}

// Keep external scenario data intact. Translate only known built-in labels.
const english: Record<string, string> = {
  "По календарю": "Calendar",
  "Без декора": "No decorations",
  "Новый год": "New Year",
  "Рождество": "Christmas",
  "День влюблённых": "Valentine’s Day",
  "8 Марта": "Women’s Day",
  "День космонавтики": "Cosmonautics Day",
  "День Земли": "Earth Day",
  "Праздник Весны и Труда": "May Day",
  "День Победы": "Victory Day",
  "День России": "Russia Day",
  "Высадка на Луну": "Moon landing",
  "День знаний": "Knowledge Day",
  "Хэллоуин": "Halloween",
  "Цветение после тёплой недели": "Blossom after a warm week",
  "Осенний листопад": "Autumn leaves",
  "Лужи после ливня": "Puddles after rain",
  "Перелётные птицы на рассвете": "Migrating birds at dawn",
  "Мокрый снег, около нуля": "Wet snow near freezing",
  "Ночная гроза с градом": "Night storm with hail",
  "Пасмурно, холодная морось": "Overcast with cold drizzle",
  "Сильный дождь, ветер": "Heavy rain and wind",
  "Густой туман": "Dense fog",
  "Тёмная ясная ночь": "Clear starry night",
  "Метель": "Blizzard",
  "Золотой час": "Golden hour",
  "Ясно, летний полдень": "Clear summer noon",
  "Экстремальная жара": "Extreme heat",
  "Ясная морозная ночь": "Clear frosty night",
  "Пыльная мгла": "Dust haze",
  "Туман с изморозью": "Freezing fog",
  "Слабая ледяная морось": "Light freezing drizzle",
  "Густая ледяная морось": "Heavy freezing drizzle",
  "Слабый ледяной дождь": "Light freezing rain",
  "Сильный ледяной дождь": "Heavy freezing rain",
  "Умеренный ливень": "Moderate showers",
  "Гроза с сильным градом": "Thunderstorm with heavy hail",
  "Демо": "Demo",
  "Нет данных": "No data",
  "Смешанные осадки": "Mixed precipitation",
  "Слабый снежный ливень": "Light snow showers",
  "Ясно": "Clear",
  "Чистое небо": "Clear sky",
  "Малооблачно": "Mostly clear",
  "Преимущественно ясно": "Mostly clear",
  "Переменная облачность": "Partly cloudy",
  "Пасмурно": "Overcast",
  "Сплошная облачность": "Overcast",
  "Туман": "Fog",
  "Изморозь": "Rime",
  "Отлагающаяся изморозь": "Freezing fog",
  "Слабая морось": "Light drizzle",
  "Морось": "Drizzle",
  "Умеренная морось": "Moderate drizzle",
  "Густая морось": "Heavy drizzle",
  "Ледяная морось": "Freezing drizzle",
  "Слабая переохлаждённая морось": "Light freezing drizzle",
  "Густая переохлаждённая морось": "Heavy freezing drizzle",
  "Слабый дождь": "Light rain",
  "Дождь": "Rain",
  "Умеренный дождь": "Moderate rain",
  "Сильный дождь": "Heavy rain",
  "Ледяной дождь": "Freezing rain",
  "Слабый переохлаждённый дождь": "Light freezing rain",
  "Сильный переохлаждённый дождь": "Heavy freezing rain",
  "Слабый снег": "Light snow",
  "Снег": "Snow",
  "Умеренный снег": "Moderate snow",
  "Сильный снег": "Heavy snow",
  "Снежная крупка": "Snow grains",
  "Снежные зёрна": "Snow grains",
  "Слабый ливень": "Light showers",
  "Слабые ливневые дожди": "Light rain showers",
  "Ливень": "Showers",
  "Умеренные ливневые дожди": "Moderate rain showers",
  "Сильный ливень": "Heavy showers",
  "Сильные ливневые дожди": "Heavy rain showers",
  "Снежный ливень": "Snow showers",
  "Сильный снежный ливень": "Heavy snow showers",
  "Гроза": "Thunderstorm",
  "Гроза слабая или умеренная": "Thunderstorm",
  "Гроза с градом": "Hailstorm",
  "Гроза со слабым градом": "Thunderstorm with light hail",
  "Неизвестное состояние": "Unknown weather"
}
export function translate(text: string): string {
  return language === 'en' && Object.hasOwn(english, text) ? english[text] : text
}
