"""Synchronize closed UTC days using a read-only Access service token."""
import argparse
from contextlib import closing, contextmanager
from datetime import date, timedelta
import json
import os
import sqlite3
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler

ONE = timedelta(days=1)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def require(value):
    if not value:
        raise ValueError("Incomplete or incompatible daily export")


def validate(packet, day):
    require(packet["version"] == 1 and packet["day"] == day.isoformat())
    groups = [packet[k] for k in ("daily", "observations", "editions", "files")]
    require(packet["counts"] == list(map(len, groups)))
    daily, observations, editions, files = groups
    for items, keys in zip(groups, [("warehouse","repo"), ("repo",), ("release",), ("asset",)]):
        require(len({tuple(x[k] for k in keys) for x in items}) == len(items))
        for item in items:
            for key in ("repo", "release", "asset"):
                if key in item:
                    require(item[key].isascii() and item[key].isdigit())
    totals = {x["repo"]: 0 for x in observations}
    releases = {x["release"]: x["repo"] for x in editions}
    require(set(releases.values()) <= totals.keys())
    for item in files:
        n = item["downloads"]
        require(type(n) is int and n >= 0)
        totals[releases[item["release"]]] += n
    for item in observations:
        require(item["total"] == totals[item["repo"]])
    for item in daily:
        require(item["warehouse"] in ("audio", "obs"))
        require(item["status"] in ("ok", "missing", "legacy"))
        if item["status"] == "missing":
            require(item["total"] is None)
        else:
            require(type(item["total"]) is int and item["total"] >= 0)
            if item["status"] == "ok":
                require(item["total"] == totals[item["repo"]])


@contextmanager
def writer(db):
    # A separate SQLite lock spans HTTP requests and individual day commits.
    path = db.execute("PRAGMA database_list").fetchone()[2]
    if not path:
        yield
        return
    with closing(sqlite3.connect(path + ".lock", timeout=0)) as lock:
        lock.execute("BEGIN IMMEDIATE")
        yield


def sync(db, read, correction=None):
    with writer(db):
        import_days(db, read, correction)


def import_days(db, read, correction):
    db.execute("CREATE TABLE IF NOT EXISTS days(day TEXT PRIMARY KEY, payload TEXT NOT NULL)")
    bounds = read(None)
    require(bounds["version"] == 1)
    first, last = map(date.fromisoformat, (bounds["first"], bounds["through"]))
    day = first
    for (stored,) in db.execute("SELECT day FROM days ORDER BY day"):
        if stored != day.isoformat() or day > last:
            raise ValueError("Local dates differ from the export range. Rebuild a separate copy.")
        day += ONE
    if correction:
        require(first <= correction < day and correction <= last)
        day = last = correction
    while day <= last:
        packet = read(day)
        validate(packet, day)
        with db:
            payload = json.dumps(packet, separators=(",", ":"))
            if correction:
                updated = db.execute("UPDATE days SET payload=? WHERE day=?", (payload, day.isoformat()))
                require(updated.rowcount == 1)
            else:
                db.execute("INSERT INTO days VALUES (?, ?)", (day.isoformat(), payload))
        day += ONE


def metrics(packet):
    rows = {}
    for item in packet["daily"]:
        rows[(item["warehouse"], item["repo"])] = item["total"]
    for item in packet["observations"]:
        rows[("repo", item["repo"])] = item["total"]
    for item in packet["editions"]:
        rows[("release", item["release"])] = 0
    for item in packet["files"]:
        rows[("release", item["release"])] += item["downloads"]
        rows[("asset", item["asset"])] = item["downloads"]
    return rows


def report(db):
    pair = db.execute("SELECT day,payload FROM days ORDER BY day DESC LIMIT 2").fetchall()
    if not pair:
        return []
    if len(pair) == 2:
        require(date.fromisoformat(pair[0][0]) == date.fromisoformat(pair[1][0]) + ONE)
    latest = json.loads(pair[0][1])
    previous = json.loads(pair[1][1]) if len(pair) == 2 else None
    current = metrics(latest)
    before = metrics(previous) if previous else {}
    sources = {(d["warehouse"], d["repo"]): d["status"] for d in latest["daily"]}
    owners = {}
    if previous:
        releases = {e["release"]: e["repo"] for e in previous["editions"]}
        owners.update({("release", rid): repo for rid, repo in releases.items()})
        owners.update({("asset", f["asset"]): releases[f["release"]] for f in previous["files"]})
    result = [] if current else [[pair[0][0], "day", None, "empty", None, None]]
    for key in sorted(current.keys() | before.keys()):
        value, old = current.get(key), before.get(key)
        change = value - old if old is not None and value is not None else None
        if key not in current:
            if key in owners:
                state = "outside_response" if ("repo", owners[key]) in current else "unobserved"
            else:
                state = "unobserved" if key[0] == "repo" else "absent"
        elif value is None:
            state = "missing"
        elif sources.get(key) == "legacy":
            state = "legacy"
        else:
            state = "no_baseline" if old is None else "comparable"
        result.append([pair[0][0], *key, state, value, change])
    return result


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--replace", type=date.fromisoformat)
    args.add_argument("--database", default="/var/lib/soko-stats/stats.sqlite")
    opt = args.parse_args()
    url = os.environ["STATS_URL"]
    parsed = urlsplit(url)
    require(parsed.scheme == "https" and parsed.path == "/v1/daily" and not parsed.query)
    # Cloudflare can reject urllib's default user agent before Access evaluates the token.
    headers = {"User-Agent": "soko-kun-stats/1.0 (+https://github.com/AllegroMoltoV/soko-kun-stats)",
               "CF-Access-Client-Id": os.environ["CF_ACCESS_CLIENT_ID"],
               "CF-Access-Client-Secret": os.environ["CF_ACCESS_CLIENT_SECRET"]}
    client = build_opener(NoRedirect())

    def read(day):
        path = url + ("?day=" + day.isoformat() if day else "")
        with client.open(Request(path, headers=headers), timeout=30) as response:
            return json.load(response)

    with closing(sqlite3.connect(opt.database)) as db:
        sync(db, read, opt.replace)
        print(json.dumps(report(db)))


if __name__ == "__main__":
    main()
