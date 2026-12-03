import type { Request } from "express";
import { query, type DB } from "../infrastructure/database.js";
export async function audit(
  db: DB,
  req: Request,
  action: string,
  entity: string,
  id: string,
  before: unknown,
  after: unknown,
) {
  await query(
    "INSERT INTO audit_logs(actor_id,action,entity,entity_id,before_data,after_data,request_id) VALUES($1,$2,$3,$4,$5,$6,$7)",
    [
      req.auth?.id || null,
      action,
      entity,
      id,
      JSON.stringify(before ?? null),
      JSON.stringify(after ?? null),
      req.requestId,
    ],
    db,
  );
}
