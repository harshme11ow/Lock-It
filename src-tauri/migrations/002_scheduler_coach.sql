ALTER TABLE workspace ADD COLUMN scheduler_observed_at TEXT;
ALTER TABLE workspace ADD COLUMN coach_observations TEXT NOT NULL DEFAULT '[]'
    CHECK (json_valid(coach_observations) AND json_type(coach_observations) = 'array');
