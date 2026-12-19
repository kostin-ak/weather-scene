**English** | [<kbd> Русский </kbd>](ru/weather-extension.md)

# Custom weather scenarios

Each JSON file defines one `weather` scenario with a unique `id`, a `label`, an existing `base` scenario and a `current` object containing changes.

```json
{
  "type": "weather",
  "id": "river-blizzard",
  "label": "River blizzard",
  "base": "blizzard",
  "current": {
    "windMs": 12,
    "gustMs": 18,
    "visibilityM": 450,
    "precipMmH": 3,
    "snowCmH": 2.1
  },
  "solarHour": 16.5,
  "overrides": {
    "solarElevation": 4,
    "solarAzimuth": 240
  }
}
```

Start the ID with a lowercase Latin letter. Use lowercase Latin letters, digits and single hyphens between words, up to 64 characters. Use 1 to 80 plain text characters for the label.

Only change the readings you need. All other `current` values come from the base. Wind and gusts use m/s, visibility metres, temperature °C, `precipMmH` liquid equivalent mm/h and `snowCmH` fresh snow cm/h. Humidity, cloud cover, precipitation probability and snow fraction range from 0 to 1. Use a supported integer WMO `code`.

Optional `solarHour` ranges from 0 to 24 with noon at 12. Omitting it retains the base hour and sun position. Setting it recalculates the sun for the new hour. Explicit `overrides.solarElevation` and `overrides.solarAzimuth` in degrees take precedence.

For a programmatic check, pass parsed JSON to `registerWeather(data)` in `src/mocks/extensions.ts`. The demo catalog then exposes the ID until restart. Duplicate IDs, unknown fields and out-of-range values raise errors.
