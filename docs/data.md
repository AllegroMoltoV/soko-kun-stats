# Data contract

The unit of observation is a public repository on a UTC date. The first 100 release records are filtered to exclude drafts. Prereleases and every attached file count. An observation contains the release IDs, including releases without files. Missing files and failed reads do not imply zero downloads. Legacy totals have no file breakdown.

The weekly value uses the latest successful total and the most recent total at least seven days earlier within the catalog's active window. A negative difference becomes zero. A missing baseline yields null. Repositories tied on the weekly value are ordered by repository name. The catalog selects the first five positive results that are currently listed.

Named service bindings OBS and AUDIO expose targets(warehouse) and publish({warehouse,generation,entries}). Targets contain numeric id, owner and repo. Entries contain id, repo, day, total and weekly. A missing observation uses null for all three measurement fields.

The private GET /v1/daily returns version, first and through. With a day parameter it returns a closed UTC date in the [example format](../contracts/day.json). Counts follow daily, observations, editions, files order. IDs are decimal strings. Daily status is legacy, ok or missing. The analysis copy identifies observations by repository, releases by release ID and files by asset ID within each day.
