ALTER TABLE workspace ADD COLUMN reinforcement TEXT
    CHECK (reinforcement IS NULL OR (json_valid(reinforcement) AND json_type(reinforcement) = 'object'));
