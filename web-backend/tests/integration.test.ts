import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import dotenv from "dotenv";
import request from "supertest";
import { randomBytes } from "node:crypto";
dotenv.config({ quiet: true });
const baseURL = process.env.DATABASE_URL!;
const testName = `kun_test_${Date.now()}`;
const setup = new pg.Pool({ connectionString: baseURL });
await setup.query(`CREATE DATABASE ${testName}`);
const url = new URL(baseURL);
url.pathname = "/" + testName;
process.env.DATABASE_URL = url.toString();
process.env.NODE_ENV = "test";
process.env.DEMO_MODE = "true";
const { migrate } = await import("../scripts/migrate.js");
const { pool, one, query } = await import("../src/infrastructure/database.js");
const { passwordHash } = await import("../src/core/auth.js");
const { app } = await import("../src/app.js");
const password = "Test!" + randomBytes(16).toString("hex");
await migrate();
test("ERP acceptance lifecycle, authorization and finance integrity", async (t) => {
  let adminId = "",
    workerId = "",
    otherId = "",
    accountantId = "",
    customerId = "",
    caseId = "",
    serviceId = "",
    secondId = "",
    taskId = "",
    paymentId = "",
    ruleId = "",
    commissionId = "",
    fileId = "";
  let admin: any, secondary: any, worker: any, other: any, accountant: any;
  const login = async (email: string) => {
    const agent = request.agent(app);
    const r = await agent
      .post("/api/auth/login")
      .set("Origin", "http://localhost:3000")
      .send({ email, password });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return { agent, csrf: r.body.csrfToken };
  };
  const post = (a: any, path: string, d: any) =>
    a.agent
      .post("/api" + path)
      .set("Origin", "http://localhost:3000")
      .set("X-CSRF-Token", a.csrf)
      .send(d);
  const patch = (a: any, path: string, d: any) =>
    a.agent
      .patch("/api" + path)
      .set("Origin", "http://localhost:3000")
      .set("X-CSRF-Token", a.csrf)
      .send(d);
  const ok = (r: any, status = 200) =>
    assert.equal(r.status, status, JSON.stringify(r.body));
  const receiveCase = async (payload: any) => {
    const received = await post(admin, "/cases", payload);
    ok(received, 201);
    return received;
  };
  const date = "2026-11-25";
  await t.test(
    "bootstrap fixture and create employee accounts with roles",
    async () => {
      const hash = await passwordHash(password);
      adminId = (await one(
        "INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id",
        ["Test Admin", "admin@test.local", hash],
      ))!.id;
      await query(
        "INSERT INTO user_roles SELECT $1,id FROM roles WHERE admin_level=1",
        [adminId],
      );
      admin = await login("admin@test.local");
      const roles = (await admin.agent.get("/api/admin/roles")).body.roles;
      for (const [email, name, role] of [
        ["worker@test.local", "Worker", "Nhân viên xử lý"],
        ["other@test.local", "Other", "Nhân viên xử lý"],
        ["accountant@test.local", "Accountant", "Kế toán"],
      ]) {
        const r = await post(admin, "/admin/users", {
          name,
          email,
          password,
          role_ids: [roles.find((x: any) => x.name === role).id],
          department: "QA",
          branch: "HCM",
        });
        ok(r, 201);
        if (name === "Worker") workerId = r.body.id;
        else if (name === "Other") otherId = r.body.id;
        else accountantId = r.body.id;
      }
      worker = await login("worker@test.local");
      other = await login("other@test.local");
      accountant = await login("accountant@test.local");
      assert(accountantId);
    },
  );
  await t.test(
    "unauthenticated, CSRF, origin and RBAC rejected server-side",
    async () => {
      ok(await request(app).get("/api/cases"), 401);
      ok(
        await admin.agent
          .post("/api/customers")
          .set("Origin", "http://localhost:3000")
          .send({}),
        403,
      );
      ok(await post(worker, "/customers", {}), 403);
      ok(await worker.agent.get("/api/admin/users"), 403);
      ok(
        await admin.agent
          .post("/api/customers")
          .set("Origin", "https://evil.test")
          .set("X-CSRF-Token", admin.csrf)
          .send({}),
        403,
      );
    },
  );
  await t.test(
    "exactly one root and one secondary administrator; secondary cannot escalate or edit administrators",
    async () => {
      const roles = (await admin.agent.get("/api/admin/roles")).body.roles;
      const rootRole = roles.find((r: any) => r.admin_level === 1),
        secondaryRole = roles.find((r: any) => r.admin_level === 2),
        employeeRole = roles.find((r: any) => r.name === "Nhân viên xử lý");
      const results = await Promise.all(
        ["secondary-a@test.local", "secondary-b@test.local"].map((email) =>
          post(admin, "/admin/users", {
            name: "Secondary",
            email,
            password,
            role_ids: [secondaryRole.id],
          }),
        ),
      );
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
      const secondaryUser = results.find((r) => r.status === 201)!.body;
      secondary = await login(secondaryUser.email);
      const me = (await secondary.agent.get("/api/auth/me")).body.user;
      assert.equal(me.adminLevel, 2);
      assert.equal(
        (await admin.agent.get("/api/auth/me")).body.user.adminLevel,
        1,
      );
      ok(
        await post(admin, "/admin/users", {
          name: "Duplicate root",
          email: "root2@test.local",
          password,
          role_ids: [rootRole.id],
        }),
        409,
      );
      for (const role of [rootRole, secondaryRole])
        ok(
          await post(secondary, "/admin/users", {
            name: "Escalation",
            email: "escalate@test.local",
            password,
            role_ids: [role.id],
          }),
          403,
        );
      for (const [id, role] of [
        [adminId, rootRole],
        [secondaryUser.id, secondaryRole],
      ]) {
        ok(
          await patch(secondary, "/admin/users/" + id, {
            name: "Denied",
            active: false,
            role_ids: [role.id],
          }),
          403,
        );
        ok(
          await patch(secondary, "/admin/users/" + id, {
            name: "Denied",
            active: true,
            role_ids: [employeeRole.id],
          }),
          403,
        );
      }
      ok(await secondary.agent.get("/api/admin/settings"), 403);
      ok(
        await secondary.agent
          .put("/api/admin/settings/finance_policy")
          .set("Origin", "http://localhost:3000")
          .set("X-CSRF-Token", secondary.csrf)
          .send({ value: { confirmed: true } }),
        403,
      );
      ok(
        await post(secondary, "/admin/roles", {
          name: "Escalation role",
          scope: "ALL",
          permissions: ["admin.manage"],
        }),
        403,
      );
      ok(
        await post(admin, "/admin/roles", {
          name: "Reserved permission",
          scope: "ALL",
          permissions: ["admin.manage"],
        }),
        403,
      );
      ok(
        await patch(secondary, "/admin/roles/" + secondaryRole.id, {
          scope: "ALL",
          permissions: ["admin.manage", "admin.roles.manage"],
        }),
        403,
      );
      const employee = await post(secondary, "/admin/users", {
        name: "Secondary employee",
        email: "secondary-employee@test.local",
        password,
        role_ids: [employeeRole.id],
        branch: "HN",
      });
      ok(employee, 201);
      ok(
        await patch(secondary, "/admin/users/" + employee.body.id, {
          name: "Employee updated",
          active: true,
          role_ids: [employeeRole.id],
        }),
      );
      // Root can edit the secondary without re-inserting its protected role assignment.
      ok(
        await patch(admin, "/admin/users/" + secondaryUser.id, {
          name: "Admin cấp 2",
          active: true,
          role_ids: [secondaryRole.id],
        }),
      );
      secondary = await login(secondaryUser.email);
      const rootList = (await admin.agent.get("/api/admin/users")).body;
      assert.equal(rootList.filter((u: any) => u.admin_level === 1).length, 1);
      assert.equal(rootList.filter((u: any) => u.admin_level === 2).length, 1);
      await assert.rejects(
        pool.query("INSERT INTO user_roles(user_id,role_id) VALUES($1,$2)", [
          employee.body.id,
          rootRole.id,
        ]),
        /unique|duplicate/i,
      );
      await assert.rejects(
        pool.query("DELETE FROM user_roles WHERE user_id=$1 AND role_id=$2", [
          adminId,
          rootRole.id,
        ]),
        /Protected administrator/,
      );
      await assert.rejects(
        pool.query("UPDATE users SET active=false WHERE id=$1", [adminId]),
        /must remain active/,
      );
      assert.equal(
        (await one("SELECT count(*)::int AS n FROM admin_accounts"))!.n,
        2,
      );
    },
  );
  let catalogId = "",
    typeId = "";
  await t.test(
    "create customer, reject duplicate contact, configure service and case type",
    async () => {
      let r = await post(admin, "/customers", {
        name: "Khách kiểm thử",
        kind: "BUSINESS",
        phone: "0901111222",
        tax_code: "TEST-123",
      });
      ok(r, 201);
      customerId = r.body.id;
      const emptyDashboard = await admin.agent.get("/api/dashboard");
      ok(emptyDashboard);
      assert.equal(emptyDashboard.body.kpi.cases, 0);
      assert.equal(emptyDashboard.body.kpi.customers, 0);
      ok(
        await post(admin, "/customers", {
          name: "Trùng",
          kind: "PERSONAL",
          phone: "0901111222",
        }),
        409,
      );
      r = await post(admin, "/admin/catalog/services", {
        name: "Dịch thuật QA",
        default_price: "1000000",
      });
      ok(r, 201);
      catalogId = r.body.id;
      r = await post(admin, "/admin/catalog/caseTypes", { name: "Du học QA" });
      ok(r, 201);
      typeId = r.body.id;
      ok(
        await post(admin, "/customers/" + customerId + "/contacts", {
          note: "Gọi xác nhận nhu cầu",
        }),
        201,
      );
    },
  );
  await t.test(
    "list only the personal customers linked to each company and derive their status from their dossiers",
    async () => {
      const company = await post(admin, "/customers", {
        name: "Công ty thứ hai",
        kind: "BUSINESS",
      });
      ok(company, 201);
      const member = await post(admin, "/customers", {
        name: "Khách thuộc công ty",
        kind: "PERSONAL",
        company_id: customerId,
      });
      ok(member, 201);
      const memberPath = "/customers/" + member.body.id;
      const listMembers = async (id: string) => {
        const result = await admin.agent.get("/api/customers/" + id);
        ok(result);
        return result.body.members.map(
          ({ id, status }: { id: string; status: string }) => ({ id, status }),
        );
      };

      const processing = [{ id: member.body.id, status: "PROCESSING" }];
      assert.deepEqual(await listMembers(customerId), processing);
      assert.deepEqual(await listMembers(company.body.id), []);
      const payload = {
        customer_id: member.body.id,
        owner_id: adminId,
        type_id: typeId,
        received_at: date,
        due_at: date,
      };
      const dossier = await receiveCase(payload);
      ok(dossier, 201);
      ok(
        await post(admin, `/cases/${dossier.body.id}/status`, {
          status: "COMPLETED",
          reason: "Đã trả hồ sơ",
        }),
      );
      assert.deepEqual(await listMembers(customerId), [
        { id: member.body.id, status: "COMPLETED" },
      ]);
      await receiveCase(payload);
      assert.deepEqual(await listMembers(customerId), processing);
      const edited = await patch(admin, memberPath, {
        name: "Khách cập nhật",
        kind: "PERSONAL",
      });
      ok(edited);
      assert.equal(edited.body.company_id, customerId);
      ok(
        await patch(admin, "/customers/" + customerId, {
          name: "Khách kiểm thử",
          kind: "PERSONAL",
        }),
        409,
      );
      ok(
        await patch(admin, memberPath, {
          name: "Khách cập nhật",
          kind: "PERSONAL",
          company_id: company.body.id,
        }),
      );
      assert.deepEqual(await listMembers(customerId), []);
      assert.deepEqual(await listMembers(company.body.id), processing);
      ok(
        await patch(admin, memberPath, {
          name: "Khách cập nhật",
          kind: "PERSONAL",
          company_id: "",
        }),
      );
      assert.deepEqual(await listMembers(company.body.id), []);
    },
  );
  await t.test(
    "receive case, concurrent generated codes are unique, add multiple services",
    async () => {
      const payload = {
        customer_id: customerId,
        type_id: typeId,
        owner_id: adminId,
        received_at: date,
        due_at: "2026-12-01",
      };
      const results = await Promise.all([
        receiveCase(payload),
        receiveCase(payload),
      ]);
      results.forEach((r) => ok(r, 201));
      assert.notEqual(results[0].body.code, results[1].body.code);
      caseId = results[0].body.id;
      let r = await post(admin, "/cases/" + caseId + "/services", {
        catalog_id: catalogId,
        price: "1000000",
        due_at: "2026-12-01",
        owner_id: workerId,
      });
      ok(r, 201);
      serviceId = r.body.id;
      r = await post(admin, "/cases/" + caseId + "/services", {
        catalog_id: catalogId,
        price: "500000",
        due_at: "2026-12-01",
        owner_id: workerId,
      });
      ok(r, 201);
      secondId = r.body.id;
      ok(
        await patch(admin, "/finance/services/" + serviceId, {
          price: "1000000",
          discount: "0",
          cost: "400000",
          reason: "Giá vốn thử nghiệm",
        }),
      );
      ok(
        await patch(admin, "/finance/services/" + secondId, {
          price: "500000",
          cost: "200000",
          reason: "Giá vốn thử nghiệm",
        }),
      );
    },
  );
  await t.test(
    "assign tasks, scoped employee sees only assigned cases and no financial fields",
    async () => {
      let r = await post(admin, "/tasks", {
        case_id: caseId,
        service_id: serviceId,
        title: "Dịch giấy tờ",
        assignee_id: workerId,
        start_at: date,
        due_at: "2026-12-01",
      });
      ok(r, 201);
      taskId = r.body.id;
      r = await post(admin, "/tasks", {
        case_id: caseId,
        service_id: secondId,
        title: "Công chứng",
        assignee_id: workerId,
        start_at: date,
        due_at: "2026-12-01",
      });
      ok(r, 201);
      r = await worker.agent.get("/api/cases");
      ok(r);
      assert.equal(r.body.total, 1);
      assert(!("fee" in r.body.items[0]));
      ok(await other.agent.get("/api/cases/" + caseId), 404);
      ok(await worker.agent.get("/api/finance/" + caseId), 403);
      r = await worker.agent.get("/api/cases/" + caseId);
      ok(r);
      assert(!("price" in r.body.services[0]));
      ok(await patch(other, "/tasks/" + taskId, { status: "COMPLETED" }), 404);
    },
  );
  await t.test(
    "task update/history and private file versions, invalid type rejected",
    async () => {
      ok(
        await patch(worker, "/tasks/" + taskId, {
          status: "PROCESSING",
          notes: "Đang dịch",
        }),
      );
      ok(
        await post(worker, "/tasks/" + taskId + "/reports", {
          status: "COMPLETED",
          progress: 100,
          content: "Đã kiểm tra",
          blockers: "",
          attachment_ids: [],
        }),
        201,
      );
      let r = await worker.agent
        .post("/api/files")
        .set("Origin", "http://localhost:3000")
        .set("X-CSRF-Token", worker.csrf)
        .field("case_id", caseId)
        .field("task_id", taskId)
        .attach("file", Buffer.from("%PDF-1.4\nTest document"), {
          filename: "qa.pdf",
          contentType: "application/pdf",
        });
      ok(r, 201);
      fileId = r.body.id;
      ok(await other.agent.get("/api/files/" + fileId + "/download"), 404);
      r = await worker.agent.get("/api/files/" + fileId + "/download");
      ok(r);
      assert.equal(r.headers["content-type"], "application/pdf");
      ok(
        await worker.agent
          .post("/api/files")
          .set("Origin", "http://localhost:3000")
          .set("X-CSRF-Token", worker.csrf)
          .field("case_id", caseId)
          .field("task_id", taskId)
          .attach("file", Buffer.from("<script>evil</script>"), {
            filename: "evil.pdf",
            contentType: "application/pdf",
          }),
        400,
      );
      const detail = (await worker.agent.get("/api/cases/" + caseId)).body;
      const original = detail.attachments[0];
      r = await worker.agent
        .post("/api/files")
        .set("Origin", "http://localhost:3000")
        .set("X-CSRF-Token", worker.csrf)
        .field("case_id", caseId)
        .field("task_id", taskId)
        .field("document_key", original.document_key)
        .attach("file", Buffer.from("%PDF-1.4\nVersion 2"), {
          filename: "qa-v2.pdf",
          contentType: "application/pdf",
        });
      ok(r, 201);
      assert.equal(r.body.version, 2);
      assert(
        (await worker.agent.get("/api/tasks/" + taskId + "/history")).body
          .length >= 3,
      );
    },
  );
  await t.test(
    "record multiple receipts with exact allocation, duplicate and overpayment rejected",
    async () => {
      const d = {
        amount: "700000",
        method: "BANK",
        reference: "QA-PAY-1",
        paid_at: date,
        allocations: [
          { service_id: serviceId, amount: "500000" },
          { service_id: secondId, amount: "200000" },
        ],
      };
      const r = await post(admin, "/finance/" + caseId + "/payments", d);
      ok(r, 201);
      paymentId = r.body.id;
      ok(await post(admin, "/finance/" + caseId + "/payments", d), 409);
      ok(
        await post(admin, "/finance/" + caseId + "/payments", {
          ...d,
          reference: "QA-BAD",
          amount: "10",
        }),
        400,
      );
      ok(
        await post(admin, "/finance/" + caseId + "/payments", {
          amount: "100000",
          method: "CASH",
          reference: "QA-PAY-2",
          paid_at: date,
          allocations: [{ service_id: serviceId, amount: "100000" }],
        }),
        201,
      );
      ok(
        await post(admin, "/finance/" + caseId + "/payments", {
          amount: "900000",
          method: "BANK",
          reference: "QA-OVER",
          paid_at: date,
          allocations: [{ service_id: serviceId, amount: "900000" }],
        }),
        409,
      );
    },
  );
  await t.test(
    "refund allocations restore debt without changing recognized revenue",
    async () => {
      const r = await post(admin, "/finance/" + caseId + "/refunds", {
        payment_id: paymentId,
        amount: "50000",
        reference: "QA-REF-1",
        reason: "Hoàn một phần",
        refunded_at: date,
        allocations: [{ service_id: serviceId, amount: "50000" }],
      });
      ok(r, 201);
      ok(
        await post(admin, "/finance/" + caseId + "/refunds", {
          payment_id: paymentId,
          amount: "999999",
          reference: "QA-REF-OVER",
          reason: "Sai",
          refunded_at: date,
          allocations: [{ service_id: serviceId, amount: "999999" }],
        }),
        409,
      );
      const data = (await admin.agent.get("/api/finance/" + caseId)).body;
      assert.equal(data.totals.net_collected, "750000");
      assert.equal(data.totals.debt, "750000");
      assert.equal(data.totals.revenue, "0");
    },
  );
  await t.test(
    "recognize revenue separately; direct cost included in cost not double counted",
    async () => {
      ok(
        await post(admin, "/finance/" + caseId + "/revenue", {
          service_id: serviceId,
          amount: "1000000",
          recognized_at: date,
          reason: "Nghiệm thu",
          reference: "QA-REV-1",
        }),
        201,
      );
      ok(
        await post(admin, "/finance/" + caseId + "/revenue", {
          service_id: secondId,
          amount: "500000",
          recognized_at: date,
          reason: "Nghiệm thu",
          reference: "QA-REV-2",
        }),
        201,
      );
      let r = await post(admin, "/finance/" + caseId + "/expenses", {
        service_id: serviceId,
        title: "Thuê dịch trong giá vốn",
        amount: "300000",
        included_in_cost: true,
        incurred_at: date,
        reference: "QA-EXP-1",
      });
      ok(r, 201);
      ok(
        await post(admin, "/expenses/" + r.body.id + "/status", {
          status: "APPROVED",
          reason: "Hợp lệ",
        }),
      );
      r = await post(admin, "/finance/" + caseId + "/expenses", {
        service_id: serviceId,
        title: "Chuyển phát ngoài giá vốn",
        amount: "50000",
        incurred_at: date,
        reference: "QA-EXP-2",
      });
      ok(r, 201);
      ok(
        await post(admin, "/expenses/" + r.body.id + "/status", {
          status: "APPROVED",
          reason: "Hợp lệ",
        }),
      );
      const data = (await admin.agent.get("/api/finance/" + caseId)).body;
      assert.equal(data.totals.expense, "50000");
      assert.equal(data.totals.cost, "600000");
      assert.equal(data.totals.gross_profit, "850000");
    },
  );
  await t.test(
    "snapshot commission, approval transitions, immutable prior rules",
    async () => {
      let r = await post(admin, "/commission-rules", {
        name: "QA 10%",
        catalog_id: catalogId,
        basis: "GROSS_PROFIT",
        rate_bps: 1000,
        effective_from: date,
        demo: true,
      });
      ok(r, 201);
      ruleId = r.body.id;
      r = await post(admin, "/commissions/calculate", {
        task_id: taskId,
        rule_id: ruleId,
        calculated_at: date,
      });
      ok(r, 201);
      commissionId = r.body.id;
      assert.equal(r.body.amount, "55000");
      ok(
        await post(admin, "/commissions/" + commissionId + "/status", {
          status: "PENDING",
          reason: "Đã kiểm tra",
        }),
      );
      ok(
        await post(accountant, "/commissions/" + commissionId + "/status", {
          status: "APPROVED",
          reason: "Không có quyền",
        }),
        403,
      );
      const { env } = await import("../src/config/env.js");
      env.DEMO_MODE = "false";
      ok(
        await post(admin, "/commissions/" + commissionId + "/status", {
          status: "APPROVED",
          reason: "Unconfirmed production policy",
        }),
        409,
      );
      env.DEMO_MODE = "true";
      ok(
        await post(admin, "/commissions/" + commissionId + "/status", {
          status: "APPROVED",
          reason: "Duyệt minh họa",
        }),
      );
      ok(
        await post(admin, "/commissions/" + commissionId + "/status", {
          status: "PAID",
          reason: "Ghi nhận demo",
        }),
      );
      ok(
        await post(admin, "/commission-rules", {
          name: "QA 20%",
          catalog_id: catalogId,
          basis: "GROSS_PROFIT",
          rate_bps: 2000,
          effective_from: date,
          demo: true,
        }),
        201,
      );
      const cr = await one("SELECT * FROM commission_records WHERE id=$1", [
        commissionId,
      ]);
      assert.equal(cr!.amount, "55000");
      assert.equal(cr!.snapshot.rate_bps, 1000);
      await assert.rejects(
        pool.query("UPDATE commission_rules SET rate_bps=5000 WHERE id=$1", [
          ruleId,
        ]),
        /Append-only/,
      );
      const data = (await admin.agent.get("/api/finance/" + caseId)).body;
      assert.equal(data.totals.net_profit, "795000");
      assert.equal(data.totals.commission, "55000");
      ok(
        await patch(worker, "/tasks/" + taskId, { status: "PROCESSING" }),
        409,
      );
    },
  );
  await t.test(
    "reports reconcile and CSV is valid; dashboard, notifications and audit reflect data",
    async () => {
      const report = await admin.agent.get(
        "/api/reports?from=2026-11-01&to=2026-11-30",
      );
      ok(report);
      assert.equal(report.body.totals.receivable, "1500000");
      assert.equal(report.body.totals.debt, "750000");
      assert.equal(report.body.totals.net_profit, "795000");
      const csv = await admin.agent.get(
        "/api/reports/export?from=2026-11-01&to=2026-11-30",
      );
      ok(csv);
      assert.match(csv.text, /Khách kiểm thử/);
      const dash = await admin.agent.get("/api/dashboard");
      ok(dash);
      assert.equal(dash.body.kpi.cases, 4);
      assert((await worker.agent.get("/api/notifications")).body.length > 0);
      const logs = (await admin.agent.get("/api/audit?limit=100")).body;
      assert(logs.total > 20);
      assert(!JSON.stringify(logs).includes("password_hash"));
      await assert.rejects(pool.query("DELETE FROM audit_logs"), /Append-only/);
      await assert.rejects(pool.query("DELETE FROM payments"), /Append-only/);
    },
  );
  await t.test(
    "production finance policy blocks demo approval and last admin cannot be removed",
    async () => {
      const role = (await admin.agent.get("/api/admin/roles")).body.roles.find(
        (r: any) => r.name === "Nhân viên xử lý",
      );
      ok(
        await patch(admin, "/admin/users/" + adminId, {
          name: "Test Admin",
          active: true,
          role_ids: [role.id],
        }),
        409,
      );
      ok(
        await post(admin, "/cases/" + caseId + "/status", {
          status: "COMPLETED",
          reason: "Chưa xong",
        }),
        409,
      );
      const details = (await admin.agent.get("/api/cases/" + caseId)).body;
      ok(
        await post(
          admin,
          "/cases/" + caseId + "/services/" + secondId + "/status",
          { status: "COMPLETED", reason: "Chưa xong" },
        ),
        409,
      );
      for (const t of details.tasks)
        if (t.status !== "COMPLETED")
          ok(await patch(admin, "/tasks/" + t.id, { status: "COMPLETED" }));
      for (const service of details.services)
        ok(
          await post(
            admin,
            "/cases/" + caseId + "/services/" + service.id + "/status",
            { status: "COMPLETED", reason: "Hoàn tất dịch vụ" },
          ),
        );
      ok(
        await post(admin, "/cases/" + caseId + "/status", {
          status: "COMPLETED",
          reason: "Bàn giao xong",
        }),
      );
      const beforeArchive = await admin.agent.get("/api/dashboard");
      ok(beforeArchive);
      ok(
        await post(admin, "/customers/" + customerId + "/archive", {
          reason: "Lưu trữ QA",
        }),
      );
      const afterArchive = await admin.agent.get("/api/dashboard");
      ok(afterArchive);
      assert.equal(afterArchive.body.kpi.customers, beforeArchive.body.kpi.customers - 1);
      assert.equal(afterArchive.body.kpi.cases, beforeArchive.body.kpi.cases);
      assert(await one("SELECT id FROM cases WHERE id=$1", [caseId]));
    },
  );
  await t.test(
    "password change invalidates all sessions and reset token single-use",
    async () => {
      ok(
        await post(other, "/auth/password", {
          currentPassword: password,
          newPassword: password + "changed",
        }),
      );
      ok(await other.agent.get("/api/auth/me"), 401);
      const { hashToken, token } = await import("../src/core/auth.js");
      const raw = token();
      await query(
        "INSERT INTO password_resets VALUES($1,$2,now()+interval '30 minutes',NULL)",
        [hashToken(raw), otherId],
      );
      ok(
        await request(app)
          .post("/api/auth/reset-password")
          .set("Origin", "http://localhost:3000")
          .send({ token: raw, password }),
      );
      ok(
        await request(app)
          .post("/api/auth/reset-password")
          .set("Origin", "http://localhost:3000")
          .send({ token: raw, password }),
        400,
      );
    },
  );
});
test.after(async () => {
  await pool.end();
  if (!/^kun_test_\d+$/.test(testName)) throw new Error("Invalid test DB");
  await setup.query(`DROP DATABASE ${testName} WITH (FORCE)`);
  await setup.end();
});
