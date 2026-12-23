# Deploy and operate the statistics Worker

## Select the deployment mode

Before each deployment, check the active Worker version, its `WAREHOUSES` value, both service bindings and the registered Cron schedule. Use the matching command for routine updates. Plain `wrangler deploy` uses the checked-in empty schedule and clears the collection targets.

| Intended state | Command | Targets | UTC schedule |
| --- | --- | --- | --- |
| Initial binding check or deliberate pause | `npm run deploy:idle` | None | None |
| OBS only | `npm run deploy:obs` | `obs` | Every 15 minutes |
| Both catalogs | `npm run deploy:both` | `obs,audio` | Every 15 minutes |

All three modes require the named `Statistics` entrypoints in both catalogs. Changing the schedule leaves the catalogs' display modes unchanged. After deployment, confirm the version, bindings, targets and schedule again. If an update paused collection, redeploy the intended active mode and check the next run.

## Prepare a catalog

1. Apply the catalog and statistics migrations to their respective databases. Keep only the catalog awaiting migration in `local`. Leave OBS in `live` during the audio cutover. Confirm both entrypoints with `npm run deploy:idle` before first use. During the audio migration keep OBS running.
2. Register a dedicated public-read-only GitHub credential as the statistics Worker secret `GITHUB_TOKEN`. Never copy a catalog OAuth secret. For rotation, install the replacement, verify a new successful observation, then revoke the previous credential.
3. Back up the catalog history and the shared D1 separately. Keep exports outside version control. Run this query on the selected catalog and save only the result array as JSON.

```sql
SELECT p.github_repo_id AS repo, d.day, d.total
FROM download_snapshots d JOIN plugins p ON p.id = d.plugin_id
ORDER BY repo, d.day;
```

4. Generate SQL with `node src/import.js obs <path>` or substitute `audio`. Review the target warehouse and all statements before applying the SQL to the shared D1. The last statement initializes a missing publication row at generation zero with a cutoff 15 days before the newest imported date.
5. Compare all repository IDs, dates and totals against `daily` for that warehouse. Repeat imports update matching legacy totals only. They preserve native observations, older rows, existing generations and the original cutoff. If the newest date advanced, reconcile the cutoff with the catalog's active window before comparing rankings. Stop on unexplained differences.

## Switch the display source

Work on one catalog at a time. Keep its local history available for rollback. Check that the previous steps used the correct database before changing any mode.

1. Set the catalog's singleton `stats_publication.mode` to `freeze` from `local`. This stops history writes while retaining local reads and daily inspection. Re-export and reconcile the final changes before enabling the new target. Return to `local` if the comparison fails.
2. Enable OBS first. Add audio only after the next UTC day's OBS update has been verified. Check the first accepted publication as described below. Imported totals for today can satisfy the daily target without a new GitHub request.
3. Switch from `freeze` to `live` only for the verified generation. Use a conditional update matching the singleton, previous mode and expected generation. Require exactly one changed row. If the generation moved, compare the new packet before trying again.
4. Compare the public list, top five and detail totals with their observation dates. Check that hiding a plugin removes it immediately and the next eligible entry takes its place in an isolated test. Verify new observations, inspected dates and the public ranking after the next UTC rollover.

## Verify a publication

Run the first query on the shared D1 and the second on the catalog D1.

```sql
SELECT warehouse, cutoff, generation FROM publication;
```

```sql
SELECT mode, generation, json_array_length(entries) AS candidates
FROM stats_publication WHERE singleton = 1;
```

- Compare the catalog's accepted generation with the successful Worker log for the same warehouse. The producer allocates its number before delivery. A higher producer number alone does not prove acceptance.
- Compare all non-removed repository IDs and names against the received entries. Check totals, dates and weekly increases against the [data contract](data.md). Check the newest `daily` rows for `missing` and confirm file sums for `ok` rows.
- Check `plugins.inspected_day` separately. The catalog's `downloadsRecorded` counts completed inspections even while history writes are disabled. In the statistics Worker log, `recorded` and `remaining` describe work for that run.

## Recover a catalog

1. If only delivery failed, preserve the last accepted packet. Check the binding, roster, generation and Worker logs before retrying. Avoid resetting either generation counter.
2. For a rollback, stop updates to the affected catalog. Use OBS-only mode to isolate audio. Pausing OBS with both enabled currently requires pausing both. Record the previous targets and preserve both databases.
3. Restore the active window of non-null daily totals using the mapping from GitHub repository ID to the catalog's internal plugin ID. Reconcile the rows and ranking before returning to `local`. Preserve `inspected_day` and `inspection_attempt` so failed README checks remain eligible for retry.
4. If the shared D1 is unavailable, preserve the last working display until the data can be verified. After recovery, restore the intended schedule and check delivery to every enabled catalog.

Keep the [analysis collector](collector.md) disabled until both catalog imports and the export access checks are complete.
