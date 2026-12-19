**English** | [<kbd> Русский </kbd>](ru/snow-bench.md)

# Thaw performance

[Raw results](snow-bench.csv) use Rainmeter with WebView2 on the [same hardware and protocol](performance.md). Intervals lasted about eight seconds. CPU covers all logical processors, 3D sums Rainmeter and WebView2 engines and FPS covers the last 30 frames.

## Drip rendering

Wet snow near freezing, 887 particles, New Year garlands and lit windows. Lighting stayed on. Each series switched drips off, on twice and off again. Each row averages two intervals.

| Implementation | Drips | CPU, % | 3D, % | FPS |
|---|---|---:|---:|---:|
| Three elements | off | 0.437 | 1.276 | 29, 30 |
| Three elements | on | 0.497 | 1.904 | 30, 30 |
| One canvas 52 × 22 | off | 0.241 | 1.105 | 30, 30 |
| One canvas 52 × 22 | on | 0.293 | 1.061 | 30, 30 |

## Builds

Four earlier series covered a frosty night, wet snow and blizzard with and without a light map. The final shared canvas was tested separately above.

| Version | CPU, % | 3D, % |
|---|---:|---:|
| Original | 0.186 | 1.506 |
| CSS animation | 0.383 | 2.086 |
| Scene loop | 0.481 | 1.828 |
| Update on position change | 0.294 | 1.638 |

All at L0. Even dry frosty nights varied under changing background load and clocks. Snow alone cannot explain the differences. To repeat, enable logging and New Year and run from the project root.

```powershell
./scripts/measure-widget.ps1 -CompareDrips -Seconds 8 -OutFile "$env:TEMP/drips-$(Get-Date -Format yyyyMMdd-HHmmss).csv"
```
