**English** | [<kbd> Русский </kbd>](ru/NOTES.md)

# Implementation notes

Historical debugging notes and measurements complement the [current benchmarks](performance.md).

## Defect log

### 1. GLSL version directive

Two lines of comments preceded `#version 300 es` in `quad.vert.glsl`. The compiler reported both errors below. The second was a consequence of parsing without ES 3.00. The layout syntax was valid.

```
ERROR: 0:3: '' : #version directive must occur on the first line of the shader
ERROR: 0:6: 'layout' : syntax error
```

At the time, 81 tests in `src/scene/shaders.test.ts` covered 11 shaders, checking one first-line version directive, no BOM, precision and common includes. Otherwise a compile error required a rebuild, reload and WebView2 log check.

### 2. Logging failures

`void this.api.Bang(cmd).catch(() => undefined)` threw a synchronous TypeError when the bridge returned a non-promise. This happened inside error and rejection handlers, hiding the renderer constructor failure above. The private bang helper now uses try/catch and a thenable check. `rawLog()` calls `RainmeterAPI.Bang` directly. The `module eval, build <ID>` marker identifies the loaded build.

### 3. Cached assets

With `entryFileNames: 'assets/app.js'`, WebView2 reread index.html but served stale JS. After two debugging iterations the old BUILD_ID exposed the issue. Vite defines the ID and emits `app-[hash].js`. The WebView2 profile and cache in `%LocalAppData%\Temp\RainmeterWebView2` regenerate if removed while Rainmeter is stopped.

### 4. Derived values and overrides

Golden hour used a +4° sun with night=1, stars and night clouds because daylight was calculated before overriding elevation. Apply input overrides before deriving outputs. The daylight regression test lives in `derive.test.ts`.

| Metric | Before | After |
|---|---:|---:|
| daylight | 0.00 | 1.00 |
| stars | 0.49 | 0.00 |
| nonBlack | 2% | 100% |
| mean luma | 0.0147 | 0.0955 |
| top / bottom | 0.112 / 0.0003 | 0.255 / 0.029 |

```
mergeParams → applyParamOverrides (scenario and developer panel)
            → buildSceneFrame (recompute daylight and derivatives)
            → applyFrameOverrides (explicit derived overrides)
```

### 5. Particle budget

The probe showed `parts=220` at `precip=0.85`. Replacing `lerp(900, 220, quality)` with `lerp(220, 900, quality)` restored 900 particles at quality 1. Type checks missed this roughly fourfold discrepancy.

### 6. Frame timing

Subtracting `performance.now()` readings around `drawArrays` measured command submission (about 0.1 ms, 10,000 FPS). GPU work is asynchronous so automatic degradation never triggered. Measure frame intervals subject to vsync and the cap. Ignore pauses over 500 ms to avoid background throttling artifacts.

### 7. UTF-8 BOM

Rainmeter can interpret BOM-less INI and INC files as ANSI. PowerShell 5.1 also has trouble with non-ASCII scripts. The build runs `ensure-bom.mjs`, explicitly including `settings.inc.example`. Bootstrap with `node scripts/ensure-bom.mjs` or `npm run bom` if scripts fail before the build.

### 8. Encoding repair

The bridge may decode UTF-8 as CP1251 even with BOM. Log only the repair flag because code points expose names. `core/encoding.ts` requires representable characters, fatal UTF-8 decoding, exact round-trip and a modern-script allowlist. For example, CP866 encodes Ёлка as `F0 AB AA A0`, valid UTF-8 for U+10ADA0. Round-tripping alone misses that corruption. The BMP limit retains CJK, Hangul, Arabic and Devanagari. C1 controls (0x80–0x9F) signal a separate byte-transparent repair path for emoji.

### 9. Repeated polling

`if (timestamp >= state.nextPollAt) void refresh(state)` ran at 30–60 FPS while a fetch took about 0.8 seconds. Updating the deadline only after completion produced about 50 identical weather log entries per second and risked rate limits. Set an in-flight flag and move the deadline to Infinity synchronously. About 30 polls over 30 minutes then produced one request each.

### 10. OpenWeatherMap parsing

One Call 3.0 supplies moonrise and moonset in `daily[]`. Reading `current` returned null because it only held sunrise and sunset. Tests also caught `typeof [] === 'object'` allowing arrays such as `[1,2,3]` through parseJson as a misleading zero-degree snapshot.

### 11. Star grid

About 570 stars per 380 × 620 card (20% of cells at scale 68) exposed the hash grid. Reduce density roughly eightfold, keep diffraction rays for bright stars via `pow(mag, 3.0)` and widen cell jitter to 0.92.

### 12. Dark night sky

At −18° solar elevation, city light pollution tinted with warm haze and boosted under solid clouds raised mean brightness from 0.0046 to 0.0172 and the visible pixel fraction from 2% to 20%.

## Historical review backlog

The review found 26 defects and closed 17 (553fdeb, 66e9673, e4bea56). The fixed glass highlight mismatch involved one aspect factor (1.63× at 380 × 620), rather than the 2.66× ratio obtained by comparing gradient ratios. The dot product uses individual components.

### Medium priority

- At review time dispose was unused, and geometry factories discarded buffer handles, preventing VAO and buffer cleanup on renderer recreation. Return the handles. PingPong became unused with procedural droplets.
- The probe reads sceneFbo before droplets, bloom, glass, masking, tone mapping and sRGB. A broken glass pass or NaN uGradeTint can leave a black card despite healthy diagnostics. Check the default framebuffer after glass.
- 17 reversed smoothstep edges remained undefined under GLSL ES 3.00 §8.3 despite common clamp behavior. Three genuine 0/0 cases were fixed. Check waning moon phases at `sky.frag:166` when sgn is negative. Consider a safe sstep helper in common.glsl.
- RGBA16F readback with RGBA/FLOAT can fail with 0x502. Check IMPLEMENTATION_COLOR_READ_TYPE rather than guessing via floatOk. Consider HALF_FLOAT where supported.

### Low priority

- RenderInput dimensions were unused by render. Frame areaScale and horizonY and allocated renderer geometry used separate sources.
- CP1251 recovery of 🌧️ Дождь round-trips but charCodeAt rejects surrogate units in 0xD800–0xDFFF. The byte-transparent test exercises another path. Consider code-point iteration and explicit emoji blocks.
- Exhaustive CP866 checks found 633 susceptible Cyrillic pairs (Вё → ¸) and 18,113 triples without ё (рда → ठ). No failures occurred in 145 city names, 31 East Slavic and Balkan names or 27 weather terms. Only LocationName carried non-ASCII input. A dominant-script check could reduce false positives.

### Minor issues

The review found three constant color arrays allocated per frame by srgbArray and an unreachable `trueSolarTime / 4 < 0` branch after normalization to [0, 1440).

## Measurements

Windows 11, Rainmeter 4.5.28, WebView2 plugin v0.5.2, 380 × 620, RGBA16F, L0, scale 1.0, five FBM octaves. CPU used a steady 45-second delta for `Get-Process msedgewebview2 | CPU` excluding startup.

| Scene | Particles | FPS | One CPU core |
|---|---:|---:|---:|
| blizzard | 900 | 30 | about 5.4% |
| blizzard uncapped | 900 | about 60 | about 56% |
| golden-hour-clear | 0 | 30 | n/a |
| Live clear night, Open-Meteo | 0 | 30 | n/a |

The original target below 3% of one core proved unrealistic. Cloud and drop motion looked similar at 30 and 60 FPS. Set `TUNING.fpsCap` in the developer panel to 0 to remove the cap.

## Rainmeter and plugin observations

- Virtual hosting with `HostPath=#@#`, `HostSecurity=1` and `HostOrigin=0` produced secure `https://weatherscene` with localStorage and an Open-Meteo fetch (327 ms, 168 hours). Tested file URLs gave null origin, insecure context and WebGL2 without external fetch or storage.
- Later `@Include` values in `[Variables]` win. `RainmeterAPI.ReadString('Variables', '<name>')` showed CP1251 corruption. Read expanded user-defined options on MeasureWebView instead of GetVariable.
- Explicit `Program=curl.exe` avoids cmd.exe interpretation of URL ampersands. Quote URLs. Refresh configuration discovery with `!RefreshApp` before `!ActivateConfig` if a new INI exists but is unavailable.
- ReadString returned a string synchronously. Await works but chaining catch failed with TypeError for one build. The early `[ws-raw] FATAL during boot` message revealed this despite broad bridge types. Use try/catch. Await asynchronous JS bangs. RunCommand reports failures through FinishAction.
- A renamed ZIP fails Rainmeter integrity checks. The historical `scripts/package.ps1` workflow explicitly stages visible files and prints Skin Packager fields for manual packing. The packager ignores hidden root entries.
- Calc lacks Len and string formulas. Use Measure=String with RegExpSubstitute and `Substitute="^.+$":"1","^$":"0"` in that order.
- Add `-File` to `Get-ChildItem -Recurse -Include *.ini` to avoid directory ReadAllBytes errors. Parenthesize PowerShell 5.1 formatting expressions to keep Write-Host from reading -f as ForegroundColor. Use a backtick to escape quotes or `git commit -F file` for long messages.
- Logging maps error to ERRO, warning and notice to WARN and other levels to NOTE.
- Track [issue 16](https://github.com/CDNSPTR/WebView2_Rainmeter_Plugin/issues/16) for per-instance ClickThrough (use one measure per skin), [18](https://github.com/CDNSPTR/WebView2_Rainmeter_Plugin/issues/18) for API injection into all frames (avoid third-party content and JS secrets), and [20](https://github.com/CDNSPTR/WebView2_Rainmeter_Plugin/issues/20) for GPU process retention in long sessions.
