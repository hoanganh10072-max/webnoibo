import { query, pool, type DB } from "../../infrastructure/database.js";
import { totals, sum } from "../../core/finance.js";
export async function serviceFinancials(caseId: string, db: DB = pool) {
  const rows = await query(
    `SELECT s.*,
 coalesce((SELECT sum(r.amount) FROM revenue_entries r WHERE r.service_id=s.id),0)::text AS revenue,
 coalesce((SELECT sum(a.amount) FROM payment_allocations a WHERE a.service_id=s.id),0)::text AS collected,
 coalesce((SELECT sum(a.amount) FROM refund_allocations a WHERE a.service_id=s.id),0)::text AS refunds,
 coalesce((SELECT sum(e.amount) FROM expenses e WHERE e.service_id=s.id AND NOT e.included_in_cost AND e.status IN ('APPROVED','PAID')),0)::text AS extra_cost,
 coalesce((SELECT sum(cr.amount) FROM commission_records cr JOIN tasks t ON t.id=cr.task_id WHERE t.service_id=s.id AND cr.status IN ('APPROVED','PAID')),0)::text AS commission
 FROM case_services s WHERE case_id=$1 ORDER BY s.created_at`,
    [caseId],
    db,
  );
  return rows.map((s) => ({ ...s, ...totals(s) }));
}
export function totalFinancials(services: any[]) {
  const keys = [
    "receivable",
    "revenue",
    "collected",
    "refunds",
    "net_collected",
    "debt",
    "cost",
    "expense",
    "commission",
    "gross_profit",
    "net_profit",
  ];
  return Object.fromEntries(
    keys.map((k) => [k, sum(services.map((s) => s[k]))]),
  );
}
