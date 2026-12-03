import { Router } from "express";
import { z } from "zod";
import { query, one, transaction } from "../../infrastructure/database.js";
import { assert, uuid, text, money, date, paging } from "../../core/http.js";
import { permit, caseAccess, scopeSQL } from "../../core/auth.js";
import { audit } from "../../core/audit.js";
import { branchCode } from "../../core/branches.js";
import { commissionAmount, sum } from "../../core/finance.js";
import { serviceFinancials, totalFinancials } from "./service.js";
import { env } from "../../config/env.js";
export const finance = Router();
async function lockCase(req: any, id: string, db: any) {
  await caseAccess(req, id, db);
  const c = await one("SELECT * FROM cases WHERE id=$1 FOR UPDATE", [id], db);
  assert(c);
  return c;
}
const allocations = z
  .array(
    z.object({ service_id: uuid, amount: money.refine((v) => BigInt(v) > 0n) }),
  )
  .min(1)
  .max(100)
  .refine(
    (v) => new Set(v.map((a) => a.service_id)).size === v.length,
    "Dịch vụ phân bổ bị trùng",
  );
finance.get("/finance/:caseId", permit("finance.read"), async (req, res) => {
  const id = uuid.parse(req.params.caseId);
  await caseAccess(req, id);
  const services = await serviceFinancials(id);
  res.json({
    services,
    totals: totalFinancials(services),
    payments: await query(
      "SELECT p.*,u.name AS actor_name FROM payments p LEFT JOIN users u ON u.id=p.created_by WHERE case_id=$1 ORDER BY paid_at DESC,created_at DESC",
      [id],
    ),
    refunds: await query(
      "SELECT r.* FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.case_id=$1 ORDER BY r.created_at DESC",
      [id],
    ),
    expenses: await query(
      "SELECT e.*,s.name AS service_name FROM expenses e JOIN case_services s ON s.id=e.service_id WHERE e.case_id=$1 ORDER BY e.created_at DESC",
      [id],
    ),
    revenueEntries: await query(
      "SELECT r.*,s.name AS service_name FROM revenue_entries r JOIN case_services s ON s.id=r.service_id WHERE s.case_id=$1 ORDER BY r.created_at DESC",
      [id],
    ),
  });
});
finance.patch(
  "/finance/services/:id",
  permit("finance.write"),
  async (req, res) => {
    const id = uuid.parse(req.params.id),
      d = z
        .object({
          price: money,
          discount: money.default("0"),
          cost: money,
          reason: text,
        })
        .parse(req.body);
    assert(BigInt(d.price) >= BigInt(d.discount), "Giảm giá vượt phí", 400);
    const row = await transaction(async (db) => {
      const s = await one("SELECT * FROM case_services WHERE id=$1", [id], db);
      assert(s);
      const c = await lockCase(req, s.case_id, db);
      assert(
        !["ARCHIVED", "CANCELLED"].includes(c.status),
        "Hồ sơ đã khóa",
        409,
      );
      const current = (await serviceFinancials(s.case_id, db)).find(
        (x) => x.id === id,
      )!;
      const net = BigInt(d.price) - BigInt(d.discount);
      assert(
        net >= BigInt(current.revenue) && net >= BigInt(current.net_collected),
        "Phí mới thấp hơn doanh thu hoặc tiền đã thu; cần bút toán điều chỉnh trước",
        409,
      );
      const included = await one(
        "SELECT coalesce(sum(amount),0)::text AS total FROM expenses WHERE service_id=$1 AND included_in_cost AND status IN ('APPROVED','PAID')",
        [id],
        db,
      );
      assert(
        BigInt(d.cost) >= BigInt(included!.total),
        "Giá vốn thấp hơn chi phí đã bao gồm",
        409,
      );
      const row = await one(
        "UPDATE case_services SET price=$1,discount=$2,cost=$3 WHERE id=$4 RETURNING *",
        [d.price, d.discount, d.cost, id],
        db,
      );
      await audit(db, req, "ADJUST_QUOTE_COST", "case_services", id, s, {
        ...row,
        reason: d.reason,
      });
      return row;
    });
    res.json(row);
  },
);
finance.post(
  "/finance/:caseId/payments",
  permit("finance.write"),
  async (req, res) => {
    const id = uuid.parse(req.params.caseId),
      d = z
        .object({
          amount: money.refine((v) => BigInt(v) > 0n),
          method: z.enum(["BANK", "CASH", "OTHER"]),
          reference: text,
          paid_at: date,
          allocations,
        })
        .parse(req.body);
    assert(
      sum(d.allocations.map((a) => a.amount)) === d.amount,
      "Tổng phân bổ phải bằng số tiền thu",
      400,
    );
    const result = await transaction(async (db) => {
      const c = await lockCase(req, id, db);
      assert(
        !["CANCELLED", "ARCHIVED"].includes(c.status),
        "Hồ sơ không nhận thanh toán",
        409,
      );
      const services = await serviceFinancials(id, db);
      for (const a of d.allocations) {
        const s = services.find((s) => s.id === a.service_id);
        assert(s, "Dịch vụ không thuộc hồ sơ", 400);
        assert(
          BigInt(a.amount) <= BigInt(s.debt),
          "Thu vượt công nợ của dịch vụ",
          409,
        );
      }
      const row = await one(
        "INSERT INTO payments(case_id,code,amount,method,reference,paid_at,created_by) VALUES($1,'PT-'||lpad(nextval('receipt_code_seq')::text,6,'0'),$2,$3,$4,$5,$6) RETURNING *",
        [id, d.amount, d.method, d.reference, d.paid_at, req.auth.id],
        db,
      );
      for (const a of d.allocations)
        await query(
          "INSERT INTO payment_allocations(payment_id,service_id,amount) VALUES($1,$2,$3)",
          [row!.id, a.service_id, a.amount],
          db,
        );
      await audit(db, req, "RECEIPT", "payments", row!.id, null, {
        ...row,
        allocations: d.allocations,
      });
      return row;
    });
    res.status(201).json(result);
  },
);
finance.post(
  "/finance/:caseId/refunds",
  permit("finance.write"),
  async (req, res) => {
    const id = uuid.parse(req.params.caseId),
      d = z
        .object({
          payment_id: uuid,
          amount: money.refine((v) => BigInt(v) > 0n),
          reference: text,
          reason: text,
          refunded_at: date,
          allocations,
        })
        .parse(req.body);
    assert(
      sum(d.allocations.map((a) => a.amount)) === d.amount,
      "Tổng phân bổ hoàn không khớp",
      400,
    );
    const result = await transaction(async (db) => {
      await lockCase(req, id, db);
      const p = await one(
        "SELECT * FROM payments WHERE id=$1 AND case_id=$2",
        [d.payment_id, id],
        db,
      );
      assert(p, "Khoản thu không thuộc hồ sơ", 400);
      for (const a of d.allocations) {
        const allocated = await one(
          "SELECT amount FROM payment_allocations WHERE payment_id=$1 AND service_id=$2",
          [d.payment_id, a.service_id],
          db,
        );
        const refunded = await one(
          "SELECT coalesce(sum(ra.amount),0)::text AS total FROM refund_allocations ra JOIN refunds r ON r.id=ra.refund_id WHERE r.payment_id=$1 AND ra.service_id=$2",
          [d.payment_id, a.service_id],
          db,
        );
        assert(
          allocated &&
            BigInt(a.amount) <=
              BigInt(allocated.amount) - BigInt(refunded!.total),
          "Hoàn vượt số đã thu còn lại của dịch vụ",
          409,
        );
      }
      const r = await one(
        "INSERT INTO refunds(payment_id,amount,reference,reason,refunded_at,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
        [
          d.payment_id,
          d.amount,
          d.reference,
          d.reason,
          d.refunded_at,
          req.auth.id,
        ],
        db,
      );
      for (const a of d.allocations)
        await query(
          "INSERT INTO refund_allocations(refund_id,service_id,amount) VALUES($1,$2,$3)",
          [r!.id, a.service_id, a.amount],
          db,
        );
      await audit(db, req, "REFUND", "refunds", r!.id, null, {
        ...r,
        allocations: d.allocations,
      });
      return r;
    });
    res.status(201).json(result);
  },
);
finance.post(
  "/finance/:caseId/revenue",
  permit("finance.write"),
  async (req, res) => {
    const id = uuid.parse(req.params.caseId),
      d = z
        .object({
          service_id: uuid,
          amount: z
            .union([
              z.string().regex(/^-?\d{1,14}$/),
              z.number().int().min(-99999999999999).max(99999999999999),
            ])
            .transform(String)
            .refine((v) => BigInt(v) !== 0n),
          reference: text,
          recognized_at: date,
          reason: text,
        })
        .parse(req.body);
    const result = await transaction(async (db) => {
      await lockCase(req, id, db);
      const s = (await serviceFinancials(id, db)).find(
        (s) => s.id === d.service_id,
      );
      assert(s, "Dịch vụ không thuộc hồ sơ", 400);
      const next = BigInt(s.revenue) + BigInt(d.amount);
      assert(
        next >= 0n && next <= BigInt(s.receivable),
        "Doanh thu sau điều chỉnh phải từ 0 đến phí phải thu",
        409,
      );
      const r = await one(
        "INSERT INTO revenue_entries(service_id,amount,reference,recognized_at,reason,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
        [
          d.service_id,
          d.amount,
          d.reference,
          d.recognized_at,
          d.reason,
          req.auth.id,
        ],
        db,
      );
      await audit(
        db,
        req,
        "RECOGNIZE_REVENUE",
        "revenue_entries",
        r!.id,
        null,
        r,
      );
      return r;
    });
    res.status(201).json(result);
  },
);
finance.post(
  "/finance/:caseId/expenses",
  permit("finance.write"),
  async (req, res) => {
    const id = uuid.parse(req.params.caseId),
      d = z
        .object({
          service_id: uuid,
          category_id: uuid.optional(),
          title: text,
          amount: money.refine((v) => BigInt(v) > 0n),
          included_in_cost: z.boolean().default(false),
          incurred_at: date,
          payee: z.string().max(300).default(""),
          reference: text,
        })
        .parse(req.body);
    const r = await transaction(async (db) => {
      await lockCase(req, id, db);
      assert(
        await one(
          "SELECT id FROM case_services WHERE id=$1 AND case_id=$2",
          [d.service_id, id],
          db,
        ),
        "Dịch vụ không thuộc hồ sơ",
        400,
      );
      const r = await one(
        "INSERT INTO expenses(case_id,service_id,category_id,title,amount,included_in_cost,incurred_at,payee,reference,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",
        [
          id,
          d.service_id,
          d.category_id || null,
          d.title,
          d.amount,
          d.included_in_cost,
          d.incurred_at,
          d.payee,
          d.reference,
          req.auth.id,
        ],
        db,
      );
      await audit(db, req, "CREATE_EXPENSE", "expenses", r!.id, null, r);
      return r;
    });
    res.status(201).json(r);
  },
);
finance.post(
  "/expenses/:id/status",
  permit("finance.approve"),
  async (req, res) => {
    const id = uuid.parse(req.params.id),
      d = z
        .object({
          status: z.enum(["APPROVED", "PAID", "REJECTED"]),
          reason: text,
        })
        .parse(req.body);
    await transaction(async (db) => {
      const first = await one(
        "SELECT case_id FROM expenses WHERE id=$1",
        [id],
        db,
      );
      assert(first);
      await lockCase(req, first.case_id, db);
      const e = await one(
        "SELECT * FROM expenses WHERE id=$1 FOR UPDATE",
        [id],
        db,
      );
      assert(e);
      assert(
        (e.status === "PENDING" &&
          ["APPROVED", "REJECTED"].includes(d.status)) ||
          (e.status === "APPROVED" && d.status === "PAID"),
        "Chuyển trạng thái không hợp lệ",
        409,
      );
      if (e.included_in_cost && d.status === "APPROVED") {
        const cost = await one(
          "SELECT cost FROM case_services WHERE id=$1",
          [e.service_id],
          db,
        );
        const used = await one(
          "SELECT coalesce(sum(amount),0)::text AS n FROM expenses WHERE service_id=$1 AND included_in_cost AND status IN ('APPROVED','PAID')",
          [e.service_id],
          db,
        );
        assert(
          BigInt(used!.n) + BigInt(e.amount) <= BigInt(cost!.cost),
          "Chi phí trong giá vốn vượt giá vốn đã khai báo",
          409,
        );
      }
      await query(
        "UPDATE expenses SET status=$1,reason=$2 WHERE id=$3",
        [d.status, d.reason, id],
        db,
      );
      await audit(
        db,
        req,
        "EXPENSE_STATUS",
        "expenses",
        id,
        { status: e.status },
        d,
      );
    });
    res.json({ ok: true });
  },
);

finance.get("/commissions", permit("commissions.read"), async (req, res) => {
  const p = paging(req);
  const branch = branchCode.optional().parse(req.query.branch) ?? null;
  const where = `${scopeSQL(req, "c", 2)} AND $2::uuid IS NOT NULL AND ($3::text IS NULL OR c.branch=$3) AND (u.name ILIKE $1 OR c.code ILIKE $1 OR t.title ILIKE $1)`;
  const params = [`%${p.q}%`, req.auth.id, branch];
  const joins =
    "FROM commission_records cr JOIN tasks t ON t.id=cr.task_id JOIN users u ON u.id=cr.employee_id JOIN cases c ON c.id=t.case_id";
  res.json({
    items: await query(
      `SELECT cr.*,t.title,c.code AS case_code,c.id AS case_id,u.name AS employee_name ${joins} WHERE ${where} ORDER BY cr.created_at DESC LIMIT $4 OFFSET $5`,
      [...params, p.limit, p.offset],
    ),
    total: (await one(
      `SELECT count(*)::int AS total ${joins} WHERE ${where}`,
      params,
    ))!.total,
  });
});
finance.post(
  "/commissions/calculate",
  permit("commissions.write"),
  async (req, res) => {
    const d = z
      .object({ task_id: uuid, rule_id: uuid, calculated_at: date })
      .parse(req.body);
    const result = await transaction(async (db) => {
      const first = await one(
        "SELECT case_id FROM tasks WHERE id=$1",
        [d.task_id],
        db,
      );
      assert(first);
      await lockCase(req, first.case_id, db);
      const t = await one(
        "SELECT * FROM tasks WHERE id=$1 FOR UPDATE",
        [d.task_id],
        db,
      );
      assert(t);
      const rule = await one(
        "SELECT * FROM commission_rules WHERE id=$1",
        [d.rule_id],
        db,
      );
      assert(rule, "Quy tắc không tồn tại", 400);
      assert(
        d.calculated_at >= rule.effective_from &&
          (!rule.effective_to || d.calculated_at <= rule.effective_to),
        "Quy tắc ngoài thời gian hiệu lực",
        400,
      );
      const s = (await serviceFinancials(t.case_id, db)).find(
        (s) => s.id === t.service_id,
      )!;
      assert(
        !rule.catalog_id || rule.catalog_id === s.catalog_id,
        "Quy tắc không áp dụng cho dịch vụ",
        400,
      );
      assert(
        !(await one(
          "SELECT id FROM commission_records WHERE task_id=$1 AND status<>'REJECTED'",
          [t.id],
          db,
        )),
        "Đầu việc đã có hoa hồng; cần xử lý bản ghi cũ trước",
        409,
      );
      const basis =
        rule.basis === "REVENUE"
          ? BigInt(s.revenue)
          : rule.basis === "GROSS_PROFIT"
            ? BigInt(s.gross_profit)
            : 0n;
      const amount = commissionAmount(
        basis,
        rule.rate_bps,
        rule.basis === "FIXED" ? BigInt(rule.fixed_amount) : undefined,
      );
      const snapshot = {
        ...rule,
        service_financials: s,
        rounding: "HALF_UP_VND",
        trigger: "COMPLETED_TASK",
        task_status: t.status,
      };
      const r = await one(
        "INSERT INTO commission_records(task_id,employee_id,rule_id,snapshot,basis_amount,amount,calculated_at,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
        [
          t.id,
          t.assignee_id,
          rule.id,
          JSON.stringify(snapshot),
          (basis > 0n ? basis : 0n).toString(),
          amount.toString(),
          d.calculated_at,
          req.auth.id,
        ],
        db,
      );
      await audit(db, req, "CALCULATE", "commission_records", r!.id, null, r);
      return r;
    });
    res.status(201).json(result);
  },
);
finance.post("/commissions/:id/status", async (req, res) => {
  const id = uuid.parse(req.params.id),
    d = z
      .object({
        status: z.enum(["PENDING", "APPROVED", "PAID", "REJECTED"]),
        reason: text,
      })
      .parse(req.body);
  const p =
    d.status === "PENDING" ? "commissions.write" : "commissions.approve";
  assert(req.auth.permissions.includes(p), "Bạn không có quyền", 403);
  await transaction(async (db) => {
    const first = await one(
      "SELECT t.case_id FROM commission_records cr JOIN tasks t ON t.id=cr.task_id WHERE cr.id=$1",
      [id],
      db,
    );
    assert(first);
    await lockCase(req, first.case_id, db);
    const c = await one(
      "SELECT cr.*,t.status AS task_status FROM commission_records cr JOIN tasks t ON t.id=cr.task_id WHERE cr.id=$1 FOR UPDATE OF cr",
      [id],
      db,
    );
    assert(c);
    const transitions: Record<string, string[]> = {
      ESTIMATED: ["PENDING", "REJECTED"],
      PENDING: ["APPROVED", "REJECTED"],
      APPROVED: ["PAID"],
      PAID: [],
      REJECTED: [],
    };
    assert(
      transitions[c.status].includes(d.status),
      "Chuyển trạng thái không hợp lệ",
      409,
    );
    if (d.status !== "REJECTED")
      assert(
        c.task_status === "COMPLETED",
        "Đầu việc phải hoàn thành trước khi đề nghị/duyệt",
        409,
      );
    if (["APPROVED", "PAID"].includes(d.status)) {
      const settings = await one(
        "SELECT value FROM system_settings WHERE key='finance_policy'",
        [],
        db,
      );
      assert(
        settings!.value.confirmed ||
          (env.DEMO_MODE === "true" && c.snapshot.demo),
        "Chính sách tài chính chưa được xác nhận",
        409,
      );
      assert(
        env.DEMO_MODE === "true" || !c.snapshot.demo,
        "Không duyệt quy tắc demo trong production",
        409,
      );
    }
    await query(
      "UPDATE commission_records SET status=$1 WHERE id=$2",
      [d.status, id],
      db,
    );
    await query(
      "INSERT INTO commission_approvals(commission_id,old_status,new_status,reason,actor_id) VALUES($1,$2,$3,$4,$5)",
      [id, c.status, d.status, d.reason, req.auth.id],
      db,
    );
    await query(
      "INSERT INTO notifications(user_id,title,message,case_id) VALUES($1,$2,$3,$4)",
      [c.employee_id, "Cập nhật hoa hồng", d.status, first.case_id],
      db,
    );
    await audit(
      db,
      req,
      "COMMISSION_STATUS",
      "commission_records",
      id,
      { status: c.status },
      d,
    );
  });
  res.json({ ok: true });
});
