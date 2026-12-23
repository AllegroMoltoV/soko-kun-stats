"""Synchronize closed UTC days using a read-only Access service token."""
import argparse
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


def sync(db, read, correction=None):
    db.execute("CREATE TABLE IF NOT EXISTS days(day TEXT PRIMARY KEY, payload TEXT NOT NULL)")
    bounds = read(None)
    require(bounds["version"] == 1)
    first, last = map(date.fromisoformat, (bounds["first"], bounds["through"]))
    low, high = db.execute("SELECT min(day), max(day) FROM days").fetchone()
    if low:
        require(first == date.fromisoformat(low))
    day = date.fromisoformat(high) + ONE if high else first
    if correction:
        require(first <= correction < day and correction <= last)
        day = last = correction
    while day <= last:
        packet = read(day)
        validate(packet, day)
        with db:
            db.execute("INSERT OR REPLACE INTO days VALUES (?, ?)",
                       (day.isoformat(), json.dumps(packet, separators=(",", ":"))))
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
    current = metrics(json.loads(pair[0][1]))
    before = metrics(json.loads(pair[1][1])) if len(pair) == 2 else {}
    result = []
    for key in sorted(current.keys() | before.keys()):
        value, old = current.get(key), before.get(key)
        change = value - old if old is not None and value is not None else None
        state = ("absent" if key not in current else "missing" if value is None
                 else "no_baseline" if old is None else "comparable")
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
    headers = {"CF-Access-Client-Id": os.environ["CF_ACCESS_CLIENT_ID"],
               "CF-Access-Client-Secret": os.environ["CF_ACCESS_CLIENT_SECRET"]}
    client = build_opener(NoRedirect())

    def read(day):
        path = url + ("?day=" + day.isoformat() if day else "")
        with client.open(Request(path, headers=headers), timeout=30) as response:
            return json.load(response)

    db = sqlite3.connect(opt.database)
    sync(db, read, opt.replace)
    print(json.dumps(report(db)))


if __name__ == "__main__":
    main()
