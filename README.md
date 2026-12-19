**English** | [<kbd> Русский </kbd>](README.ru.md)

# Weather Scene

[**Download for Windows x64**](https://github.com/kostin-ak/weather-scene/releases/latest/download/WeatherScene-Setup.exe) · [Releases](https://github.com/kostin-ak/weather-scene/releases) · [Gallery](docs/gallery.md) · [Examples](docs/examples.md) · [Build status](https://github.com/kostin-ak/weather-scene/actions/workflows/release.yml)

A small, animated landscape for your Windows desktop. Weather Scene uses Rainmeter, WebView2 and WebGL2 to show local weather, the next 24 hours and a seven-day forecast. Pick a city or explore 37 built-in scenes offline.

<p align="center">
  <img src="docs/previews/night.png" width="31%" alt="A moonlit lake with New Year lights">
  <img src="docs/previews/blizzard.png" width="31%" alt="Snow blowing across a frozen lake">
  <img src="docs/previews/heavy-rain-windy.png" width="31%" alt="Rain on the glass">
</p>

## Install

1. Download [WeatherScene-Setup.exe](https://github.com/kostin-ak/weather-scene/releases/latest/download/WeatherScene-Setup.exe) on Windows 10 or 11 x64 with .NET Framework 4.8. Open it and click **Install**. To use Russian, choose **Русский** in the installer.
2. The installer bundles [WebView2 for Rainmeter](https://github.com/NSTechBytes/WebView2/releases/tag/v1.0.0) and WeatherVisibility. It downloads Rainmeter 5 and Microsoft WebView2 Runtime if missing. Windows may ask you to approve the Rainmeter installation. Start a portable x64 installation first if you use one.
3. The widget opens in demo mode. Click the sliders in the top right, choose Open-Meteo and search for your city. No API key is needed. Switch between English and Russian at the top of Settings.

The installer is unsigned. You can compare the output of `Get-FileHash .\WeatherScene-Setup.exe` in PowerShell with the SHA-256 file on the [release page](https://github.com/kostin-ak/weather-scene/releases/latest).

### Updates

Starting with 0.3.0, the widget checks GitHub once a day. A mint dot on Settings means an update is available. Open Settings to read the release notes. Save any pending edits, then click **Update**. Rainmeter and its skins briefly restart. You can disable automatic checks and check manually at any time.

Checks request public release metadata without sending your city or API keys. After you click Update, the helper independently verifies the latest stable tag, download size, SHA-256 digest and executable version. The digest comes from GitHub. This check relies on the security of the release account.

If you have 0.2.0, run the new installer once. Updates preserve `@Resources/config/settings.inc`, custom extensions, cache and widget position. Put overrides in the `[Variables]` section of that file. The installer replaces `WeatherScene.ini`. To disable window occlusion detection, set `VisibilityMeasure=Calc`.

## Explore

- Click the mountain icon to select a scene or a holiday theme. Exit demo to return to live weather. Calendar mode selects events automatically.
- Click the cabin to toggle its lights. Click the lake to see the temperature history and how much data is available.
- Scroll through the hourly forecast, switch to the week or click a period for details. Click the source name to refresh.
- Press **Ctrl+Shift+Left/Right** to cycle weather, **Ctrl+Shift+Up/Down** to change time, **Ctrl+Shift+0** to return to live data or **Ctrl+Shift+W** for developer controls.

<p align="center">
  <img src="docs/previews/spring-orchard.png" width="31%" alt="Spring blossom">
  <img src="docs/previews/autumn-leaves.png" width="31%" alt="Falling leaves">
  <img src="docs/previews/after-rain.png" width="31%" alt="Puddles after rain">
</p>

Open-Meteo provides seven days of hourly history. OpenWeatherMap builds history locally. Recent conditions drive lake ice, snow on roofs and branches, dripping meltwater, blossom, leaves, puddles and birds. These are visual approximations. Night lighting lifts shadow detail while preserving bright lamps and stars.

For custom scenes and themes, drop a JSON file from the [examples](docs/examples) into `WeatherScene\@Resources\extensions` and refresh the skin. See the [extension guide](docs/extensions.md), [weather scenes](docs/weather-extension.md) and [conditions](docs/conditions.md).

## Development

Use Node.js 24 and npm. From the repository root run the following commands as needed.

```sh
npm ci
npm run dev
npm test
npm run build
npm run check:extensions -- examples docs/examples
npm run test:widget
npm run test:backdrop
```

Open the Vite URL with `?scenario=blizzard` for an offline preview. The browser tests use Edge or the browser set in `BROWSER_CHANNEL`. Run `node scripts/gallery.mjs` to regenerate the gallery with demo data. [Rendering measurements](docs/performance.md) cover GPU and CPU costs. [Window occlusion](docs/occlusion.md) explains how hidden widgets pause.

For development in Rainmeter x64, install the WebView2 plugin, build the project, then run `npm run link` and `npm run visibility:install`. Load WeatherScene.ini in Rainmeter. This creates a junction to `skin/`. The release installer refuses to overwrite a development junction. Rebuild and refresh the skin to use local changes.

### Build and publish

On Windows x64 install Visual Studio Build Tools with C++ x64 and a Windows SDK. Run `npm run package` after `npm ci`. The script builds the native plugin, verifies the WebView2 archive and compiles both executables. It runs isolated installation, update and rollback tests. Find the installer and checksum in `build/`. Local settings, extensions and cache stay out of the package.

[GitHub Actions](.github/workflows/release.yml) tests pull requests and main, including a real Rainmeter installation on a disposable Windows runner. For a release, update `package.json`, `package-lock.json`, `skin/WeatherScene.ini` and [release notes](docs/release-notes.md). Push a matching `vX.Y.Z` tag after CI passes. The release job publishes the verified installer and checksum. Run [Test published update](.github/workflows/test-upgrade.yml) to exercise the in-widget upgrade against the public release.

## License

[MIT](LICENSE) © 2026 kostin-ak. Keep the copyright and permission notice when redistributing copies or substantial portions. The bundled WebView2 plugin carries its [own MIT notice](installer/WebView2-LICENSE.txt).
