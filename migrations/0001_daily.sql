CREATE TABLE daily (
  warehouse TEXT NOT NULL CHECK(warehouse IN ('obs','audio')),
  repo INTEGER NOT NULL,
  day TEXT NOT NULL,
  total INTEGER CHECK(total >= 0),
  status TEXT NOT NULL CHECK(status IN ('legacy','ok','missing')),
  CHECK ((status='missing')=(total IS NULL)),
  PRIMARY KEY(warehouse,day,repo)
) WITHOUT ROWID;
CREATE INDEX daily_history ON daily(warehouse,repo,day);

-- One immutable observation shared by both catalogs.
CREATE TABLE observations (
  day TEXT NOT NULL, repo INTEGER NOT NULL, total INTEGER NOT NULL,
  observed_at TEXT NOT NULL, slug TEXT NOT NULL,
  PRIMARY KEY(day,repo)
) WITHOUT ROWID;
CREATE TABLE editions (
  day TEXT NOT NULL, release INTEGER NOT NULL, repo INTEGER NOT NULL,
  tag TEXT NOT NULL, published TEXT NOT NULL,
  PRIMARY KEY(day,release),
  FOREIGN KEY(day,repo) REFERENCES observations(day,repo)
) WITHOUT ROWID;
CREATE TABLE files (
  day TEXT NOT NULL, asset INTEGER NOT NULL, release INTEGER NOT NULL,
  name TEXT NOT NULL, created TEXT NOT NULL, downloads INTEGER NOT NULL CHECK(downloads >= 0),
  PRIMARY KEY(day,asset),
  FOREIGN KEY(day,release) REFERENCES editions(day,release)
) WITHOUT ROWID;
CREATE TABLE attempts (
  warehouse TEXT NOT NULL, repo INTEGER NOT NULL, tried INTEGER NOT NULL,
  PRIMARY KEY(warehouse,repo)
) WITHOUT ROWID;
CREATE TABLE publication (
  warehouse TEXT PRIMARY KEY, cutoff TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE archive (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1), through TEXT NOT NULL
);
