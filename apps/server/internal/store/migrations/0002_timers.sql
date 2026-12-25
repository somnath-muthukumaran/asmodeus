CREATE TABLE timers (kind TEXT NOT NULL, id TEXT NOT NULL, due INTEGER NOT NULL, PRIMARY KEY (kind, id));
CREATE INDEX timers_due ON timers (due);
