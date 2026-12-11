CREATE TABLE donations (
  ticket TEXT PRIMARY KEY NOT NULL, vs TEXT NOT NULL UNIQUE,
  station INTEGER NOT NULL, minutes INTEGER NOT NULL, amount INTEGER NOT NULL,
  iban TEXT NOT NULL, note TEXT NOT NULL, created_day TEXT NOT NULL,
  requested INTEGER NOT NULL DEFAULT 0, movement TEXT UNIQUE, ends_at INTEGER
);
--> statement-breakpoint
CREATE INDEX donations_pending ON donations(iban,requested,movement,created_day);
--> statement-breakpoint
CREATE TABLE bank_poll (
  id INTEGER PRIMARY KEY, next_at INTEGER NOT NULL, failed INTEGER NOT NULL DEFAULT 0
);
