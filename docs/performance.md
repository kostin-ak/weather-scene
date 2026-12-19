**English** | [<kbd> Русский </kbd>](ru/performance.md)

# Weather Scene performance in Rainmeter

24 logical CPUs, discrete NVIDIA GPU, WebView2 with ANGLE Direct3D 11, 380 × 620 at 30 FPS. Final runs used L0 with 900 particles in downpours and blizzards. The original baseline predates seven-day history. Tests still use frame temperature. See [snow and drips](snow-bench.md).

## Window occlusion

[Rendering pauses, board power and wake latency](occlusion.md) have separate tests.

## Rainmeter composition

### Where time went

Earlier WebGL tests ran 64-frame batches without UI. Windows 3D counters include Rainmeter and its WebView2 children, including layer output. DWM runs separately. Identical commands can take different times at different clocks. Utilization measures neither work count nor power.

[Two blizzard experiments](composition-layers.csv) used [4a57ae1](https://github.com/kostin-ak/weather-scene/commit/4a57ae1). Changing CSS visibility kept WebGL active even when hidden. GPU 3D measured 1.211% with canvas only, 2.440% with UI only and 0.875% with both hidden. Full readings were 2.285% and 2.419% at start and end. Compositor behavior and clocks changed, preventing simple subtraction.

The second run measured 2.567 / 2.639 / 1.502 / 1.703 / 2.653% in full, shadow, grove, static and full modes. Shadow disabled filters, grove stopped trees and static combined both with fixed light opacity. [Temporary diagnostic samples](composition-layers-samples.csv).

### Changes

- Four 168 × 200 groups move independently of the shared SVG. The browser reuses rasterized branches, snow, lights and glow as wind changes.
- At DPR 1 the canvas and highlight map shrink from 620 to 341 rows. A shifted viewport preserves precipitation, refraction and reflections. Removing 279 covered rows saves 1.62 MiB per RGBA32F map and about 0.40 MiB per RGBA8 buffer. Total process memory was not measured.
- Resize reuses compatible textures and keeps previous buffers if allocation fails. Only changed noise bands update for clouds and fog.
- After three seconds of warmup a five-second Edge blizzard trace recorded 152 Paint and 304 RasterTask events for 4a57ae1 versus zero of each. WebGL and composition continued at 30 FPS, L0 and 900 particles. Run `node scripts/profile-composition.mjs path/to/old/dist skin/@Resources/dist`.
- Across 40 pairs at 320 × 541 and 380 × 620, full uncached and cropped cached WebGL frames matched in alpha. Maximum RGB differences were 2/255 in blizzards and 1/255 elsewhere. SVG and text have separate tests.

### Three builds

Two 23-second runs per scene compared [1a366f7](https://github.com/kostin-ak/weather-scene/commit/1a366f7) (prev), 4a57ae1 (base) and new layers with cropping before the scale fix (new). Equal-weight intervals ran in order baseA, prevA, newA, newB, prevB, baseB.

| Build | CPU, % | GPU 3D, % | Clock, MHz | Whole board, W |
| --- | ---: | ---: | ---: | ---: |
| 1a366f7 | 0.592 | 2.240 | 790 | 28.51 |
| 4a57ae1 | 0.553 | 2.325 | 805 | 27.55 |
| New layers | 0.783 | 1.718 | 839 | 28.74 |

The older GPU gap was 0.085 percentage points versus 0.420 previously. Reversing order flipped the sign (prevB 2.263%, baseB 2.199%). Neither shaders nor one WebView2 feature can be singled out. Both versions repainted trees.

New layers reached 0.902% CPU in A while a system sample reached 99%. Even 4a57ae1 varied from 0.382 to 0.724%. Single runs cannot isolate the change. [24 intervals](composition-history.csv) and [samples](composition-history-samples.csv). SystemCPU starts with prevB.

### Final comparison

Two runs per version in order 4a57ae1, final, final, 4a57ae1. Each scene ran for 16 seconds with New Year lights and SystemCPU recording. [16 intervals](composition-final.csv) and [board readings](composition-final-samples.csv).

| Scene | CPU before, % | CPU after, % | GPU 3D before, % | GPU 3D after, % | System CPU before, % | System CPU after, % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Blizzard | 0.445 | 0.318 | 2.231 | 1.531 | 15.07 | 9.29 |
| Downpour | 0.486 | 0.395 | 2.027 | 1.288 | 8.67 | 11.91 |
| Fog | 0.433 | 0.399 | 1.892 | 1.355 | 14.88 | 16.34 |
| Rime | 0.583 | 0.397 | 1.873 | 1.523 | 16.86 | 7.83 |
| Mean | 0.487 | 0.377 | 2.005 | 1.424 | 13.87 | 11.34 |

GPU clock rose from 905.58 to 967.10 MHz and board power from 32.86 to 34.35 W. Energy savings remain unconfirmed. Mean GPU 3D fell 29% and CPU about 23%. GPU means were close in pair one (1.678 and 1.686%) and further apart in pair two (2.333 and 1.162%). Two repeats under variable load give a machine-specific estimate. Final FPS readings were six at 30 and two at 29 (rain and fog), versus five at 30, two at 29 and one at 28.

### Reproduce

Enable logging, choose New Year and use fresh filenames. `-IsolateLayers` temporarily changes UI and canvas visibility. Live weather returns after testing.

```powershell
./scripts/measure-widget.ps1 -CompositionSuite -Seconds 16 -OutFile "$env:TEMP\run.csv"
./scripts/measure-widget.ps1 -IsolateLayers -Seconds 9 -OutFile "$env:TEMP\layers.csv"
```

Requires GPU Engine counters and NVIDIA device 0 with power reporting. One `nvidia-smi` process samples every 500 ms. Only timestamps inside each interval count. BoardW and BoardGPU include all apps. FPS and quality are end readings.

## Lighting and weather effects

### Final build

Compared with 1a366f7 under New Year lights. Two pairs reversed the starting version. Four scenes ran for 15 seconds each twice. CPU spans 24 logical processors.

| Scene | CPU before, % | CPU after, % | GPU 3D before, % | GPU 3D after, % |
| --- | ---: | ---: | ---: | ---: |
| Blizzard | 0.610 | 0.500 | 2.284 | 3.098 |
| Downpour | 0.789 | 0.633 | 1.770 | 2.330 |
| Fog | 0.585 | 0.607 | 1.821 | 2.378 |
| Rime | 0.588 | 0.514 | 2.446 | 2.195 |
| Mean | 0.643 | 0.563 | 2.080 | 2.500 |

Fog CPU rose 0.022 percentage points. GPU clock fell from 918 to 771 MHz. GPU use changed from 1.959 to 2.686% and 2.201 to 2.314%. Clock effects were not isolated. The first final downpour reached 29 FPS, the other 15 samples 30. [Intervals](effects-final.csv) and [samples](effects-final-samples.csv) use the command below with `-Seconds 15`. Variation prevents a consistent GPU savings claim.

Edge WebGL alone against 1a366f7 alternated 64-frame batches between two contexts at 380 × 620. GPU medians cover 12 warm batches via `EXT_disjoint_timer_query_webgl2`. Counts cover 21 WebGL methods for drawing, state and parameters in one warm frame, excluding UI and composition.

| Scene | Calls before | Calls after | GPU before, µs | GPU after, µs |
| --- | ---: | ---: | ---: | ---: |
| Blizzard | 77 | 48 | 120.5 | 92.5 |
| Downpour | 108 | 63 | 121.5 | 99.5 |
| Fog | 81 | 49 | 91 | 69.5 |
| Rime | 81 | 49 | 95.5 | 82 |

### Intermediate build

Before VAO reuse and removing redundant splash settings, a [25-second repeat](effects-repeat.csv) showed rime CPU falling from 0.984 to 0.821% and rain rising from 0.749 to 0.847%. [Repeat samples](effects-repeat-samples.csv).

[1a366f7](https://github.com/kostin-ak/weather-scene/commit/1a366f7) and the intermediate build alternated twice each with New Year lights. Each scene ran for 12 seconds per run. Means weight scenes equally.

| Scene | CPU before, % | CPU after, % | GPU 3D before, % | GPU 3D after, % |
| --- | ---: | ---: | ---: | ---: |
| Blizzard | 0.573 | 0.490 | 2.410 | 2.284 |
| Downpour | 0.478 | 0.518 | 2.497 | 1.807 |
| Fog | 0.549 | 0.532 | 2.096 | 1.648 |
| Rime | 0.570 | 0.601 | 1.905 | 1.852 |
| Mean | 0.542 | 0.535 | 2.227 | 1.898 |

All 16 readings reached 30 FPS at L0 with 900 rain or snow particles. Mean CPU stayed within variability, rising 0.040 and 0.031 percentage points in rain and rime. GPU 3D fell 14.8% while clocks rose from 844 to 924 MHz. Equally weighting 13 shared frequencies with at least three samples per version gave 2.253% and 2.036%. Scene proportions may differ.

Reproduce [intervals](effects-bench.csv) and [clock samples](effects-samples.csv) with `./scripts/measure-widget.ps1 -EffectsSuite -Seconds 12 -OutFile "$env:TEMP\effects.csv"`. Enable logging, New Year and NVIDIA device 0 with nvidia-smi. Use fresh paths. Clocks may vary after initial readings. 3D counters do not measure energy.

### Cached data

- Sky behind clouds and slopes share a pass on open and frozen water. Water and partial ice update below shore.
- Static glass stores refraction offset, vertical gradient and highlight in RGBA32F. Dew, frost, size, refraction or light direction changes invalidate it. Rain, unsupported formats and allocation failures use direct computation.
- Three fog octaves share the cloud atlas. Stationary drops skip trails and dry glass skips dew.
- Lighting and fog storage added up to 4.02 MiB over 1a366f7 at 380 × 620 and DPR 1. The separate cabin map needs 160 × 80 without string lights.
- Final output stops behind opaque UI. Intermediate textures retain blur and refraction margins. Detail, motion and particle limits remain unchanged.

### Pixel tests

At this stage `npm run test:backdrop` in Edge tested four scenes at two sizes with five cloud offsets each. All 40 direct/cached pairs matched in alpha with maximum RGB difference 1/255. Visible WebGL pixels against 1a366f7 also differed by at most 1/255. Browser tests checked UI separately.

## Blizzard and caching

Rainmeter WebGL median pass times on [8ac0f71](https://github.com/kostin-ak/weather-scene/commit/8ac0f71) were 169 µs for clouds, 55 for final composition, 27 for sky, 25 for terrain and 1 for particles. These guide optimization and cannot be summed into frame cost.

Full ice without twinkling stars or flashes permits baking sky and terrain. Opaque mountains and ice skip cloud shading. Weather frame or size changes invalidate the cache. The earlier version rendered thawing terrain with reflections. Water now animates separately.

A second texture stores unfiltered noise for the first two warp and density octaves of three cloud layers. Shaders interpolate and windows follow wind. Without float rendering, noise is computed directly. Both textures added about 3.49 MiB at 380 × 620, DPR 1, L0 before driver overhead.

### Rainmeter comparison

Four alternating 24-second intervals with New Year lights, L0, 900 particles and 30 FPS at each checkpoint. Each mean covers two Rainmeter and child WebView2 intervals.

| Metric | 8ac0f71 | Cached |
| --- | ---: | ---: |
| GPU 3D | 2.636% | 2.399% |
| CPU across logical processors | 0.399% | 0.498% |
| GPU clock | 842 MHz | 821 MHz |

GPU 3D fell 0.237 percentage points (9%), CPU rose about 0.10 points. Background variability limits extrapolation. The wind result of 4.084% used different conditions and was excluded as a baseline.

Record [intervals](blizzard-bench.csv) and [samples](blizzard-samples.csv) with `./scripts/measure-widget.ps1 -ProfileBlizzard -Seconds 24 -OutFile "$env:TEMP\blizzard.csv"`. Enable logging, use fresh paths and nvidia-smi device 0. Clocks sampled at interval start can change. Equally weighting seven shared frequencies with at least three samples per build gave 2.56% before and 2.44% after. Five groups decreased and two increased. Utilization does not measure energy.

### Frame comparison

`npm run test:backdrop` alternates direct and cached paths on an isolated WebGL2 canvas in Edge. The median of 12 warm 64-frame batch means fell from 121.5 to 78.5 µs (35%), excluding UI, table refreshes outside the cached window and desktop composition.

| Mode | GPU time per frame per batch, µs |
| --- | --- |
| Direct | 224, 200, 170, 111, 122, 121, 141, 116, 105, 112, 105, 125 |
| Cached | 136, 140, 99, 71, 67, 84, 67, 77, 67, 80, 67, 80 |

With time and snow phase fixed, ten pairs at 320 × 541 and 380 × 620 used different cloud offsets. Among 3,804,395 RGB values with nonzero alpha, mean absolute difference was 0.00149/255 and maximum 1/255 due to blending order. Alpha matched.

## Wind

Each build ran twice for seven seconds per scene with lights. [703a1ce](https://github.com/kostin-ak/weather-scene/commit/703a1ce) and the final build repeated at five seconds for four intervals per mean. The first two scenes had no holiday decor. Rain and snow used New Year lights and 900 particles.

| Scene | CPU before, % | CPU with wind, % | GPU 3D before, % | GPU 3D with wind, % |
| --- | ---: | ---: | ---: | ---: |
| Bloom | 0.460 | 0.524 | 3.196 | 2.157 |
| Leaf fall | 0.372 | 0.516 | 2.416 | 2.651 |
| Downpour | 0.366 | 0.511 | 1.974 | 3.591 |
| Blizzard | 0.305 | 0.525 | 1.874 | 4.084 |
| Mean | 0.376 | 0.519 | 2.365 | 3.121 |

[Intervals](wind-bench.csv) include baseline, individual transforms for 32 trees (0.807% CPU and 4.753% GPU 3D) and four grouped transforms. Each bank moves independently on two planes, updating branches about 15 times per second at 30 FPS. In repeats nvidia-smi reported 390 to 1470 MHz. All 32 comparison checkpoints reached 30 FPS at L0.

Run `./scripts/measure-widget.ps1 -WindSuite -Seconds 7 -OutFile "$env:TEMP\wind-run.csv"` with logging, a fresh path and automatic themes during New Year. Clocks and background tasks obscure small differences. FPS and quality are end readings.

## Seasonal effects

`./scripts/measure-widget.ps1 -CompareNature -Seconds 8` alternates enabled and disabled order for the same week with lights. [Nature=1](nature-bench.csv) means enabled.

| Scene | CPU off, % | CPU on, % | GPU 3D off, % | GPU 3D on, % |
| --- | ---: | ---: | ---: | ---: |
| Bloom | 0.594 | 0.692 | 0.682 | 0.841 |
| Leaf fall | 0.314 | 0.604 | 1.486 | 1.535 |
| After rain | 0.403 | 0.306 | 1.132 | 0.874 |
| Birds | 0.169 | 0.145 | 0.804 | 0.914 |
| Mean | 0.370 | 0.437 | 1.026 | 1.041 |

All eight intervals ended at 30 FPS and L0. CPU covers 24 logical processors and Windows sums 3D engines across Rainmeter and WebView2. One short pair per scene detects large changes only. Tests preceded final foliage density, bloom threshold and bird fade tuning.

## Version comparison

Each mean covers ten intervals across five scenes with two lighting modes.

| Version | CPU, % | GPU 3D, % | FPS at interval end |
|---|---:|---:|---:|
| Before optimization | 0.588 | 1.398 | 27–30 |
| Optimized before ice | 0.348 | 1.584 | 29–30 |
| Temperature-based ice | 0.237 | 1.556 | 29–30 |

Unchanged scene parameters, uniforms and static droplet buffers are reused. Clouds use one pass. Underwater pixels skip sky and clouds. Full ice skips ripples and mountain reflections. The baked 380 × 320 light map changes opacity in the render loop.

## Individual scenes

Before columns show the original build. Other columns show temperature-based ice. Both modes retain lit windows and New Year garlands. The diffuse light map alternated order between scenes.

| Scene | Light | CPU before, % | CPU, % | 3D before, % | 3D, % | FPS | Seconds |
|---|---|---:|---:|---:|---:|---:|---:|
| Summer noon | off | 0.601 | 0.27 | 0.981 | 1.158 | 30 | 10.11 |
| Summer noon | on | 0.756 | 0.297 | 1.169 | 1.364 | 30 | 10.08 |
| Frosty night | off | 0.509 | 0.168 | 1.05 | 1.228 | 30 | 10.08 |
| Frosty night | on | 0.694 | 0.219 | 1.26 | 1.37 | 29 | 10.09 |
| Wind-driven rain | off | 0.437 | 0.239 | 2.068 | 1.717 | 30 | 10.08 |
| Wind-driven rain | on | 0.83 | 0.187 | 1.67 | 2.041 | 30 | 10.08 |
| Blizzard | off | 0.463 | 0.219 | 1.101 | 1.525 | 30 | 10.09 |
| Blizzard | on | 0.649 | 0.304 | 1.553 | 1.778 | 30 | 10.08 |
| Fog | off | 0.329 | 0.226 | 1.321 | 1.844 | 30 | 10.08 |
| Fog | on | 0.607 | 0.246 | 1.809 | 1.533 | 30 | 10.07 |
| **Mean** | off | 0.468 | 0.224 | 1.304 | 1.494 | | |
| **Mean** | on | 0.707 | 0.251 | 1.492 | 1.617 | | |

## Reading the results

CPU divides processor time for Rainmeter and six WebView2 children by duration and logical processor count. Other skins may contribute. GPU 3D divides summed Windows GPU Engine busy time for those PIDs by duration, excluding DWM, other apps, VRAM and energy. FPS covers the last 30 frames with the cap enabled. One short interval per combination cannot establish that lighting saves resources. Compare repeated distributions under matched conditions for small changes.

## Reproduce

Enable logging, open WeatherScene, select New Year and close the gallery. Wait for the forecast and keep the widget visible. Run PowerShell from the project root with a fresh CSV name.

```powershell
./scripts/measure-widget.ps1 -Seconds 10 -OutFile "$env:TEMP/weather-$(Get-Date -Format yyyyMMdd-HHmmss).csv"
```

The [script](../scripts/measure-widget.ps1) switches desktop demos, waits 2.1 seconds after scene selection and 0.9 seconds after lighting changes, then restores the configured source and window lights.

[Three runs as CSV](performance.csv)
