**English** | [<kbd> Русский </kbd>](ru/occlusion.md)

# Pausing when covered

In Rainmeter, WebView2 can report `document.visibilityState === 'visible'` behind opaque windows. [WeatherVisibility](../native/visibility.cpp) handles this case. Browsers use Page Visibility.

## Rainmeter x64 setup

The [installer](https://github.com/kostin-ak/weather-scene/releases/latest/download/WeatherScene-Setup.exe) includes and enables WeatherVisibility. For development via `scripts/link-skin.ps1`, install Visual Studio Build Tools with x64 C++ and Windows SDK. From the project root run PowerShell.

```powershell
npm run build
npm run visibility:install
```

Refresh WeatherScene. The script compiles into `build/native`, copies the DLL to `%APPDATA%\Rainmeter\Plugins` and sets `VisibilityMeasure=Plugin` in local `skin/@Resources/config/settings.inc`. Unload the skin before replacing a loaded DLL. For a separate installation copy the DLL to user plugins and add that setting under `[Variables]`. To disable, set `VisibilityMeasure=Calc` and refresh. Web-only installs default to Calc.

## Pause conditions

- Roughly once per second on the normal Rainmeter tick, subtract higher windows from the widget region. Even one visible strip keeps rendering. Multiple windows can cover the widget together.
- Ignore hidden, minimized, DWM-cloaked, WS_EX_LAYERED, WS_EX_TRANSPARENT and Rainmeter windows. Some opaque overlays therefore keep rendering active. Windows geometry may miss custom transparency or rounded corners.
- Hidden, minimized and off-monitor skins pause too. Lock and display-off notifications are handled. Monitor power applies to the session across displays.
- While paused, coalesce Windows movement, close and stacking events. Regular checks recover missed events. No screen contents or window titles are read.
- Rendering and UI animation stop. Textures, WebGL state and the last frame remain. Weather polling continues. Return updates clock and forecast, excluding paused time from motion, precipitation and FPS.

## Rainmeter test

380 × 620 blizzard with New Year lighting, L0 and 900 particles. Each interval lasted about 14 seconds without (6881154) and with the measure. An opaque nonactivating window covered the skin. We checked stacking order and kept the widget above other apps during the second series.

| State | Frames before / after | CPU before / after, % | GPU 3D before / after, % | Whole board before / after, W |
| --- | ---: | ---: | ---: | ---: |
| Visible | 424 / 424 | 0.533 / 0.465 | 0.918 / 1.724 | 37.84 / 27.45 |
| Half covered | 421 / 419 | 0.900 / 0.756 | 1.165 / 1.591 | 34.61 / 29.02 |
| Fully covered | 424 / 0 | 0.681 / 0.023 | 1.465 / 0.026 | 30.55 / 27.43 |
| Revealed | 422 / 421 | 0.568 / 0.825 | 1.095 / 1.141 | 35.40 / 37.44 |

[Intervals](occlusion.csv) and [board samples](occlusion-samples.csv) cover Rainmeter and child WebView2 CPU and GPU 3D. CPU uses all logical processors. Frames counts final WebGL draws to the main buffer. FPS diagnostics retain the last active value even with zero frames.

Full coverage reduced CPU by about 97% and GPU 3D by 98%. The 3.12 W difference includes all board activity. Visible GPU 3D increased in the second run and CPU increased on return. System CPU on return differed (35.42 vs 78.49%) and visible GPU clocks differed (1027 vs 727 MHz). One interval per state and build cannot establish a sustained visible cost.

First frame submission took 6 ms in the main run. [Ten more trials](occlusion-wake.csv) took 2 to 7 ms, median 2.5 ms, from hiding the cover to submitting the first final WebGL draw. Monitor presentation follows later. The first five frame intervals after each wake spanned 32 to 49 ms with a 33.5 ms median. Further checks included two opaque windows, a one-pixel gap and translucent cover. Session lock and physical display shutdown were not simulated.

## Reproduce

Enable logging, keep the widget visible, choose New Year and Windows scale 100%. Run PowerShell 7 from the project root. Use NVIDIA device 0 with nvidia-smi and a new output name per series for the first command. The second checks coverage geometry and ten wakes without changing scenes.

```powershell
./scripts/measure-widget.ps1 -CoverSuite -Seconds 14 -OutFile "$env:TEMP\cover.csv"
./scripts/check-cover.ps1 -WakeTrials 10
```
