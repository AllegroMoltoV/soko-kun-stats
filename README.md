# Soko-kun Stats

Daily GitHub Release observations and weekly rankings for the OBS and audio plugin catalogs.

The Worker collects daily counts in one D1 archive. The [OBS catalog](https://github.com/AllegroMoltoV/plugin-soko-kun) and [audio catalog](https://github.com/AllegroMoltoV/audio-plugin-soko-kun) each decide which plugins to list. Each site serves rankings from its own database, even when collection or offline analysis is unavailable.

A plain `wrangler deploy` disables collection in this configuration. For an update, select the [deployment command](docs/operations.md#select-the-deployment-mode) that preserves the active catalogs.

- [Data contract](docs/data.md)
- [Deployment, cutover and rollback](docs/operations.md)
- [Offline analysis and recovery](docs/collector.md)
- [Example export](contracts/day.json)

Run the tests with Node.js 24 and Python 3.11 or newer.

```sh
npm ci
npm test
python3 -m unittest discover -s test
```
