**English** | [<kbd> Русский </kbd>](ru/conditions.md)

# Theme conditions

Copy [thaw.json](examples/thaw.json) into `WeatherScene\@Resources\extensions`, refresh the skin and select calendar mode. Preview wet snow near freezing. The accent changes between turquoise and gold with time. Switching to a frosty night deactivates the rule.

## Validate without Rainmeter

Run `npm run check:extensions -- docs/examples` at the project root. Pass individual JSON files or space-separated paths. Without arguments it checks the installed extension directory in this project. Invalid files print their name and cause exit code 1. Validation covers syntax and conditions. Use the gallery for a preview.

## Example

```json
{
  "type": "rule",
  "id": "winter-lights",
  "label": "Lake lights",
  "priority": 25,
  "when": {
    "all": [
      { "field": "ice", "op": "gte", "value": 0.8 },
      { "field": "roofSnowCm", "op": "gt", "value": 0.5 },
      { "field": "weekday", "op": "in", "value": [5, 6, 7] },
      { "time": { "from": "17:30", "to": "02:00" } },
      { "not": { "field": "code", "op": "in", "value": [45, 48] } }
    ]
  },
  "decor": "newyear",
  "accent": "#ace1ff",
  "variants": [
    {
      "when": { "field": "phase", "op": "eq", "value": "twilight" },
      "sky": "#89518c"
    }
  ]
}
```


Time and weekdays use forecast local time. After midnight the next weekday applies. Start minutes are inclusive, end minutes exclusive. `24:00` is valid only for an end.

## Logic

- `all` requires every child, `any` requires one, `not` reverses its child.
- `eq`, `ne` and `in` test strict equality, inequality and membership.
- `lt`, `lte`, `gt` and `gte` compare numbers. `between` includes both ordered bounds.
- Compare nullable fields to `null` with `eq` or `ne`. Numeric comparisons fail on missing data.
- `rule` requires `when`. For `day`, `month` and `holiday`, it supplements calendar checks. `weather` supplies data only.

## Available fields

| Group | Fields and units |
|---|---|
| Calendar | `date` MM-DD or YYYY-MM-DD, `month` 1–12, `day` 1–31, `weekday` 1 (Monday) to 7 |
| Season | `season` winter, spring, summer or autumn by hemisphere |
| Light | `solarElevation` degrees, `phase` day from −0.833°, twilight from −6° until day, night below −6°, `isDay` from provider |
| Ice and snow | `ice`, `drip` 0–1, estimated `roofSnowCm`, `branchSnowCm`, weekly `snowfallCm` over available hours, `snowHours` 0–168 |
| Plants | `bloom`, `autumn` (tree foliage), `leafFall`, `litter` (ground leaves) 0–1 |
| Water and warmth | `rainfallMm` rain and showers, `rainHours` observations including dry hours, `puddles` 0–1, `heatDays` degree days above 5 °C capped at 25 °C |
| Birds | `birds` flight suitability 0–1. Flocks appear intermittently above zero solar elevation |
| Air | `tempC`, `feelsLikeC`, `dewPointC` °C, `pressureHpa` hPa, `humidity` 0–1 |
| Wind | `windMs`, `gustMs` m/s, `windDirDeg` degrees |
| Precipitation | WMO `code`, `precipMmH`, `rainMmH` mm/h, `snowCmH` cm/h, `precipProb`, `snowMix` 0–1, `snowDepthM`, `freezingLevelM` metres or null |
| Sky | `cloudLow`, `cloudMid`, `cloudHigh`, `cloudTotal` 0–1, `visibilityM`, `uvIndex`, `shortwaveWm2`, `cape` |
| Astronomy | Nullable `moonPhase` 0–1 and Unix seconds `sunrise`, `sunset`, `moonrise`, `moonset` |
| Source | `locationName`, `lat`, `lon`, `source` (openmeteo, owm, mock, synthetic), `stale` true/false, `asOf` Unix seconds, `tzOffsetSec` |

Try [Clearing sky](examples/after-rain.json) with rain puddles to test pooled water, recent rain, current precipitation and sun altitude. Require full weekly snowfall coverage with `{"field":"snowHours","op":"eq","value":168}`. Demos use scene parameters for ice, snow and drips without accumulating history.

## Layering and performance

Automatic matches apply by ascending `priority` from −1000 to 1000. Month defaults to 10, day to 20, holiday to 30 and rule to 40. Ties follow registration order. Built-in holidays precede custom priority 30. Later matches replace specified fields only, including entire `paths` arrays. An empty array clears artwork.

Up to 16 `variants` each have `when` and [paint fields](extensions.md). Matches apply in order. Manual selection bypasses the main condition and keeps variants dynamic.

Loading validates and compiles comparisons. Limits per condition are depth 8, 64 nodes, 16 children per group and 32 values per list. Invalid input rejects the file. Weather updates, minute changes and theme choices trigger checks. Artwork updates only on style changes. Expressions cannot run file code.
