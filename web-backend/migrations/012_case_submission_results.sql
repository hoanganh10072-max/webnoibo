ALTER TABLE task_issues
  ALTER COLUMN task_id DROP NOT NULL,
  ADD COLUMN case_id uuid REFERENCES cases(id),
  ADD CONSTRAINT task_issues_single_subject
    CHECK (num_nonnulls(task_id, case_id) = 1);

CREATE TABLE case_submission_results (
  case_id uuid NOT NULL REFERENCES cases(id),
  scheduled_for date NOT NULL,
  recorded_by uuid NOT NULL REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  issue_id uuid UNIQUE REFERENCES task_issues(id),
  rescheduled_for date,
  PRIMARY KEY (case_id, scheduled_for),
  CHECK (rescheduled_for IS NULL OR (issue_id IS NOT NULL AND rescheduled_for > scheduled_for))
);
CREATE INDEX case_submission_results_calendar ON case_submission_results(scheduled_for);
