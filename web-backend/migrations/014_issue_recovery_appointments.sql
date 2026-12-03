ALTER TABLE task_issue_responses
  ADD COLUMN recovery_due_at date,
  ADD CONSTRAINT task_issue_recovery_in_support
    CHECK (recovery_due_at IS NULL OR status = 'IN_SUPPORT');
