# Synchronize the offline copy

## Prepare the collector

After host handoff, use closed historical totals for the first manual sync. Keep the timer disabled. The initial import must include the earliest retained date from both catalogs. Keep the existing receiver, network configuration and credentials separate.

1. Protect a dedicated HTTPS endpoint with a Cloudflare Access Service Auth policy limited to the collector's service token. Keep workers.dev and preview URLs disabled. Set `PI_AUDIENCE` to that application's audience only after the policy is in place.
2. Verify rejection for an unauthenticated client and an unrelated service token. With the collector token verify rejection of update requests, then check the [range and a closed daily packet](data.md#private-export). Leave the timer off if any check fails.
3. Use the unprivileged `soko-stats` account and the paths in the [service unit](../pi/soko-stats.service). Install [sync.py](../pi/sync.py) at `/opt/soko-stats/sync.py`. Protect the service environment file `/etc/soko-stats/credentials` and set `STATS_URL` to an HTTPS URL with the exact path `/v1/daily` and no query string, plus `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`. Keep values out of source control, command lines and logs.
4. Check host capacity and set resource limits appropriate to the receiver's normal load. Start the service manually. Compare every closed date, catalog, repository ID, status and total with D1. Repeat the sync and check that the same range produces no changes. Confirm the receiver remains healthy.

## Enable scheduled imports

Verify fresh daily observations and delivery for both catalogs before enabling the [persistent timer](../pi/soko-stats.timer). Historical totals alone cannot verify file collection. The timer runs at 03:00 UTC (12:00 JST). Verify the [closed date range](data.md#private-export) before comparing the [offline report](data.md#offline-report) with the archive. For file-level changes, wait for two consecutive closed dates with successful file observations.

## Diagnose a rejected request

Use the collector's identifying User-Agent for access checks. A 403 with [Cloudflare error 1010](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1010/) can occur with the default Python urllib client before Access checks the service token. Check the installed collector version before rotating credentials. Keep the zone's security settings in place.

## Resume or repair

The collector stores a validated JSON packet per UTC date in `/var/lib/soko-stats/stats.sqlite`. It resumes on the day after the latest committed date. The collector reserves a sibling SQLite file ending in `.lock` for the duration of each import or correction. A competing writer exits immediately. Wait for the active job to finish before retrying. Leave the lock file in place. Before upgrading, stop the timer and wait for any running collector to exit. Install and verify the replacement before restoring the previous timer state.

- After an interruption, restart the service. The previous successful dates remain committed.
- For a known correction, stop the timer and wait for any active run to finish. Run the collector as the service account with the same protected environment and `--replace YYYY-MM-DD`. Only a previously imported date within the export range is eligible.
- If a date is missing inside the local sequence, the export range shrank, the first date changed or the copy was lost, use `--database` with a new empty path. Compare the rebuilt copy with the export before replacing the active database. Preserve the old copy until verification succeeds.
- If credentials expire, rotate the service token, verify authorized and denied requests again and resume the timer. If host resources are constrained, stop only this timer and its service.
