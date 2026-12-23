# Soko-kun Stats

Daily GitHub Release observations and weekly rankings for the OBS and audio plugin catalogs.

The scheduled Worker owns the shared D1 archive. Each catalog receives all candidates in order over a service binding and enforces its own listing policy. A local SQLite copy supports offline analysis. Catalog reads never depend on the analysis host.

- [Data contract](docs/data.md)
- [Operations](docs/operations.md)
- [Example export](contracts/day.json)

Run the tests with Node.js 24 and Python 3.11 or newer.

```sh
npm ci
npm test
python3 -m unittest discover -s test
```
