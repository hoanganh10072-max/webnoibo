ALTER TABLE cases
  ADD COLUMN time_slot text CHECK (time_slot IN ('AM', 'PM'));
