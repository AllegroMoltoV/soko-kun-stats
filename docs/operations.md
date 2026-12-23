# Operating the archive

Apply the migrations before deployment. Keep warehouse bindings and schedules disabled until the catalog entrypoints and read-only GITHUB_TOKEN are ready. Export retained totals as a JSON array of repo (numeric GitHub ID), day and total. Run `node src/import.js obs <path>` or use audio as the first argument. Review the generated SQL before applying it to the statistics database. The last statement initializes publication with the latest retained date minus 15 days and generation zero. A repeat import only updates legacy values and preserves the publication counter. Compare every key and total before enabling publication. Do not import over native observations. Keep each catalog on local reads until a complete publication has been verified.

To pause collection, remove the schedule. Preserve D1. For a rollback, keep the independent inspection progress and restore the active window to the catalog before switching reads back.

Keep the export disabled until a dedicated Access application allows only the collector service token. Configure PI_AUDIENCE for that application and verify unauthenticated and unrelated clients are denied before enabling the timer. Keep workers.dev and previews disabled.

The collector reads STATS_URL (an HTTPS URL ending in /v1/daily), CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET from its service environment. Run pi/sync.py to resume. Use --replace YYYY-MM-DD to repair a previously imported date. Rebuild a lost copy by running against an empty database. Stop the timer and service independently of other host services.
