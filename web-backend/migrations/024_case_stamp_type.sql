ALTER TABLE cases
  ADD COLUMN stamp_type text CHECK (stamp_type IN ('NORMAL', 'APOSTILLE'));
