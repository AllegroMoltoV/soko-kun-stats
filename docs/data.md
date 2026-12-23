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

The Worker orders candidates by weekly increase, then repository name using `localeCompare`. Each catalog accepts only a newer generation matching its current roster. The site applies its current listing policy and shows up to five positive increases. A newly hidden plugin therefore leaves the ranking without waiting for another delivery.

## Private export

`GET /v1/daily` returns `version`, `first` and `through`. An empty `?day=` also returns this range. Adding `?day=YYYY-MM-DD` returns a [version 1 daily packet](../contracts/day.json). IDs are decimal strings. The counts array follows the order `daily`, `observations`, `editions`, `files`.

A run that completes processing for both catalogs advances `through` to the preceding UTC date even if individual repositories are missing. A closed date is eligible for export. Closure does not guarantee a successful measurement for every repository. For example, measurements from December 24 UTC become eligible on December 25 UTC at the earliest. Comparing file counts from December 24 and 25 requires both days to have closed, no earlier than December 26 UTC. A date in range can have empty arrays. Closed dates are protected against late native inserts.

The endpoint returns 404 when disabled, 403 for an unexpected Access audience, 405 for a non-GET request to the enabled endpoint, 503 before a range is available and 400 for an invalid or out-of-range date.

## Offline report

The collector writes a JSON array to standard output. Each row contains the latest UTC date, scope, ID, state, total and change. Scope is `obs` or `audio` for a catalog total by repository ID, `repo` for a shared observation, `release` for a sum by release ID, or `asset` for a file by asset ID. A `day` row identifies an empty packet. A database with no imported dates yields an empty array.

| State | Meaning |
| --- | --- |
| `comparable` | The latest measured total and a numeric total for the preceding UTC date are available. |
| `no_baseline` | The latest measured total has no numeric total on the preceding UTC date. |
| `legacy` | The current catalog total came from historical data without file details. |
| `missing` | The daily total is unavailable. This includes repositories that were never attempted. |
| `absent` | The previous catalog row has no corresponding row in the latest packet. |
| `outside_response` | A previous release or asset is absent from its repository's latest successful response. |
| `unobserved` | A previous repository, release or asset lacks a current repository observation. The cause is unknown. |
| `empty` | The latest packet has no rows. ID, total and change are null. |

Change is the latest total minus the previous day's total, including decreases and comparisons involving numeric legacy totals. If either side is absent or null, change is null. A recorded zero is a numeric total. Missing days in the local date sequence block synchronization.
