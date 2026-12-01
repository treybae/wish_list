-- Several named wish lists. The list Trey already had becomes "Main": public,
-- shown at the site's front page, and it can't be deleted. Any list can be
-- marked private, which hides it and its items from everyone but the signed-in
-- owner (the Worker enforces this; it isn't just hidden in the page).
CREATE TABLE IF NOT EXISTS lists (
  id          TEXT PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 32),
  name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  is_private  INTEGER NOT NULL DEFAULT 0 CHECK (is_private IN (0, 1)),
  is_main     INTEGER NOT NULL DEFAULT 0 CHECK (is_main IN (0, 1)),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
-- Only one list can be the main one.
CREATE UNIQUE INDEX IF NOT EXISTS lists_one_main ON lists (is_main) WHERE is_main = 1;

INSERT OR IGNORE INTO lists (id, name, is_private, is_main) VALUES ('main', 'Main', 0, 1);

-- Every existing item (the three books and the snow shovel) lands on Main.
-- SQLite can't add a REFERENCES column with a non-null default while foreign
-- keys are on, so the Worker checks that list_id names a real list.
ALTER TABLE items ADD COLUMN list_id TEXT NOT NULL DEFAULT 'main';
CREATE INDEX IF NOT EXISTS items_list ON items (list_id);
