ALTER TABLE workspace ADD COLUMN pi_sync TEXT
    CHECK (pi_sync IS NULL OR (mode = 'personal' AND sync_account IS NULL AND json_valid(pi_sync)));
