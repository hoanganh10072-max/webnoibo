import { Router } from "express";
import { z } from "zod";
import { query, one } from "../../infrastructure/database.js";
import { date, uuid } from "../../core/http.js";
import { permit, scopeSQL, taskScopeSQL, has } from "../../core/auth.js";
import { branchCode, customerBranchSQL } from "../../core/branches.js";
import { totals } from "../../core/finance.js";
import { totalFinancials } from "../finance/service.js";
export const reports = Router();
reports.get("/dashboard", permit("cases.read"), async (req, res) => {
  const scoped =
    req.auth.adminLevel === 0 ? "c.created_by=$1" : scopeSQL(req, "c", 1);
  const branch = branchCode.optional().parse(req.query.branch) ?? null;
  const params = [req.auth.id, branch];
  const visible = `$1::uuid IS NOT NULL AND ($2::text IS NULL OR c.branch=$2)`;
  const active = `${visible}${req.auth.adminLevel === 0 ? " AND c.status<>'ARCHIVED'" : ""}`;
  const kpi = await one(
    `SELECT count(*)::int AS cases,count(*) FILTER(WHERE status IN ('PREPARING','PROCESSING','WAITING'))::int AS processing,count(*) FILTER(WHERE status IN ('PREPARING','PROCESSING','WAITING') AND due_at BETWEEN CURRENT_DATE AND CURRENT_DATE+3)::int AS upcoming,count(*) FILTER(WHERE status IN ('PREPARING','PROCESSING','WAITING') AND due_at<CURRENT_DATE)::int AS overdue FROM cases c WHERE ${scoped} AND ${active}`,
    params,
  );
  const customers =
    req.auth.scope === "ALL"
      ? await one(
          `SELECT count(*)::int AS n FROM customers cu WHERE cu.archived_at IS NULL AND ${customerBranchSQL("cu", 1)}`,
          [branch],
        )
      : await one(
          `SELECT count(DISTINCT customer_id)::int AS n FROM cases c WHERE ${scoped} AND ${active}`,
          params,
        );
  const deadlines = await query(
    `SELECT c.id,c.code,c.due_at,c.company_name,cu.name AS customer_name,u.name AS owner_name FROM cases c LEFT JOIN customers cu ON cu.id=c.customer_id JOIN users u ON u.id=c.owner_id WHERE ${scoped} AND ${visible} AND c.status IN ('PREPARING','PROCESSING','WAITING') AND c.due_at<=CURRENT_DATE+3 ORDER BY c.due_at LIMIT 5`,
    params,
  );
  const tasks = await one(
    `SELECT count(*) FILTER(WHERE t.status='COMPLETED')::int AS done,count(*)::int AS total FROM tasks t JOIN cases c ON c.id=t.case_id WHERE ${taskScopeSQL(req, "t", 1)} AND ${active}`,
    params,
  );
  const employeeCount = has(req, "employees.read")
    ? (await one("SELECT count(*)::int AS n FROM employees WHERE active"))!.n
    : null;
  res.json({
    kpi: { ...kpi, customers: customers!.n, employees: employeeCount },
    deadlines,
    tasks,
    workReports: await one(
      `SELECT count(*)::int AS total,count(*) FILTER(WHERE (tr.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date=CURRENT_DATE)::int AS today FROM task_reports tr JOIN tasks t ON t.id=tr.task_id JOIN cases c ON c.id=t.case_id WHERE ${taskScopeSQL(req, "t", 1)} AND ${visible}`,
      params,
    ),
    today: (await one("SELECT CURRENT_DATE::text AS today"))!.today,
  });
});
async function reportData(req: any) {
  const f = z
    .object({
      from: date,
      to: date,
      kind: z.enum(["", "PERSONAL", "BUSINESS"]).default(""),
      service: uuid.or(z.literal("")).default(""),
      owner: uuid.or(z.literal("")).default(""),
      branch: branchCode.optional(),
    })
    .refine((v) => v.to >= v.from, "Khoảng ngày không hợp lệ")
    .parse(req.query);
  const rows = await query(
    `SELECT s.*,c.code AS case_code,c.id AS case_id,c.received_at,c.company_name,cu.name AS customer_name,cu.kind,u.name AS owner_name,
 coalesce((SELECT sum(amount) FROM revenue_entries WHERE service_id=s.id),0)::text AS revenue,
 coalesce((SELECT sum(amount) FROM payment_allocations WHERE service_id=s.id),0)::text AS collected,
 coalesce((SELECT sum(amount) FROM refund_allocations WHERE service_id=s.id),0)::text AS refunds,
 coalesce((SELECT sum(amount) FROM expenses WHERE service_id=s.id AND NOT included_in_cost AND status IN ('APPROVED','PAID')),0)::text AS extra_cost,
 coalesce((SELECT sum(cr.amount) FROM commission_records cr JOIN tasks t ON t.id=cr.task_id WHERE t.service_id=s.id AND cr.status IN ('APPROVED','PAID')),0)::text AS commission
 FROM case_services s JOIN cases c ON c.id=s.case_id LEFT JOIN customers cu ON cu.id=c.customer_id JOIN users u ON u.id=c.owner_id
 WHERE c.received_at BETWEEN $1 AND $2 AND ($3='' OR cu.kind=$3) AND ($4::uuid IS NULL OR s.catalog_id=$4) AND ($5::uuid IS NULL OR c.owner_id=$5) AND ${scopeSQL(req, "c", 6)} AND $6::uuid IS NOT NULL AND ($7::text IS NULL OR c.branch=$7) ORDER BY c.received_at`,
    [
      f.from,
      f.to,
      f.kind,
      f.service || null,
      f.owner || null,
      req.auth.id,
      f.branch ?? null,
    ],
  );
  const services = rows.map((s) => ({ ...s, ...totals(s) }));
  const group = (key: string) => {
    const groups = new Map<string, any[]>();
    for (const s of services)
      groups.set(s[key], [...(groups.get(s[key]) || []), s]);
    return [...groups.entries()].map(([name, items]) => ({
      name,
      ...totalFinancials(items),
    }));
  };
  return {
    filters: f,
    totals: totalFinancials(services),
    services,
    byGroup: group("kind"),
    byService: group("name"),
    byEmployee: group("owner_name"),
    trend: group("received_at").map((g) => ({ ...g, date: g.name })),
    definition:
      "Theo nhóm hồ sơ tiếp nhận trong khoảng ngày; số tài chính lũy kế đến hiện tại. Biểu đồ là doanh số phí dịch vụ theo ngày tiếp nhận. Khoản thu không thay thế doanh thu.",
  };
}
reports.get("/reports", permit("reports.read"), async (req, res) =>
  res.json(await reportData(req)),
);
export function csvCell(v: unknown) {
  let value = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(value)) value = "'" + value;
  return '"' + value.replaceAll('"', '""') + '"';
}
reports.get("/reports/export", permit("reports.read"), async (req, res) => {
  const data = await reportData(req);
  const columns = [
    "case_code",
    "customer_name",
    "name",
    "receivable",
    "revenue",
    "collected",
    "refunds",
    "debt",
    "cost",
    "expense",
    "commission",
    "gross_profit",
    "net_profit",
  ];
  const header = [
    "Mã hồ sơ",
    "Khách hàng",
    "Dịch vụ",
    "Phí phải thu",
    "Doanh thu ghi nhận",
    "Đã thu",
    "Hoàn tiền",
    "Công nợ",
    "Giá vốn",
    "Chi phí ngoài giá vốn",
    "Hoa hồng đã duyệt",
    "Lợi nhuận gộp",
    "Lợi nhuận sau chia",
  ];
  const csv =
    "\uFEFF" +
    [header, ...data.services.map((s) => columns.map((k) => s[k]))]
      .map((r) => r.map(csvCell).join(","))
      .join("\r\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="kun-global-report.csv"',
  );
  res.send(csv);
});
