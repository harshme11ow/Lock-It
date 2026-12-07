CREATE TABLE workspace (
    mode TEXT PRIMARY KEY CHECK (mode IN ('personal', 'demo')),
    revision INTEGER NOT NULL CHECK (revision > 0),
    version INTEGER NOT NULL CHECK (version = 1),
    preferences TEXT CHECK (preferences IS NULL OR json_valid(preferences)),
    sync_account TEXT
) WITHOUT ROWID;

CREATE TABLE workspace_record (
    mode TEXT NOT NULL REFERENCES workspace(mode) ON DELETE CASCADE,
    collection TEXT NOT NULL CHECK (collection IN (
        'tasks','taskEvents','templates','plans','checks','responses','recovery','scores',
        'scoreEvents','scoreCorrections','sessions','wellness','notifications','debriefs','sync','conflicts','goalOutbox'
    )),
    id TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
    payload TEXT NOT NULL CHECK (json_valid(payload)),
    PRIMARY KEY (mode, collection, id)
) WITHOUT ROWID;

CREATE INDEX workspace_record_order ON workspace_record(mode, collection, ordinal);

