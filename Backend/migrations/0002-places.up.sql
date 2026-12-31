-- What cafes, restaurants and activities can tell guests about themselves, and how often guests look.
BEGIN;

CREATE TABLE IF NOT EXISTS place_details (
  entry_id        uuid PRIMARY KEY REFERENCES tourism_entries(id) ON DELETE CASCADE,
  hours           jsonb,
  menu            jsonb,
  photos          text[],
  instagram       varchar(60),
  access_password text,
  updated_at      timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS place_stats (
  entry_id uuid NOT NULL REFERENCES tourism_entries(id) ON DELETE CASCADE,
  day      date NOT NULL,
  kind     varchar(20) NOT NULL,
  count    integer NOT NULL DEFAULT 0,
  PRIMARY KEY (entry_id, day, kind)
);

COMMIT;
