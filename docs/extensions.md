**English** | [<kbd> Русский </kbd>](ru/extensions.md)

# Custom scenes and themes

Save one UTF-8 JSON file per theme or scene. Copy it into `WeatherScene\@Resources\extensions` and refresh the skin. A linked installation uses [this folder](../skin/@Resources/extensions). Remove the file and refresh again to uninstall.

Try [Quiet snowfall](examples/winter.json). Search the gallery for **Тихий снег** after refreshing. Previewing keeps your real data source. For persistent use select preset scenarios in Settings, pick the scene and save.

| Type | Example | Activation |
|---|---|---|
| `rule` | [Clearing sky](examples/after-rain.json) | After rain while puddles remain |
| `rule` | [Roof drips](examples/thaw.json) | Above freezing with roof snow, except during thunderstorms |
| `weather` | [Quiet snowfall](examples/winter.json) | Manual scene selection |
| `day` | [Lilac dusk](examples/dusk.json) | Daily from 19:00 until 23:00 |
| `month` | [Golden October](examples/october.json) | Throughout October |
| `holiday` | [Stargazing](examples/star.json) | Every August 12 |

## Conditions

[Conditions](conditions.md) combine weather and calendar tests with priorities and variants. Try the roof drips rule with the wet snow near freezing scene.

## Time and priority

Calendar mode applies month, hour, holiday and rule layers in that order by default. Later matches override earlier colors. A manually selected theme stays active around the clock. Seasons, time and forecast still follow weather data. Live weather uses the provider’s time offset. Demos use the computer’s time zone.

## Theme format

```json
{
  "type": "day",
  "id": "late-evening",
  "label": "Late evening",
  "from": 21,
  "to": 5,
  "sky": "#57257c",
  "trees": "#182441",
  "accent": "#dbbaff"
}
```

`day` takes whole hours, including the start and excluding the end. It can cross midnight. Replace the hour fields with `"month": 10` for a month or `"date": "10-31"` for an annual holiday.

Use 2 to 40 lowercase Latin letters, digits and hyphens for `id`, starting with a letter. Labels allow up to 40 characters. Use `#RRGGBB` colors.

| Optional field | Effect |
|---|---|
| `sky` | Upper sky tint |
| `trees` | Distant forest |
| `accent` | Active forecast controls |
| `decor` | Built-in theme |
| `paths` | Up to 32 shapes with `d` and `fill` |

Choose `plain`, `newyear`, `christmas`, `hearts`, `spring`, `space`, `earth-day`, `may-day`, `moon`, `victory`, `country`, `school` or `halloween` for `decor`. SVG path data `d` allows 2048 characters per shape. The 380 × 620 canvas starts at the upper left. The forecast starts at y=318. Try placing a [star](examples/star.json) right of the temperature. Files cannot execute JavaScript, load external HTML or add Rainmeter commands.

## Limits

Use up to 16 files of 256 KiB each. Start filenames with a Latin letter or digit and use letters, digits, periods, hyphens or underscores. Git and the package exclude the folder contents. Check `extensions loaded` in the Rainmeter log. Vite reads this folder during `npm run dev`. A standalone browser build without the Rainmeter bridge cannot read local extensions.

[Weather scenario format](weather-extension.md) · [Example catalog](examples.md)
