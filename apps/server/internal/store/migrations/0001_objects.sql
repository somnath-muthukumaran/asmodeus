CREATE TABLE objects (
	kind TEXT NOT NULL,
	id TEXT NOT NULL,
	revision INTEGER NOT NULL,
	item_kind TEXT NOT NULL DEFAULT '',
	item_id TEXT NOT NULL DEFAULT '',
	body TEXT NOT NULL,
	PRIMARY KEY (kind, id)
);
CREATE INDEX objects_item ON objects (kind, item_kind, item_id);

CREATE TABLE events (number INTEGER PRIMARY KEY AUTOINCREMENT, body TEXT NOT NULL);
CREATE TRIGGER events_no_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'an event is never changed'); END;
CREATE TRIGGER events_no_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'an event is never removed'); END;

CREATE TABLE commands (
	actor_id TEXT NOT NULL,
	command_id TEXT NOT NULL,
	command TEXT NOT NULL,
	content TEXT NOT NULL,
	answer TEXT NOT NULL,
	PRIMARY KEY (actor_id, command_id)
);
CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
CREATE TABLE sessions (token_hash BLOB PRIMARY KEY, person_id TEXT NOT NULL);
CREATE TABLE job_tokens (job_id TEXT PRIMARY KEY, token_hash BLOB NOT NULL);

CREATE TABLE old_documents (id TEXT NOT NULL, version INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY (id, version));
CREATE TRIGGER old_documents_no_update BEFORE UPDATE ON old_documents BEGIN SELECT RAISE(ABORT, 'an old document is never changed'); END;
CREATE TRIGGER old_documents_no_delete BEFORE DELETE ON old_documents BEGIN SELECT RAISE(ABORT, 'an old document is never removed'); END;

CREATE TABLE reports (job_id TEXT NOT NULL, delivery INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY (job_id, delivery));
