ALTER TABLE tasks
  DROP CONSTRAINT tasks_status_check,
  ADD CONSTRAINT tasks_status_check CHECK (status IN ('WAITING','PROCESSING','COMPLETED','DECLINED')),
  ADD COLUMN decline_reason text,
  ADD CONSTRAINT tasks_decline_reason_check CHECK (
    (status='DECLINED' AND decline_reason IS NOT NULL AND length(btrim(decline_reason))>0)
    OR (status<>'DECLINED' AND decline_reason IS NULL)
  );
