ALTER TABLE employees
  ADD COLUMN branch text CHECK (branch IN ('HCM', 'HN'));
