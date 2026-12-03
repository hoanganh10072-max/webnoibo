ALTER TABLE cases ADD COLUMN pending_assignments jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(pending_assignments) = 'array');
