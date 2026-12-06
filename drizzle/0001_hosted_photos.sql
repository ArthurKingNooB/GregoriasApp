CREATE TABLE IF NOT EXISTS hosted_photo_chunks (
  id TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 0),
  content_type TEXT NOT NULL,
  bytes BLOB NOT NULL,
  PRIMARY KEY (id, position)
);
