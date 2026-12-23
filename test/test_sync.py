from contextlib import closing
from datetime import date
from tempfile import TemporaryDirectory
import json
from pathlib import Path
import sqlite3
from unittest import TestCase
from pi.sync import report, sync


class Archive(TestCase):
    def test_resume_and_repair(self):
        db = sqlite3.connect(":memory:")
        broken = True

        def read(day):
            if not day:
                return dict(version=1, first="2026-12-01", through="2026-12-20")
            packet = json.loads(Path("contracts/day.json").read_text())
            packet["day"] = day.isoformat()
            if broken and day.day == 18:
                packet["files"].clear()
            return packet

        with self.assertRaises(ValueError):
            sync(db, read)
        self.assertEqual(db.execute("SELECT count(*) FROM days").fetchone()[0], 17)
        with self.assertRaises(ValueError):
            sync(db, read, date(2026, 12, 19))
        broken = False
        sync(db, read)
        sync(db, read, date(2026, 12, 5))
        self.assertIn(["2026-12-20", "release", "23", "comparable", 0, 0], report(db))
        fresh = sqlite3.connect(":memory:")
        sync(fresh, read)
        self.assertEqual(list(db.execute("SELECT * FROM days ORDER BY day")),
                         list(fresh.execute("SELECT * FROM days ORDER BY day")))


class Continuity(TestCase):
    def read(self, day):
        if not day:
            return dict(version=1, first="2026-12-01", through="2026-12-03")
        packet = json.loads(Path("contracts/day.json").read_text())
        packet["day"] = day.isoformat()
        return packet

    def test_gap_blocks_resume_correction_and_change(self):
        db = sqlite3.connect(":memory:")
        sync(db, self.read)
        db.execute("DELETE FROM days WHERE day='2026-12-02'")
        with self.assertRaises(ValueError):
            sync(db, self.read)
        with self.assertRaises(ValueError):
            sync(db, self.read, date(2026, 12, 2))
        with self.assertRaises(ValueError):
            report(db)

    def test_busy_writer_cannot_start_another_import(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "copy.sqlite"
            with closing(sqlite3.connect(path)) as first, closing(sqlite3.connect(path)) as second:
                def competing_read(day):
                    if day and day.day == 2:
                        with self.assertRaisesRegex(sqlite3.OperationalError, "locked"):
                            sync(second, self.read, date(2026, 12, 1))
                    return self.read(day)

                sync(first, competing_read)
                sync(second, self.read)
                self.assertEqual(len(report(second)), 6)

    def test_missing_is_distinct_from_zero_and_absent_assets(self):
        db = sqlite3.connect(":memory:")
        sync(db, self.read)
        day = date(2026, 12, 3)
        packet = self.read(day)
        packet["files"] = []
        packet["counts"][3] = 0
        packet["observations"][0]["total"] = 0
        for row in packet["daily"]:
            row["total"] = 0

        def read(d):
            return packet if d else self.read(None)

        sync(db, read, day)
        self.assertIn(["2026-12-03", "asset", "32", "outside_response", None, None], report(db))
        self.assertIn(["2026-12-03", "obs", "7", "comparable", 0, -15], report(db))
        packet["observations"] = packet["editions"] = []
        packet["counts"] = [2, 0, 0, 0]
        packet["daily"][0].update(status="missing", total=None)
        packet["daily"][1].update(status="legacy", total=0)
        sync(db, read, day)
        self.assertIn(["2026-12-03", "obs", "7", "missing", None, None], report(db))
        self.assertIn(["2026-12-03", "audio", "7", "legacy", 0, -15], report(db))
        self.assertIn(["2026-12-03", "asset", "32", "unobserved", None, None], report(db))
        packet["daily"] = []
        packet["counts"][0] = 0
        sync(db, read, day)
        self.assertIn(["2026-12-03", "day", None, "empty", None, None], report(db))
