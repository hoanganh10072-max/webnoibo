CREATE TABLE task_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id),
  author_id uuid NOT NULL REFERENCES users(id),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 160),
  description text NOT NULL CHECK (char_length(trim(description)) BETWEEN 1 AND 4000),
  support_needed text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_SUPPORT', 'RESOLVED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX task_issues_queue ON task_issues(status, updated_at DESC);
CREATE INDEX task_issues_author ON task_issues(author_id, updated_at DESC);
CREATE INDEX task_issues_task ON task_issues(task_id);

CREATE TABLE task_issue_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id uuid NOT NULL REFERENCES task_issues(id),
  responder_id uuid NOT NULL REFERENCES users(id),
  message text NOT NULL CHECK (char_length(trim(message)) BETWEEN 1 AND 4000),
  status text NOT NULL CHECK (status IN ('IN_SUPPORT', 'RESOLVED')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX task_issue_responses_thread ON task_issue_responses(issue_id, created_at, id);
CREATE TRIGGER immutable_task_issue_responses BEFORE UPDATE OR DELETE ON task_issue_responses
FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

ALTER TABLE notifications ADD COLUMN task_issue_id uuid REFERENCES task_issues(id);
