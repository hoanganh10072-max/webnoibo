ALTER TABLE cases ADD COLUMN branch text NOT NULL DEFAULT 'HCM'
  CHECK (branch IN ('HCM', 'HN'));

CREATE INDEX cases_branch_received_at ON cases(branch, received_at);
