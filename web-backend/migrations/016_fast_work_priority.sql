ALTER TABLE cases
  DROP CONSTRAINT cases_priority_check,
  ADD CONSTRAINT cases_priority_check CHECK (priority IN ('LOW', 'NORMAL', 'FAST', 'HIGH'));

ALTER TABLE tasks
  DROP CONSTRAINT tasks_priority_check,
  ADD CONSTRAINT tasks_priority_check CHECK (priority IN ('LOW', 'NORMAL', 'FAST', 'HIGH'));
