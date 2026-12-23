# Deploy and operate the statistics Worker

## Select the deployment mode

Before an ordinary deployment or a resume, manually run the [publication queries](#verify-a-publication). Require both `obs` and `audio` rows with their ranking cutoffs and generation counters. Schema migrations alone cannot restore these values. If a row is missing, use the explicit pause command (which does not require either row) and restore the shared D1 from a verified backup. Reconcile the history and counters with both catalogs before resuming. A producer generation must never regress behind the accepted generation.

Run `npm ci` from the repository root. Check the active version, Cron trigger, database and service bindings before and after each deployment. Both catalogs must expose the named `Statistics` entrypoint. Keep a dedicated public-read-only GitHub credential in the Worker secret `GITHUB_TOKEN`. When rotating it, verify a fresh observation before revoking the previous credential.

| Operation | Command | Collection |
| --- | --- | --- |
| Deploy or resume | `npm run deploy` | OBS and audio every 15 minutes |
| Pause both catalogs | `npm run deploy:pause` | The trigger remains registered. Scheduled events skip collection and delivery. |

The deploy script runs the tests before invoking `wrangler deploy`. Plain `wrangler deploy` uses the same active defaults without the test step. Any ordinary deployment ends a pause. Check for an intentional pause before updating the code.

Confirm `WAREHOUSES=obs,audio`, the UTC schedule `*/15 * * * *`, the shared D1 binding `DB` and both service bindings `OBS` and `AUDIO`. During a pause expect `WAREHOUSES=paused`. A pause leaves the last accepted rankings visible. After resuming, verify delivery to both catalogs at the next scheduled run. Check the first fresh observations after the UTC date changes. Existing daily totals can satisfy a run without a GitHub request. Each scheduled run attempts up to three outstanding repositories per catalog. Allow multiple runs and compare the full roster against the daily rows.
For each catalog that contacts GitHub, filter Worker logs by `event=github`, UTC `day` and `warehouse`. Each run reports:

- `requests` counts attempts, including network failures. `responses` counts HTTP responses, including errors. `stopStatus` identifies a 401, 403 or 429 response that stops the batch and is null otherwise.
- `rateSamples` counts valid `X-RateLimit-Remaining` values. `minRemaining` is the smallest observed value in this run. Zero means exhaustion. Null means no valid sample. Compare the sample count with the request count before drawing conclusions.
- `retries` counts repositories fetched again after an earlier attempt in the same UTC day. Reusing another catalog's observation does not count.

A run without GitHub requests emits no GitHub summary. Check publication logs separately. Their `remaining` field counts outstanding repositories.

The [custom domain](../wrangler.jsonc) serves only the collector. Before deploying, verify the Access application covers the entire hostname and its only policy allows the dedicated service token using Service Auth. Store the audience as a Worker secret using `npx wrangler secret put PI_AUDIENCE` after configuring Access. Keep the custom domain in `wrangler.jsonc` and verify the secret binding separately. Repeat the [collector access checks](collector.md#prepare-the-collector) after deployment. For initial setup, deploy with the audience unset and verify Access blocks unauthenticated clients. A request with the designated token should reach the disabled Worker and return 404. Then set the audience, repeat the checks and verify them again after a normal deployment. If access checks fail, remove the binding with `npx wrangler secret delete PI_AUDIENCE`, confirm the Worker returns no data and leave Access in place.

## Verify a publication

Run the first query on the shared D1 and the second on the catalog D1.

```sql
SELECT warehouse, cutoff, generation FROM publication;
```

```sql
SELECT generation, json_array_length(entries) AS candidates
FROM stats_publication WHERE singleton = 1;
```

- Compare the catalog's accepted generation with the successful Worker log for the same warehouse. The producer allocates its number before delivery. A higher producer number alone does not prove acceptance.
- Compare all non-removed repository IDs and names against the received entries. Check totals, dates and weekly increases against the [data contract](data.md). Check the newest `daily` rows for `missing` and confirm file sums for `ok` rows.
- Check `plugins.inspected_day` separately. The catalog's `inspectionsCompleted` counts completed inspections. Verify new downloads in the shared D1. In the statistics Worker log, `recorded` and `remaining` describe work for that run.

## Recover a catalog

1. If delivery fails, preserve the last accepted packet. Check the service binding, roster, generation and Worker logs. The other catalog can continue to receive deliveries. Never reset either generation.
2. If the shared D1 is unavailable, preserve the last working display until the data can be verified. For a code rollback, use a version that supports both catalogs and confirm the actual schedule and targets.
3. Before reverting to local collection, pause both catalogs, wait for in-flight updates to finish and back up all three databases. Use catalog versions that support the local reader and writer. Keep them in `live` until reconciliation is complete. Rebuild each `download_snapshots` table from exactly the active window of non-null daily totals, mapping GitHub repository IDs to internal plugin IDs. Stage and verify the replacement before applying it. Check for extra rows outside the window and stale totals on missing days. Preserve `inspected_day` and `inspection_attempt`.
4. Compare every date, total and rank before switching the rollback versions to `local`. To return to central collection, freeze local writes and reconcile new daily rows and cutoffs. Resume collection with `npm run deploy`. Wait for both catalogs to accept a newer generation. Compare both new packets with local results before returning the rollback versions to `live`. Then deploy the current catalog versions. Use the [publication checks](#verify-a-publication) above.

Follow the [collector checks](collector.md) before importing history or enabling the timer.
