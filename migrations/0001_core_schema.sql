PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS films (
  id TEXT PRIMARY KEY,
  spine_number INTEGER NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  original_title TEXT,
  release_year INTEGER NOT NULL CHECK (release_year BETWEEN 1888 AND 2100),
  country TEXT NOT NULL,
  language TEXT NOT NULL,
  runtime_minutes INTEGER NOT NULL CHECK (runtime_minutes BETWEEN 1 AND 1200),
  synopsis TEXT NOT NULL,
  editorial_note TEXT,
  poster_url TEXT,
  trailer_url TEXT,
  is_featured INTEGER NOT NULL DEFAULT 0,
  is_underrated INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
  date_added TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS film_people (
  film_id TEXT NOT NULL REFERENCES films(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('director', 'cast')),
  billing_order INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (film_id, person_id, role)
);

CREATE TABLE IF NOT EXISTS genres (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS film_genres (
  film_id TEXT NOT NULL REFERENCES films(id) ON DELETE CASCADE,
  genre_id TEXT NOT NULL REFERENCES genres(id) ON DELETE CASCADE,
  PRIMARY KEY (film_id, genre_id)
);

CREATE TABLE IF NOT EXISTS themes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS film_themes (
  film_id TEXT NOT NULL REFERENCES films(id) ON DELETE CASCADE,
  theme_id TEXT NOT NULL REFERENCES themes(id) ON DELETE CASCADE,
  PRIMARY KEY (film_id, theme_id)
);

CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  subtitle TEXT,
  description TEXT,
  accent_color TEXT DEFAULT '#C2A267',
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS collection_films (
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  film_id TEXT NOT NULL REFERENCES films(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (collection_id, film_id)
);

CREATE TABLE IF NOT EXISTS viewing_links (
  id TEXT PRIMARY KEY,
  film_id TEXT NOT NULL REFERENCES films(id) ON DELETE CASCADE,
  platform_name TEXT NOT NULL,
  url TEXT NOT NULL,
  viewing_type TEXT NOT NULL CHECK (viewing_type IN ('free', 'subscription', 'rental', 'purchase')),
  regional_availability TEXT NOT NULL DEFAULT 'Global',
  last_verified_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (film_id, url)
);

CREATE TABLE IF NOT EXISTS community_submissions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  release_year INTEGER,
  director TEXT,
  country TEXT,
  language TEXT,
  reason TEXT NOT NULL,
  suggested_viewing_url TEXT,
  submitter_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS broken_link_reports (
  id TEXT PRIMARY KEY,
  film_id TEXT REFERENCES films(id) ON DELETE SET NULL,
  viewing_link_id TEXT REFERENCES viewing_links(id) ON DELETE SET NULL,
  issue_type TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  resolved_by TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_films_status_spine ON films (status, spine_number);
CREATE INDEX IF NOT EXISTS idx_films_year ON films (release_year);
CREATE INDEX IF NOT EXISTS idx_films_country ON films (country);
CREATE INDEX IF NOT EXISTS idx_films_language ON films (language);
CREATE INDEX IF NOT EXISTS idx_viewing_links_film ON viewing_links (film_id);
CREATE INDEX IF NOT EXISTS idx_submissions_status ON community_submissions (status, created_at);
CREATE INDEX IF NOT EXISTS idx_reports_status ON broken_link_reports (status, created_at);
