from datetime import date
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
