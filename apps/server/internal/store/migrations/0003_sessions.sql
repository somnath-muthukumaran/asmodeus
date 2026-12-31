-- The app makes a new session at its next start, so the old ones may go.
DROP TABLE sessions;
CREATE TABLE sessions (id TEXT PRIMARY KEY, token_hash BLOB NOT NULL UNIQUE, person_id TEXT NOT NULL, body TEXT NOT NULL);
CREATE INDEX sessions_person ON sessions (person_id);
CREATE TABLE sign_ins (id TEXT PRIMARY KEY, email TEXT NOT NULL, started INTEGER NOT NULL, body TEXT NOT NULL);
