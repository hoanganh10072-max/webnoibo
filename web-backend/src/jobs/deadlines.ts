import { query } from "../infrastructure/database.js";
export async function deadlineNotifications() {
  await query(
    `INSERT INTO notifications(user_id,title,message,case_id,dedupe_key) SELECT t.assignee_id,'Nhắc hạn xử lý',t.title||' • '||c.code,t.case_id,'deadline:'||t.id::text||':'||CURRENT_DATE::text FROM tasks t JOIN cases c ON c.id=t.case_id WHERE t.status<>'COMPLETED' AND c.status IN ('PREPARING','PROCESSING','WAITING') AND t.due_at<=CURRENT_DATE+3 ON CONFLICT(dedupe_key) DO NOTHING`,
  );
}
