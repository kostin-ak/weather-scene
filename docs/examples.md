**English** | [<kbd> Русский </kbd>](ru/examples.md)

# Weather Scene examples

Choose one pair. The weather file supplies demo readings. The matching rule also works with live weather.

| Weather | Rule | Expected result |
|---|---|---|
| [Silver mist](../examples/silver-mist.json) | [Pearl frost](../examples/frost-glow.json) | At −7 °C and 170 m visibility twilight adds a pink sky and peach forecast accent. At night the accent turns blue. |
| [Crosswind](../examples/crosswind.json) | [Gust front](../examples/gust-front.json) | Rain from the west at 12 m/s with gusts to 21 m/s and amber highlights. |

## First run

1. Use **Download raw file** on both JSON files on GitHub. Keep the `.json` extension.
2. Put them directly inside `WeatherScene\@Resources\extensions`. Subdirectories are ignored.
3. Refresh the Rainmeter skin. Click the picture icon at the upper right and choose calendar mode.
4. Reopen the gallery. Search for **Серебряный туман** or **Боковой ветер** and select it. Allow a few seconds for the sky transition. Your data source stays configured.
5. Exit demo to restore the forecast. Leave the rule installed to see it with real weather. Remove its JSON and refresh to disable it.

Manually selecting a rule bypasses its main condition but retains `variants`. Select calendar mode again to resume automatic changes.

## Calendar and artwork

| Theme | Type | Behavior |
|---|---|---|
| [Lantern night](../examples/lantern-night.json) | `holiday` | February 5 from 17:30 until midnight. Four SVG paths add two lanterns to the built-in string lights. |
| [Midnight blue](../examples/midnight-blue.json) | `day` | 22:00 to 05:00, brighter from 23:30 to 01:30 near a full moon. |
| [December ice](../examples/december-ice.json) | `month` | All December. Palette changes with at least 80% ice and enough snow on roof or branches. |
| [Stargazing](examples/star.json) | `holiday` | One star every August 12. |
| [Lilac dusk](examples/dusk.json) | `day` | 19:00 to 23:00 in any season. |
| [Golden October](examples/october.json) | `month` | Warm distant forest throughout October. |

## Weather and weekly history

| Example | Activation | Preview |
|---|---|---|
| [Quiet snowfall](examples/winter.json) | `weather` based on WMO 73 | Search for Тихий снег |
| [Petal light](../examples/petal-light.json) | Spring bloom | Orchard after a warm week during spring |
| [Copper grove](../examples/copper-grove.json) | Falling leaves or ground litter | Autumn leaves |
| [Weekend flight](../examples/weekend-flight.json) | Birds and low sun on weekends except December 31 and January 1 | Migrating birds at dawn on a qualifying day or select the theme manually |
| [Clearing sky](examples/after-rain.json) | Daytime puddles after rain | Puddles after a downpour |
| [Roof drips](examples/thaw.json) | Above freezing with roof snow outside thunderstorms | Wet snow near freezing |

Themes change colors, drawings and decor. The widget calculates ice, snow, birds and plants. Use built-in scenes with prepared observations for weekly history tests.

## Edit a rule

Raise the visibility limit from `500` to `1000` in [frost-glow.json](../examples/frost-glow.json) for earlier activation. Assign a unique `id` and `label` to copies, save as UTF-8 and refresh.

| Syntax | Example |
|---|---|
| `all`, `any`, `not`, `ne`, `in`, `gt`, `gte`, `between` | [Gust front](../examples/gust-front.json) |
| `eq`, `lte`, `lt`, `priority`, `variants` | [Pearl frost](../examples/frost-glow.json) |
| `time`, crossing midnight, `null` | [Midnight blue](../examples/midnight-blue.json) |
| Date exclusions and weekdays | [Weekend flight](../examples/weekend-flight.json) |
| `base`, `current`, `solarHour`, `overrides` | [Silver mist](../examples/silver-mist.json) |
| `paths`, `decor`, `24:00` | [Lantern night](../examples/lantern-night.json) |

Automatic rules combine. Higher priority wins for shared fields. Start with one pair.

## Rainmeter settings

Open Settings to choose source, units and polling interval. Alternatively merge the desired lines into `[Variables]` in `WeatherScene\@Resources\config\settings.inc`, replacing matching keys only. Refresh the skin. Keep `.inc` files outside the extensions folder.

| Snippet | Settings |
|---|---|
| [Presets](../examples/settings/demo.inc) | Blizzard, mmHg and m/s. For custom scenes set `MockScenario` to their ID, such as `silver-mist`. |
| [Simulation](../examples/settings/simulation.inc) | Synthetic data, hPa and km/h. |
| [Open-Meteo](../examples/settings/openmeteo.inc) | Every 15 minutes, hPa and m/s. |
| [OpenWeatherMap](../examples/settings/openweather.inc) | `free`, mmHg and mph. Use `onecall` for a One Call subscription. |

Configure live locations locally. Enter OpenWeatherMap credentials only in the installed widget. Keep personal settings, caches and identifying screenshots private.

## Validate files

After installing dependencies, run from the project root.

```sh
npm run check:extensions -- examples/silver-mist.json examples/frost-glow.json
npm run check:extensions -- examples docs/examples
```

The second command checks all 16 JSON files, the installation limit. Each can be up to 256 KiB. Validation checks structure and conditions without changing the skin.

[Themes](extensions.md) · [Conditions](conditions.md) · [Weather](weather-extension.md)
