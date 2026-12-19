import { defineConfig } from 'vite'

// base: './' обязателен. В Rainmeter страница отдаётся с виртуального хоста
// https://<конфиг>/dist/index.html, а не из корня домена, поэтому абсолютные
// пути вида /assets/... дали бы 404.
export default defineConfig({
  base: './',
  define: {
    // Идентификатор сборки для маркера загрузки в main.ts. Меняется при каждой
    // сборке, поэтому по логу Rainmeter видно, какой именно бандл загрузился.
    __BUILD_ID__: JSON.stringify(
      `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`,
    ),
  },
  build: {
    outDir: 'skin/@Resources/dist',
    emptyOutDir: true,
    target: 'es2022',
    // Собираем один JS-бандл: так проще отлаживать в Rainmeter и меньше
    // запросов через виртуальный хост.
    sourcemap: true,
    reportCompressedSize: false,
    rollupOptions: {
      output: {
        // Хэш в имени ОБЯЗАТЕЛЕН. С фиксированными именами WebView2 кэширует
        // app.js эвристически и после пересборки продолжает отдавать старую
        // копию: index.html перечитывается, а подресурсы — нет. Симптом
        // обманчивый — кажется, что новый код падает, хотя он просто не
        // загрузился. index.html ссылается на ассеты по относительным путям,
        // поэтому хэш ему не мешает.
        entryFileNames: 'assets/app-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
  server: {
    port: 5178,
    strictPort: false,
    // В браузерном режиме Open-Meteo и так отдаёт CORS-заголовки,
    // прокси не нужен, но оставляем возможность включить при проблемах.
  },
})
