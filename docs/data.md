# Data contract

## Daily observations

The Worker checks the public repository ID before reading the first 100 release records. It excludes drafts, includes prereleases and sums the download counters of all attached files. This measures downloads across GitHub, including files the catalog does not link. A missing counter contributes zero. An unsuccessful request provides no observation.

| Shared D1 table | Meaning |
| --- | --- |
| `daily` | One total per catalog, UTC date and GitHub repository ID. `legacy` has a migrated total without file details. `ok` references a successful observation. `missing` has a null total. |
| `observations` | One successful measurement per repository and UTC date, shared across catalogs. The slug and timestamp identify the observation. |
| `editions` | Release IDs in the response, including releases with no attached files. |
| `files` | Asset ID, release ID, filename, creation time and cumulative counter on the observation date. |
| `attempts` | Last attempt per catalog and repository for retry ordering. |
| `publication` | Ranking cutoff and generated sequence number per catalog. |
| `archive` | Last closed UTC date available to the collector. |

A file can leave the response when a release falls outside the first page. Its absence alone provides no evidence of deletion or a zero count. A replacement with the same name and a different asset ID starts a separate series.

## Rankings and delivery

The cutoff advances to 15 days before a successful recording date for that catalog. Earlier rows remain in the archive. Within this window the Worker subtracts the latest total at least seven days before the latest successful measurement from that measurement. Gaps can extend the comparison period. A negative difference becomes zero. A missing baseline yields null.

The [OBS](https://github.com/AllegroMoltoV/plugin-soko-kun/blob/main/docs/design/data-model.md#stats_publication) and [audio](https://github.com/AllegroMoltoV/audio-plugin-soko-kun/blob/main/docs/design/data-model.md#stats_publication) catalogs expose the named `Statistics` entrypoint through service bindings. The warehouse key selects the catalog. The binding grants access.

| Method | Contract |
| --- | --- |
| `targets(warehouse)` | Returns every non-removed repository with numeric `id`, `owner` and `repo`. |
| `publish({warehouse, generation, entries})` | Sends the full roster. Each entry contains `id`, `repo`, `day`, `total` and `weekly`. The three measurements are null if the window contains no successful total. |

The Worker orders candidates by weekly increase, then repository name using `localeCompare`. Each catalog accepts only a newer generation matching its current roster. In live mode the site applies its current listing policy and shows up to five positive increases. A newly hidden plugin therefore leaves the ranking without waiting for another delivery.

## Private export

`GET /v1/daily` returns `version`, `first` and `through`. An empty `?day=` also returns this range. Adding `?day=YYYY-MM-DD` returns a [version 1 daily packet](../contracts/day.json). IDs are decimal strings. The counts array follows the order `daily`, `observations`, `editions`, `files`.

A successful run across all enabled catalogs can close the preceding UTC date even if some repositories are missing. A date in range can have empty arrays. Closed dates are protected against late native inserts. Legacy imports can still add historical data.

The endpoint returns 404 when disabled, 403 for an unexpected Access audience, 405 for a non-GET request to the enabled endpoint, 503 before a range is available and 400 for an invalid or out-of-range date.
