CREATE TABLE meta (name TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE devices (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL,
    created TEXT NOT NULL, revoked TEXT
);
CREATE TABLE changes (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    scope TEXT NOT NULL, kind TEXT NOT NULL, entity TEXT NOT NULL,
    revision INTEGER NOT NULL, payload TEXT NOT NULL CHECK (json_valid(payload)),
    device TEXT NOT NULL REFERENCES devices(id), op TEXT NOT NULL,
    received TEXT NOT NULL, resolution INTEGER NOT NULL,
    UNIQUE (kind, entity, revision)
);
CREATE INDEX change_feed ON changes(scope, sequence);
CREATE TABLE heads (
    kind TEXT NOT NULL, entity TEXT NOT NULL, sequence INTEGER NOT NULL REFERENCES changes(sequence),
    PRIMARY KEY (kind, entity)
);
CREATE TABLE receipts (
    op TEXT PRIMARY KEY, device TEXT NOT NULL REFERENCES devices(id),
    request_hash TEXT NOT NULL, sequence INTEGER NOT NULL REFERENCES changes(sequence)
);
