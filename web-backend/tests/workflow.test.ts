import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import dotenv from "dotenv";
import request from "supertest";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
dotenv.config({ quiet: true });
const base = process.env.DATABASE_URL!,
  name = "kun_workflow_test_" + Date.now(),
  setup = new pg.Pool({ connectionString: base });
await setup.query(`CREATE DATABASE ${name}`);
const url = new URL(base);
url.pathname = "/" + name;
process.env.DATABASE_URL = url.toString();
process.env.NODE_ENV = "test";
process.env.DEMO_MODE = "true";
const { migrate } = await import("../scripts/migrate.js");
const { pool, one, query } = await import("../src/infrastructure/database.js");
const { passwordHash } = await import("../src/core/auth.js");
const { app } = await import("../src/app.js");
await migrate();
const password = "Workflow!" + randomBytes(16).toString("hex");
test("root supervises, coordinator receives and assigns, employees accept and report only their own work", async (t) => {
  const login = async (email: string) => {
    const agent = request.agent(app),
      r = await agent
        .post("/api/auth/login")
        .set("Origin", "http://localhost:3000")
        .send({ email, password });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return { agent, csrf: r.body.csrfToken };
  };
  const write = (a: any, method: "post" | "patch", path: string, data: any) =>
    a.agent[method]("/api" + path)
      .set("Origin", "http://localhost:3000")
      .set("X-CSRF-Token", a.csrf)
      .send(data);
  const ok = (r: any, code = 200) =>
    assert.equal(r.status, code, JSON.stringify(r.body));
  let root: any,
    coordinator: any,
    employee: any,
    coworker: any,
    legacy: any,
    employeeId = "",
    coworkerId = "",
    caseId = "",
    taskId = "",
    otherTaskId = "",
    serviceId = "",
    attachmentId = "";
  const receiveCase = async (actor: any, payload: any) => {
    const received = await write(actor, "post", "/cases", payload);
    ok(received, 201);
    return received;
  };
  await t.test(
    "create two administrators and normal and legacy job-title staff",
    async () => {
      const u = await one(
        "INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id",
        ["Root", "root@wf.test", await passwordHash(password)],
      );
      await query(
        "INSERT INTO user_roles SELECT $1,id FROM roles WHERE admin_level=1",
        [u!.id],
      );
      root = await login("root@wf.test");
      const roles = (await root.agent.get("/api/admin/roles")).body.roles;
      for (const [email, label, role] of [
        [
          "coordinator@wf.test",
          "Coordinator",
          roles.find((r: any) => r.admin_level === 2),
        ],
        [
          "nhanvien@kun.demo",
          "Worker",
          roles.find((r: any) => r.name === "Nhân viên xử lý"),
        ],
        [
          "coworker@wf.test",
          "Coworker",
          roles.find((r: any) => r.name === "Nhân viên xử lý"),
        ],
        [
          "legacy@wf.test",
          "Manager title",
          roles.find((r: any) => r.name === "Quản lý"),
        ],
      ]) {
        const r = await write(root, "post", "/admin/users", {
          name: label,
          email,
          password,
          role_ids: [role.id],
          branch: role.admin_level === 0 ? "HCM" : undefined,
        });
        ok(r, 201);
        if (label === "Worker") employeeId = r.body.id;
        if (label === "Coworker") coworkerId = r.body.id;
      }
      coordinator = await login("coordinator@wf.test");
      employee = await login("NHANVIEN");
      coworker = await login("coworker@wf.test");
      legacy = await login("legacy@wf.test");
    },
  );
  await t.test(
    "coordinator creates customer, dossier, services and assigns different employees",
    async () => {
      let r = await write(coordinator, "post", "/customers", {
        name: "Khách hàng workflow",
        kind: "PERSONAL",
      });
      ok(r, 201);
      r = await write(coordinator, "post", "/admin/catalog/services", {
        name: "Dịch thuật workflow",
        default_price: "1000000",
      });
      ok(r, 201);
      const catalog = r.body.id;
      r = await write(coordinator, "post", "/admin/catalog/services", {
        name: "Công chứng workflow",
        default_price: "300000",
      });
      ok(r, 201);
      const secondCatalog = r.body.id;
      const coordinatorId = (await coordinator.agent.get("/api/auth/me")).body
        .user.id;
      const intake = {
        type_name: "  Hồ sơ dịch thuật cá nhân  ",
        company_name: "  Công ty Minh An  ",
        owner_id: coordinatorId,
        received_at: "2026-11-25",
        due_at: "2026-12-01",
      };
      const first = { catalog_id: catalog, assignee_id: employeeId };
      ok(await write(coordinator, "post", "/cases", intake), 400);
      ok(
        await write(coordinator, "post", "/cases", {
          ...intake,
          type_name: "   ",
          assignments: [first],
        }),
        400,
      );
      ok(
        await write(coordinator, "post", "/cases", {
          ...intake,
          assignments: [first, { catalog_id: secondCatalog }],
        }),
        400,
      );
      ok(
        await write(coordinator, "post", "/cases", {
          ...intake,
          assignments: [
            first,
            { catalog_id: secondCatalog, assignee_id: coordinatorId },
          ],
        }),
        400,
      );
      ok(
        await write(coordinator, "post", "/cases", {
          ...intake,
          assignments: [first, { ...first, assignee_id: coworkerId }],
        }),
        400,
      );
      ok(
        await write(coordinator, "post", "/cases", {
          ...intake,
          stamp_type: "UNKNOWN",
          assignments: [first],
        }),
        400,
      );
      for (const table of [
        "cases",
        "case_types",
        "case_services",
        "tasks",
        "notifications",
      ])
        assert.equal(
          (await one(`SELECT count(*)::int AS n FROM ${table}`))!.n,
          0,
        );
      r = await write(coordinator, "post", "/cases", {
        ...intake,
        stamp_type: "APOSTILLE",
        assignments: [
          first,
          { catalog_id: secondCatalog, assignee_id: coworkerId },
        ],
      });
      ok(r, 201);
      caseId = r.body.id;
      const casePath = `/api/cases/${caseId}`;
      for (const actor of [root, coordinator]) {
        const received = await actor.agent.get(casePath);
        ok(received);
        assert.equal(received.body.tasks.length, 2);
        assert.equal(received.body.services.length, 2);
      }
      ok(await coworker.agent.get(casePath));
      const notifications = await coworker.agent.get("/api/notifications");
      ok(notifications);
      assert(notifications.body.some((item: any) => item.case_id === caseId));
      const detail = (await coordinator.agent.get("/api/cases/" + caseId)).body;
      assert.equal(detail.customer_id, null);
      assert.equal(detail.type_name, "Hồ sơ dịch thuật cá nhân");
      assert.equal(detail.company_name, "Công ty Minh An");
      assert.equal(detail.stamp_type, "APOSTILLE");
      const companyResults = await coordinator.agent
        .get("/api/cases")
        .query({ q: "Minh An", search_by: "names" });
      ok(companyResults);
      assert.equal(companyResults.body.total, 1);
      assert.equal(companyResults.body.items[0].id, caseId);
      const byCode = await coordinator.agent
        .get("/api/cases")
        .query({ q: detail.code, search_by: "names" });
      ok(byCode);
      assert.equal(byCode.body.total, 0);
      const report = await root.agent
        .get("/api/reports")
        .query({ from: intake.received_at, to: intake.received_at });
      ok(report);
      assert.equal(report.body.services.length, 2);
      assert.equal(report.body.byGroup[0].name, null);
      const updateCase = {
        owner_id: coordinatorId,
        due_at: intake.due_at,
        stage: detail.stage,
        priority: detail.priority,
      };
      const unchanged = await write(
        coordinator,
        "patch",
        "/cases/" + caseId,
        updateCase,
      );
      ok(unchanged);
      assert.equal(unchanged.body.company_name, "Công ty Minh An");
      assert.equal(unchanged.body.stamp_type, "APOSTILLE");
      const cleared = await write(coordinator, "patch", "/cases/" + caseId, {
        ...updateCase,
        company_name: "",
        stamp_type: "NORMAL",
      });
      ok(cleared);
      assert.equal(cleared.body.company_name, null);
      assert.equal(cleared.body.stamp_type, "NORMAL");
      const matchingCases = await coordinator.agent.get("/api/cases").query({
        q: "dịch thuật cá nhân",
        type: detail.type_id,
        search_by: "names",
      });
      ok(matchingCases);
      assert.deepEqual(
        matchingCases.body.items.map((dossier: any) => dossier.id),
        [caseId],
      );
      const serviceOnly = await coordinator.agent.get("/api/cases").query({
        service: catalog,
        search_by: "customer_company",
      });
      ok(serviceOnly);
      assert.deepEqual(
        serviceOnly.body.items.map((dossier: any) => dossier.id),
        [caseId],
      );
      assert.equal(detail.tasks.length, 2);
      assert.equal(detail.services.length, 2);
      const translation = detail.services.find(
        (service: any) => service.catalog_id === catalog,
      );
      assert.equal(translation.price, "1000000");
      assert.equal(translation.owner_id, employeeId);
      assert(!("cost" in translation));
      serviceId = translation.id;
      const firstTask = detail.tasks.find(
        (task: any) => task.assignee_id === employeeId,
      );
      const secondTask = detail.tasks.find(
        (task: any) => task.assignee_id === coworkerId,
      );
      assert.equal(firstTask.service_id, serviceId);
      assert.equal(
        secondTask.service_id,
        detail.services.find(
          (service: any) => service.catalog_id === secondCatalog,
        ).id,
      );
      assert.equal(firstTask.status, "WAITING");
      assert.equal(secondTask.status, "WAITING");
      assert.equal(firstTask.due_at, intake.due_at);
      taskId = firstTask.id;
      otherTaskId = secondTask.id;
      for (const actor of [employee, coworker])
        assert(
          (await actor.agent.get("/api/notifications")).body.some(
            (notification: any) =>
              notification.case_id === caseId &&
              notification.title === "Bạn có đầu việc mới",
          ),
        );
    },
  );
  await t.test(
    "finance and security remain with root; all other job titles are assigned staff",
    async () => {
      for (const actor of [coordinator, employee, legacy]) {
        ok(await actor.agent.get("/api/finance/" + caseId), 403);
        ok(
          await actor.agent.get("/api/reports?from=2026-11-01&to=2026-11-30"),
          403,
        );
        ok(await actor.agent.get("/api/audit"), 403);
      }
      ok(await coordinator.agent.get("/api/admin/settings"), 403);
      ok(await write(coordinator, "post", "/commission-rules", {}), 403);
      ok(await write(employee, "post", "/cases", {}), 400);
      ok(await write(employee, "post", "/tasks", {}), 403);
      const customers = await employee.agent.get("/api/customers");
      ok(customers);
      assert.deepEqual(customers.body.items, []);
      ok(await employee.agent.get("/api/employees"), 403);
      const legacyMe = (await legacy.agent.get("/api/auth/me")).body.user;
      assert.equal(legacyMe.scope, "ASSIGNED");
      assert(!legacyMe.permissions.includes("tasks.assign"));
      ok(await legacy.agent.get("/api/cases/" + caseId), 404);
      ok(await root.agent.get("/api/finance/" + caseId));
    },
  );
  await t.test(
    "employees cannot see or mutate coworker jobs even under the same dossier",
    async () => {
      const tasks = (await employee.agent.get("/api/tasks")).body;
      assert.equal(tasks.total, 1);
      assert.equal(tasks.items[0].id, taskId);
      const details = (await employee.agent.get("/api/cases/" + caseId)).body;
      assert.deepEqual(
        details.tasks.map((t: any) => t.id),
        [taskId],
      );
      assert(!("price" in details.services[0]));
      ok(
        await employee.agent.get("/api/tasks/" + otherTaskId + "/history"),
        404,
      );
      ok(
        await write(employee, "patch", "/tasks/" + otherTaskId, {
          status: "COMPLETED",
        }),
        404,
      );
      ok(
        await write(employee, "post", "/tasks/" + otherTaskId + "/reports", {
          content: "Fake",
          progress: 100,
          status: "COMPLETED",
        }),
        404,
      );
      ok(
        await write(employee, "patch", "/tasks/" + taskId, {
          status: "PROCESSING",
          assignee_id: coworkerId,
        }),
        403,
      );
      ok(
        await write(coordinator, "patch", "/tasks/" + taskId, {
          status: "COMPLETED",
        }),
        403,
      );
    },
  );
  await t.test(
    "employee accepts, submits immutable progress report with private result file",
    async (taskTest) => {
      ok(
        await write(employee, "patch", "/tasks/" + taskId, {
          status: "PROCESSING",
          notes: "Đã nhận việc",
        }),
      );
      await taskTest.test(
        "employee sends a private issue and coordinator accepts, schedules and resolves it without changing task progress",
        async () => {
          const issueInput = {
            title: "Thiếu giấy tờ gốc",
            description: "Bản chụp bị mờ ở trang cuối.",
            support_needed: "Xin khách gửi lại bản rõ hơn.",
          };
          ok(
            await write(
              employee,
              "post",
              "/tasks/" + otherTaskId + "/issues",
              issueInput,
            ),
            404,
          );
          const submitted = await write(
            employee,
            "post",
            "/tasks/" + taskId + "/issues",
            issueInput,
          );
          ok(submitted, 201);
          const issueId = submitted.body.id;
          assert.equal(submitted.body.status, "OPEN");
          const detailUrl = "/api/task-issues/" + issueId;
          const replyUrl = "/task-issues/" + issueId + "/responses";
          const acceptUrl = "/task-issues/" + issueId + "/accept";
          ok(await coworker.agent.get(detailUrl), 404);
          assert.equal(
            (await coworker.agent.get("/api/task-issues?task_id=" + taskId))
              .body.total,
            0,
          );
          assert.equal(
            (await coordinator.agent.get("/api/task-issues?status=OPEN")).body
              .total,
            1,
          );
          ok(await root.agent.get(detailUrl));
          const reply = {
            message: "Đã nhờ khách gửi lại bản chụp.",
            status: "IN_SUPPORT",
          };
          ok(await write(root, "post", replyUrl, reply), 403);
          ok(await write(employee, "post", replyUrl, reply), 403);
          assert(
            (await coordinator.agent.get("/api/notifications")).body.some(
              (n: any) =>
                n.task_issue_id === issueId &&
                n.title === "Nhân viên báo trục trặc" &&
                n.task_issue_status === "OPEN",
            ),
          );
          const dates = (await one(
            "SELECT CURRENT_DATE+2 AS next, CURRENT_DATE-1 AS past",
          ))!;
          const appointment = {
            status: "IN_SUPPORT",
            recovery_due_at: dates.next,
            message: "Chờ khách gửi lại bản rõ.",
          };
          ok(await write(coordinator, "post", replyUrl, appointment), 409);
          ok(await write(root, "post", acceptUrl, {}), 403);
          ok(await write(employee, "post", acceptUrl, {}), 403);
          ok(await write(coordinator, "post", acceptUrl, {}));
          ok(await write(coordinator, "post", acceptUrl, {}));
          ok(
            await write(coordinator, "post", replyUrl, {
              ...appointment,
              recovery_due_at: dates.past,
            }),
            400,
          );
          const scheduled = await write(
            coordinator,
            "post",
            replyUrl,
            appointment,
          );
          ok(scheduled, 201);
          const retry = await write(coordinator, "post", replyUrl, appointment);
          ok(retry, 201);
          assert.equal(retry.body.id, scheduled.body.id);
          ok(await write(coordinator, "post", replyUrl, reply), 201);
          const active = await employee.agent.get(detailUrl);
          ok(active);
          assert.equal(active.body.status, "IN_SUPPORT");
          assert.equal(active.body.recovery_due_at, dates.next);
          assert.equal(active.body.responses[0].recovery_due_at, dates.next);
          assert.equal(active.body.responses[0].message, appointment.message);
          assert.equal(active.body.responses[1].message, reply.message);
          ok(
            await write(coordinator, "post", replyUrl, {
              message: "Đã có bản chụp rõ, tiếp tục xử lý.",
              status: "RESOLVED",
            }),
            201,
          );
          ok(await write(coordinator, "post", replyUrl, reply), 409);
          const resolved = (await employee.agent.get(detailUrl)).body;
          assert.equal(resolved.status, "RESOLVED");
          assert.equal(resolved.responses.length, 3);
          const employeeNotifications =
            await employee.agent.get("/api/notifications");
          ok(employeeNotifications);
          const recoveryNotifications = employeeNotifications.body.filter(
            (n: any) =>
              n.task_issue_id === issueId &&
              n.title === "Admin cấp 2 đã hẹn ngày khắc phục",
          );
          assert.equal(recoveryNotifications.length, 1);
          assert(
            recoveryNotifications[0].message.includes(
              dates.next.split("-").reverse().join("/"),
            ),
          );
          assert(
            employeeNotifications.body.some(
              (n: any) =>
                n.task_issue_id === issueId &&
                n.title === "Admin cấp 2 đã phản hồi",
            ),
          );
          const task = (await employee.agent.get("/api/tasks")).body.items.find(
            (task: any) => task.id === taskId,
          );
          assert.equal(task.status, "PROCESSING");
          assert.equal(task.report_count, 0);
        },
      );
      ok(
        await write(employee, "patch", "/tasks/" + taskId, {
          status: "COMPLETED",
        }),
        409,
      );
      const file = await employee.agent
        .post("/api/files")
        .set("Origin", "http://localhost:3000")
        .set("X-CSRF-Token", employee.csrf)
        .field("case_id", caseId)
        .field("task_id", taskId)
        .attach("file", Buffer.from("%PDF-1.4\nWorkflow output"), {
          filename: "ket-qua.pdf",
          contentType: "application/pdf",
        });
      ok(file, 201);
      attachmentId = file.body.id;
      ok(
        await coworker.agent.get("/api/files/" + attachmentId + "/download"),
        404,
      );
      let r = await write(employee, "post", "/tasks/" + taskId + "/reports", {
        content: "Đã dịch 3/5 trang",
        progress: 60,
        status: "PROCESSING",
        blockers: "Chờ bản gốc",
        attachment_ids: [attachmentId],
      });
      ok(r, 201);
      const firstId = r.body.id;
      r = await write(employee, "post", "/tasks/" + taskId + "/reports", {
        content: "Hoàn thành và đối soát bản dịch",
        progress: 100,
        status: "COMPLETED",
        attachment_ids: [attachmentId],
      });
      ok(r, 201);
      await assert.rejects(
        pool.query("UPDATE task_reports SET content=$1 WHERE id=$2", [
          "Changed",
          firstId,
        ]),
        /Append-only/,
      );
      const task = (await employee.agent.get("/api/tasks")).body.items[0];
      assert.equal(task.status, "COMPLETED");
      assert.equal(task.progress, 100);
      assert.equal(task.report_count, 2);
    },
  );
  await t.test(
    "coordinator and root see reports, worker sees assigned only, administrators are notified",
    async () => {
      const reports = (await coordinator.agent.get("/api/task-reports")).body;
      assert.equal(reports.total, 2);
      assert.equal(reports.items[0].attachments[0].id, attachmentId);
      assert.equal((await root.agent.get("/api/task-reports")).body.total, 2);
      assert.equal(
        (await employee.agent.get("/api/task-reports")).body.total,
        2,
      );
      assert.equal(
        (await coworker.agent.get("/api/task-reports")).body.total,
        0,
      );
      ok(await coworker.agent.get("/api/task-reports?task_id=" + taskId), 404);
      ok(
        await write(coordinator, "post", "/tasks/" + taskId + "/reports", {
          content: "Not the assignee",
          progress: 100,
          status: "COMPLETED",
        }),
        403,
      );
      for (const actor of [root, coordinator])
        assert(
          (await actor.agent.get("/api/notifications")).body.some(
            (n: any) => n.title === "Báo cáo công việc mới",
          ),
        );
      const dashboard = (await root.agent.get("/api/dashboard")).body;
      assert.equal(dashboard.tasks.done, 1);
      assert.equal(dashboard.tasks.total, 2);
      assert.equal(dashboard.workReports.total, 2);
      assert.equal(
        (await employee.agent.get("/api/dashboard")).body.tasks.total,
        1,
      );
      const reassigned = await write(coordinator, "patch", "/tasks/" + taskId, {
        assignee_id: coworkerId,
      });
      ok(reassigned);
      assert.equal(reassigned.body.status, "WAITING");
      assert.equal(reassigned.body.notes, "");
      ok(await employee.agent.get("/api/tasks/" + taskId + "/history"), 404);
      const newJob = (await coworker.agent.get("/api/tasks")).body.items.find(
        (job: any) => job.id === taskId,
      );
      assert.equal(newJob.progress, 0);
      assert.equal(
        (await coworker.agent.get("/api/task-reports?task_id=" + taskId)).body
          .total,
        0,
      );
      assert.equal(
        (await root.agent.get("/api/task-reports?task_id=" + taskId)).body
          .total,
        2,
      );
    },
  );
  await t.test(
    "employees browse posted work, claim it once and report on it",
    async () => {
      const coordinatorId = (await coordinator.agent.get("/api/auth/me")).body
        .user.id;
      const catalogs = await query(
        "SELECT id,name FROM service_catalog ORDER BY name LIMIT 2",
      );
      const additional = await write(
        coordinator,
        "post",
        "/admin/catalog/services",
        { name: "Hợp pháp hóa workflow" },
      );
      ok(additional, 201);
      const posted = await receiveCase(coordinator, {
        type_name: "Hồ sơ nhận việc tự chọn",
        owner_id: coordinatorId,
        received_at: "2026-11-25",
        due_at: "2026-12-01",
        notes: "Ghi chú nội bộ",
        priority: "HIGH",
        assignments: [
          { catalog_id: catalogs[0].id, assignee_id: null },
          { catalog_id: catalogs[1].id, assignee_id: employeeId },
          { catalog_id: additional.body.id, assignee_id: null },
        ],
      });
      ok(posted, 201);
      await query("UPDATE tasks SET title=$1 WHERE case_id=$2", [
        "Kiểm tra giấy tờ",
        posted.body.id,
      ]);
      await query(
        "UPDATE case_services SET due_at=NULL WHERE case_id=$1 AND owner_id IS NULL",
        [posted.body.id],
      );
      await query(
        "UPDATE case_services SET price=500000,discount=50000 WHERE case_id=$1",
        [posted.body.id],
      );
      const path = "/cases/" + posted.body.id;
      ok(await coworker.agent.get("/api" + path), 404);
      const browserList = await coworker.agent
        .get("/api/cases")
        .query({ view: "work", q: posted.body.code });
      ok(browserList);
      assert.equal(browserList.body.items[0].id, posted.body.id);
      assert.equal(browserList.body.items[0].priority, "HIGH");
      assert.equal(browserList.body.items[0].fee, "1350000");
      assert.equal(browserList.body.items[0].notes, null);
      assert.equal(browserList.body.items[0].coordinator_intake, true);
      const designated = browserList.body.items[0].service_progress.find(
        (service: any) => service.name === catalogs[1].name,
      );
      assert.equal(designated.accepted, false);
      assert.equal(designated.selectable, false);
      const intake = await coworker.agent.get("/api" + path + "/intake");
      ok(intake);
      assert.equal(intake.body.own_intake, false);
      assert.equal(intake.body.received_at, posted.body.received_at);
      assert.equal(intake.body.notes, null);
      assert.deepEqual(
        new Set(intake.body.services.map((service: any) => service.catalog_id)),
        new Set([catalogs[0].id, catalogs[1].id, additional.body.id]),
      );
      assert(
        intake.body.services.find(
          (service: any) => service.catalog_id === catalogs[1].id,
        ).assignee_name,
      );
      const changes = {
        due_at: posted.body.due_at,
        priority: posted.body.priority,
        type_name: "Hồ sơ nhận việc tự chọn",
        quantity: "2 bộ",
      };
      ok(
        await write(coworker, "patch", path, {
          ...changes,
          notes: "Sửa ghi chú nội bộ",
        }),
        403,
      );
      const sharedEdit = await write(coworker, "patch", path, changes);
      ok(sharedEdit);
      assert.deepEqual(sharedEdit.body, { id: posted.body.id });
      const edited = await coordinator.agent.get("/api" + path);
      ok(edited);
      assert.equal(edited.body.quantity, "2 bộ");
      assert.equal(edited.body.notes, "Ghi chú nội bộ");
      const notePath = path + "/notes";
      const employeeNote = "Khách sẽ bổ sung giấy tờ vào chiều mai.";
      const noteChange = { notes: employeeNote, previous_notes: "" };
      ok(await write(coworker, "patch", notePath, noteChange));
      ok(await write(coworker, "patch", notePath, noteChange));
      ok(
        await write(employee, "patch", notePath, {
          notes: "Ghi chú khác",
          previous_notes: "",
        }),
        409,
      );
      const withNote = await employee.agent
        .get("/api/cases")
        .query({ view: "work", q: posted.body.code });
      ok(withNote);
      assert.equal(withNote.body.items[0].notes, employeeNote);
      const detailWithNote = await coordinator.agent.get("/api" + path);
      ok(detailWithNote);
      assert.equal(detailWithNote.body.notes, "Ghi chú nội bộ");
      assert.equal(detailWithNote.body.employee_notes, employeeNote);
      ok(
        await write(employee, "patch", notePath, {
          notes: "",
          previous_notes: employeeNote,
        }),
      );
      const view = await employee.agent.get("/api" + path + "/work");
      ok(view);
      assert.deepEqual(
        new Set(view.body.items.map((item: any) => item.service_name)),
        new Set([catalogs[0].name, additional.body.name]),
      );
      const open = view.body.items.find(
        (item: any) => item.service_name === catalogs[0].name,
      );
      const remaining = view.body.items.find(
        (item: any) => item.service_name === additional.body.name,
      );
      const existingDossier = await employee.agent.get("/api" + path);
      ok(existingDossier);
      const reserved = existingDossier.body.tasks[0];
      assert.equal(open.due_at, posted.body.due_at);
      assert(open.selectable);
      assert(!("attachments" in view.body));
      ok(
        await write(coworker, "post", path + "/work/claim", {
          service_ids: [open.service_id],
          task_ids: [reserved.id],
        }),
        409,
      );
      const request = { service_ids: [open.service_id] };
      const claims = await Promise.all(
        [employee, coworker].map((actor) =>
          write(actor, "post", path + "/work/claim", request),
        ),
      );
      assert.deepEqual(
        claims.map((result) => result.status).sort(),
        [200, 409],
      );
      const winner = claims[0].status === 200 ? employee : coworker;
      const claimedId = claims.find((result) => result.status === 200)!.body
        .task_ids[0];
      assert.equal(
        (await one("SELECT count(*)::int AS n FROM tasks WHERE service_id=$1", [
          open.service_id,
        ]))!.n,
        1,
      );
      const accepted = await write(employee, "post", path + "/work/claim", {
        task_ids: [reserved.id],
      });
      ok(accepted);
      const afterFirst = await coworker.agent.get("/api" + path + "/work");
      ok(afterFirst);
      assert.deepEqual(
        afterFirst.body.items.map((item: any) => item.service_id),
        [remaining.service_id],
      );
      const stillListed = await coworker.agent
        .get("/api/cases")
        .query({ view: "work", q: posted.body.code });
      ok(stillListed);
      assert.equal(stillListed.body.total, 1);
      ok(
        await write(coworker, "post", path + "/work/claim", {
          service_ids: [remaining.service_id],
        }),
      );
      const afterLast = await employee.agent
        .get("/api/cases")
        .query({ view: "work" });
      ok(afterLast);
      assert.equal(afterLast.body.total, 0);
      const exhausted = await employee.agent.get("/api" + path + "/work");
      ok(exhausted);
      assert.deepEqual(exhausted.body.items, []);
      const active = await winner.agent
        .get("/api/tasks")
        .query({ case_id: posted.body.id, status: "PROCESSING" });
      ok(active);
      assert(active.body.items.some((task: any) => task.id === claimedId));
      ok(
        await write(winner, "post", "/tasks/" + claimedId + "/reports", {
          content: "Đã xử lý đầu việc tự nhận",
          progress: 100,
          status: "COMPLETED",
        }),
        201,
      );
    },
  );
  await t.test(
    "coordinator can assign unclaimed dossier services without duplicating tasks",
    async () => {
      const coordinatorId = (await coordinator.agent.get("/api/auth/me")).body
        .user.id;
      const services = (
        await coordinator.agent.get("/api/catalog")
      ).body.services.slice(0, 3);
      assert.equal(services.length, 3);
      const dossier = await receiveCase(coordinator, {
        type_name: "Hồ sơ giao việc từ danh sách",
        owner_id: coordinatorId,
        received_at: "2026-11-25",
        due_at: "2026-12-01",
        priority: "FAST",
        assignments: services.map((service: any, index: number) => ({
          catalog_id: service.id,
          assignee_id: index === 0 ? coworkerId : null,
        })),
      });
      ok(dossier, 201);
      const path = "/cases/" + dossier.body.id;
      const detail = await coordinator.agent.get("/api" + path);
      ok(detail);
      assert.equal(detail.body.services.length, 3);
      assert.equal(detail.body.tasks.length, 1);
      const counts = async (actor: any) => {
        const result = await actor.agent
          .get("/api/cases")
          .query({ q: dossier.body.code });
        ok(result);
        assert.equal(result.body.total, 1);
        const { unassigned_tasks, waiting_tasks, work_total, work_done } =
          result.body.items[0];
        return [unassigned_tasks, waiting_tasks, work_total, work_done];
      };
      assert.deepEqual(await counts(coordinator), [2, 1, 3, 0]);
      assert.deepEqual(await counts(coworker), [0, 1, 1, 0]);
      const alreadyAssigned = detail.body.tasks[0].service_id;
      const [first, concurrent] = detail.body.services.filter(
        (service: any) => service.id !== alreadyAssigned,
      );
      const assign = (actor: any, serviceId: string, assigneeId = employeeId) =>
        write(actor, "post", `${path}/services/${serviceId}/assign`, {
          assignee_id: assigneeId,
        });
      ok(await assign(employee, first.id), 403);
      ok(await assign(coordinator, alreadyAssigned), 409);
      ok(await assign(coordinator, first.id, coordinatorId), 400);
      const assigned = await assign(coordinator, first.id);
      ok(assigned, 201);
      assert.equal(assigned.body.status, "WAITING");
      assert.equal(assigned.body.assignee_id, employeeId);
      assert.equal(assigned.body.due_at, "2026-12-01");
      assert.equal(assigned.body.priority, "FAST");
      assert.deepEqual(await counts(coordinator), [1, 2, 3, 0]);
      const remaining = await coworker.agent.get("/api" + path + "/work");
      ok(remaining);
      assert.deepEqual(
        remaining.body.items.map((item: any) => item.service_id),
        [concurrent.id],
      );
      const employeeTasks = await employee.agent
        .get("/api/tasks")
        .query({ case_id: dossier.body.id });
      ok(employeeTasks);
      assert(
        employeeTasks.body.items.some(
          (task: any) => task.id === assigned.body.id,
        ),
      );

      const [coordinatorResponse, employeeResponse] = await Promise.all([
        assign(coordinator, concurrent.id),
        write(coworker, "post", path + "/work/claim", {
          service_ids: [concurrent.id],
        }),
      ]);
      if (coordinatorResponse.status === 201) ok(employeeResponse, 409);
      else {
        ok(coordinatorResponse, 409);
        ok(employeeResponse);
      }
      const updated = await coordinator.agent.get("/api" + path);
      ok(updated);
      assert.equal(updated.body.tasks.length, 3);
      const [unassigned, waiting, total, done] = await counts(coordinator);
      assert.deepEqual([unassigned, total, done], [0, 3, 0]);
      assert.equal(waiting, coordinatorResponse.status === 201 ? 3 : 2);
      assert.equal(
        updated.body.tasks.filter(
          (task: any) => task.service_id === concurrent.id,
        ).length,
        1,
      );
    },
  );
  await t.test(
    "intake saves a customer under the typed company and reuses matching records",
    async () => {
      const coordinatorId = (await coordinator.agent.get("/api/auth/me")).body
        .user.id;
      const service = (await coordinator.agent.get("/api/catalog")).body
        .services[0];
      const intake = {
        type_name: "Hồ sơ qua danh sách khách hàng",
        owner_id: coordinatorId,
        received_at: "2026-11-25",
        due_at: "2026-12-01",
        assignments: [{ catalog_id: service.id, assignee_id: employeeId }],
        customer: {
          name: "Vũ Thu Mai",
          phone: "0901 234 567",
          email: "mai@example.test",
        },
        company_name: "Công ty Ánh Dương",
      };
      const unsupported = await write(coordinator, "post", "/cases", {
        ...intake,
        assignments: [{ catalog_id: coordinatorId, assignee_id: employeeId }],
      });
      ok(unsupported, 400);
      const companies = () =>
        coordinator.agent
          .get("/api/customers")
          .query({ kind: "BUSINESS", q: intake.company_name });
      assert.equal((await companies()).body.total, 0);

      const created = await Promise.all([
        write(coordinator, "post", "/cases", intake),
        write(coordinator, "post", "/cases", {
          ...intake,
          customer: { ...intake.customer, phone: "0901234567" },
          company_name: "  CÔNG TY  ÁNH DƯƠNG ",
        }),
      ]);
      created.forEach((response) => ok(response, 201));
      const customerId = created[0].body.customer_id;
      assert(customerId);
      assert.equal(created[1].body.customer_id, customerId);
      const companyList = await companies();
      ok(companyList);
      assert.equal(companyList.body.total, 1);
      const company = await coordinator.agent.get(
        "/api/customers/" + companyList.body.items[0].id,
      );
      ok(company);
      assert.deepEqual(
        company.body.members.map((member: any) => member.id),
        [customerId],
      );
      const customer = await coordinator.agent.get(
        "/api/customers/" + customerId,
      );
      ok(customer);
      assert.equal(customer.body.cases.length, 2);
      assert.equal(customer.body.email, intake.customer.email);
      for (const [q, serviceId, total] of [
        [intake.customer.name, service.id, 2],
        [intake.company_name, service.id, 2],
        [intake.type_name, service.id, 0],
        [created[0].body.code, service.id, 0],
        [intake.customer.name, coordinatorId, 0],
      ]) {
        const results = await coordinator.agent.get("/api/cases").query({
          q,
          service: serviceId,
          search_by: "customer_company",
        });
        ok(results);
        assert.equal(results.body.total, total);
      }

      const conflict = await write(coordinator, "post", "/cases", {
        ...intake,
        company_name: "Công ty phải được hoàn tác",
        customer: { ...intake.customer, name: "Người khác" },
      });
      ok(conflict, 409);
      assert.equal(
        (
          await coordinator.agent
            .get("/api/customers")
            .query({ q: "Công ty phải được hoàn tác" })
        ).body.total,
        0,
      );
      const independent = await write(coordinator, "post", "/cases", {
        ...intake,
        company_name: "",
        customer: { name: "Phạm Anh Tú" },
      });
      ok(independent, 201);
      assert.equal(independent.body.company_name, null);
      const independentCustomer = await coordinator.agent.get(
        "/api/customers/" + independent.body.customer_id,
      );
      ok(independentCustomer);
      assert.equal(independentCustomer.body.company_id, null);

      const companyId = company.body.id;
      const unrelated = await write(coordinator, "post", "/customers", {
        name: "Khách hàng khác của công ty",
        kind: "PERSONAL",
        company_id: companyId,
      });
      ok(unrelated, 201);
      const assignedCustomers = await employee.agent
        .get("/api/customers")
        .query({
          q: intake.customer.name,
          kind: "PERSONAL",
        });
      ok(assignedCustomers);
      assert.deepEqual(
        assignedCustomers.body.items.map((item: any) => [
          item.id,
          item.case_count,
          item.company_name,
        ]),
        [[customerId, 2, company.body.name]],
      );
      const assignedDetail = await employee.agent.get(
        `/api/customers/${customerId}`,
      );
      ok(assignedDetail);
      assert.deepEqual(
        new Set(assignedDetail.body.cases.map((item: any) => item.id)),
        new Set(created.map((response) => response.body.id)),
      );
      assert.equal(assignedDetail.body.notes, undefined);
      const assignedCompany = await employee.agent.get(
        `/api/customers/${companyId}`,
      );
      ok(assignedCompany);
      assert.deepEqual(
        assignedCompany.body.members.map((item: any) => item.id),
        [customerId],
      );
      ok(
        await write(employee, "patch", `/customers/${companyId}`, {
          kind: "BUSINESS",
          name: company.body.name,
          contact_name: "Người liên hệ mới",
        }),
      );
      const editedCompany = await coordinator.agent.get(
        `/api/customers/${companyId}`,
      );
      ok(editedCompany);
      assert.equal(editedCompany.body.contact_name, "Người liên hệ mới");
      ok(await employee.agent.get(`/api/customers/${unrelated.body.id}`), 404);
      ok(await coworker.agent.get(`/api/customers/${customerId}`), 404);
      ok(
        await write(employee, "patch", `/customers/${customerId}`, {
          name: "Không được chỉnh sửa",
        }),
        403,
      );
      ok(
        await write(employee, "post", `/customers/${companyId}/archive`, {
          reason: "Xóa công ty khỏi danh sách",
        }),
      );
      assert.equal((await companies()).body.total, 0);
      const linkedCustomer = await coordinator.agent.get(
        `/api/customers/${customerId}`,
      );
      ok(linkedCustomer);
      assert.equal(linkedCustomer.body.company_id, companyId);
      assert.equal(linkedCustomer.body.cases.length, 2);
    },
  );
  await t.test(
    "team progress counts each dossier once per employee and uses today's activity",
    async () => {
      const summaryPath = "/api/tasks/team-progress";
      ok(await employee.agent.get(summaryPath), 403);
      const roles = (await root.agent.get("/api/admin/roles")).body.roles;
      const workerRole = roles.find(
        (role: any) => role.name === "Nhân viên xử lý",
      );
      const email = "daily-progress@wf.test";
      const created = await write(root, "post", "/admin/users", {
        name: "Nhân viên tiến độ",
        email,
        password,
        role_ids: [workerRole.id],
        branch: "HCM",
      });
      ok(created, 201);
      const workerId = created.body.id;
      const worker = await login(email);
      const ownerId = (await coordinator.agent.get("/api/auth/me")).body.user
        .id;
      const [firstService, secondService] = (
        await coordinator.agent.get("/api/catalog")
      ).body.services;
      const payload = {
        type_name: "Hồ sơ theo dõi tiến độ",
        owner_id: ownerId,
        received_at: "2026-11-25",
        due_at: "2026-12-01",
      };
      const older = await receiveCase(coordinator, {
        ...payload,
        assignments: [{ catalog_id: firstService.id, assignee_id: workerId }],
      });
      ok(older, 201);
      const olderTaskId = (await one("SELECT id FROM tasks WHERE case_id=$1", [
        older.body.id,
      ]))!.id;
      ok(
        await write(worker, "patch", "/tasks/" + olderTaskId, {
          status: "PROCESSING",
        }),
      );
      ok(
        await write(worker, "post", "/tasks/" + olderTaskId + "/reports", {
          status: "COMPLETED",
          progress: 100,
          content: "Hoàn thành hồ sơ cũ",
        }),
        201,
      );
      await query(
        "UPDATE task_status_history SET created_at=now()-interval '1 day' WHERE task_id=$1",
        [olderTaskId],
      );

      const dossier = await receiveCase(coordinator, {
        ...payload,
        assignments: [
          { catalog_id: firstService.id, assignee_id: workerId },
          { catalog_id: secondService.id, assignee_id: null },
        ],
      });
      ok(dossier, 201);
      const path = "/cases/" + dossier.body.id;
      const detail = (await coordinator.agent.get("/api" + path)).body;
      const assignedId = detail.tasks[0].id;
      await query("UPDATE tasks SET created_at=now()-interval '1 day' WHERE id=$1", [
        assignedId,
      ]);
      const unassignedId = detail.services.find(
        (item: any) => item.catalog_id === secondService.id,
      ).id;
      const snapshot = async (branch?: "HCM" | "HN") => {
        const response = await coordinator.agent
          .get(summaryPath)
          .query(branch ? { branch } : {});
        ok(response);
        assert(
          !response.body.employees.some((item: any) => item.id === ownerId),
        );
        return response.body.employees.find(
          (item: any) => item.id === workerId,
        );
      };
      assert.equal((await snapshot()).accepted_cases, 0);
      assert.equal((await snapshot()).unfinished_tasks, 1);
      const accepted = await write(worker, "post", path + "/work/claim", {
        service_ids: [unassignedId],
        task_ids: [assignedId],
      });
      ok(accepted);
      const claimedId = accepted.body.task_ids.find(
        (id: string) => id !== assignedId,
      );
      ok(
        await write(worker, "post", "/tasks/" + assignedId + "/reports", {
          status: "COMPLETED",
          progress: 100,
          content: "Đã làm xong đầu việc",
        }),
        201,
      );
      ok(
        await write(worker, "post", "/tasks/" + claimedId + "/reports", {
          status: "PROCESSING",
          progress: 40,
          content: "Đã xử lý một phần",
        }),
        201,
      );
      assert.deepEqual(await snapshot(), {
        id: workerId,
        name: "Nhân viên tiến độ",
        accepted_cases: 1,
        accepted_tasks: 2,
        done_accepted_tasks: 1,
        accepted_progress: 70,
        completed_today: 1,
        unfinished_tasks: 1,
      });
      assert.equal((await snapshot("HCM")).unfinished_tasks, 1);
      assert.equal((await snapshot("HN")).unfinished_tasks, 0);
      const today = (await coordinator.agent.get(summaryPath)).body.today;
      const casesPath = `${summaryPath}/${workerId}/cases`;
      ok(await worker.agent.get(casesPath), 403);
      const received = () =>
        coordinator.agent.get(casesPath).query({ day: today });
      const cases = await received();
      ok(cases);
      assert.equal(cases.body.day, today);
      assert.equal(cases.body.total, 1);
      assert.deepEqual(
        cases.body.items.map((item: any) => ({
          id: item.id,
          accepted_progress: item.accepted_progress,
          accepted_tasks: item.accepted_tasks,
          done_accepted_tasks: item.done_accepted_tasks,
          transferred_tasks: item.transferred_tasks,
        })),
        [
          {
            id: dossier.body.id,
            accepted_progress: 70,
            accepted_tasks: 2,
            done_accepted_tasks: 1,
            transferred_tasks: 0,
          },
        ],
      );
      ok(
        await write(coordinator, "patch", "/tasks/" + claimedId, {
          assignee_id: coworkerId,
        }),
      );
      const transferred = await received();
      ok(transferred);
      assert.equal(transferred.body.total, 1);
      assert.equal(transferred.body.items[0].accepted_progress, 100);
      assert.equal(transferred.body.items[0].transferred_tasks, 1);
      assert.equal((await snapshot()).unfinished_tasks, 0);
    },
  );
  await t.test(
    "coordinator must choose a branch when creating an employee without selecting a role",
    async () => {
      const email = "default-employee@wf.test";
      ok(
        await write(coordinator, "post", "/admin/users", {
          name: "Nhân viên mặc định",
          email,
          password,
        }),
        400,
      );
      const created = await write(coordinator, "post", "/admin/users", {
        name: "Nhân viên mặc định",
        email,
        password,
        department: "Vận hành",
        position: "Xử lý hồ sơ",
        branch: "HN",
      });
      ok(created, 201);
      assert.equal(created.body.branch, "HN");
      const id = created.body.id;
      const account = async () => {
        const result = await coordinator.agent.get("/api/admin/users");
        ok(result);
        return result.body.find((user: any) => user.id === id);
      };
      const before = await account();
      assert.equal(before.admin_level, 0);
      assert.equal(before.roles, "Nhân viên xử lý");
      assert.equal(before.branch, "HN");
      const worker = await login(email);
      ok(await worker.agent.get("/api/tasks"));
      ok(await worker.agent.get("/api/admin/users"), 403);
      ok(
        await write(coordinator, "patch", "/admin/users/" + id, {
          name: "Nhân viên đổi tên",
          active: false,
          branch: "HCM",
        }),
      );
      const after = await account();
      assert.equal(after.name, "Nhân viên đổi tên");
      assert.equal(after.active, false);
      assert.deepEqual(after.role_ids, before.role_ids);
      assert.equal(after.department, "Vận hành");
      assert.equal(after.position, "Xử lý hồ sơ");
      assert.equal(after.branch, "HCM");

      const rootId = (await root.agent.get("/api/auth/me")).body.user.id;
      ok(
        await write(coordinator, "patch", "/admin/users/" + rootId, {
          name: "Không được sửa quyền quản trị",
          active: true,
        }),
        403,
      );
    },
  );
  await t.test(
    "branch views separate dossiers and related work while retaining shared customers and accounts",
    async () => {
      const coordinatorId = (await coordinator.agent.get("/api/auth/me")).body
        .user.id;
      const service = await write(
        coordinator,
        "post",
        "/admin/catalog/services",
        { name: "Dịch vụ hai chi nhánh" },
      );
      ok(service, 201);
      const intake = {
        type_name: "Hồ sơ thử chi nhánh",
        company_name: "Công ty hai chi nhánh",
        owner_id: coordinatorId,
        received_at: "2026-11-25",
        due_at: "2026-12-01",
        assignments: [{ catalog_id: service.body.id, assignee_id: employeeId }],
      };
      const registration = {
        name: intake.company_name,
        kind: "BUSINESS",
        branch: "HN",
        contact_name: "Liên hệ công ty",
      };
      ok(
        await write(employee, "post", "/customers", {
          ...registration,
          kind: "PERSONAL",
        }),
        403,
      );
      const registered = await write(
        employee,
        "post",
        "/customers",
        registration,
      );
      ok(registered, 201);
      const companyPath = `/customers/${registered.body.id}`;
      ok(await employee.agent.get(`/api${companyPath}`));
      ok(await coworker.agent.get(`/api${companyPath}`), 404);
      ok(
        await write(coworker, "patch", companyPath, {
          name: "Ngoài phạm vi",
          kind: "BUSINESS",
        }),
        404,
      );
      ok(
        await write(coworker, "post", companyPath + "/archive", {
          reason: "Kiểm tra quyền xóa",
        }),
        404,
      );
      ok(
        await write(employee, "patch", companyPath, {
          name: registration.name,
          kind: "BUSINESS",
          contact_name: "Liên hệ mới",
          tax_code: "0123456789",
        }),
      );
      const companyList = (branch: string) =>
        coordinator.agent.get("/api/customers").query({
          branch,
          kind: "BUSINESS",
          q: registration.name,
        });
      const registeredList = await companyList("HN");
      const otherList = await companyList("HCM");
      ok(registeredList);
      ok(otherList);
      assert.equal(registeredList.body.items[0].id, registered.body.id);
      assert.equal(registeredList.body.items[0].case_count, 0);
      assert.equal(otherList.body.total, 0);
      const emptyCompany = await coordinator.agent
        .get(`/api/customers/${registered.body.id}`)
        .query({ branch: "HN" });
      ok(emptyCompany);
      assert.deepEqual(emptyCompany.body.members, []);
      assert.equal(emptyCompany.body.contact_name, "Liên hệ mới");
      assert.equal(emptyCompany.body.tax_code, "0123456789");
      const picker = await employee.agent
        .get("/api/cases/intake-companies")
        .query({ q: registered.body.code });
      ok(picker);
      assert.deepEqual(picker.body.items, [
        {
          id: registered.body.id,
          name: registration.name,
          code: registered.body.code,
        },
      ]);
      ok(
        await write(coordinator, "post", "/customers", {
          ...registration,
          name: "CÔNG TY  HAI CHI NHÁNH",
        }),
        409,
      );
      const hcm = await receiveCase(coordinator, {
        ...intake,
        company_name: undefined,
        company_id: registered.body.id,
        customer: { name: "Khách miền Nam" },
      });
      const hn = await receiveCase(coordinator, {
        ...intake,
        customer: { name: "Khách miền Bắc" },
        branch: "HN",
      });
      ok(hcm, 201);
      ok(hn, 201);
      const temporaryCompany = await write(employee, "post", "/customers", {
        name: "Công ty có thể xóa",
        kind: "BUSINESS",
      });
      ok(temporaryCompany, 201);
      const temporaryPath = `/customers/${temporaryCompany.body.id}`;
      ok(
        await write(employee, "patch", temporaryPath, {
          name: " CÔNG TY  HAI CHI NHÁNH ",
          kind: "BUSINESS",
        }),
        409,
      );
      ok(
        await write(employee, "post", temporaryPath + "/archive", {
          reason: "Xóa công ty khỏi danh sách",
        }),
      );
      const afterArchive = await employee.agent.get("/api/customers").query({
        kind: "BUSINESS",
        q: temporaryCompany.body.code,
      });
      ok(afterArchive);
      assert.equal(afterArchive.body.total, 0);
      assert.equal(hcm.body.branch, "HCM");
      assert.equal(hn.body.branch, "HN");
      const branchCases = (branch: string) =>
        coordinator.agent
          .get("/api/cases")
          .query({ branch, q: intake.company_name });
      for (const dossier of [hcm.body, hn.body]) {
        const result = await branchCases(dossier.branch);
        ok(result);
        assert.deepEqual(
          result.body.items.map((item: any) => item.id),
          [dossier.id],
        );
        const tasks = await coordinator.agent
          .get("/api/tasks")
          .query({ branch: dossier.branch, q: dossier.code });
        ok(tasks);
        assert.equal(tasks.body.total, 1);
        assert.equal(tasks.body.items[0].case_id, dossier.id);
        const companies = await companyList(dossier.branch);
        ok(companies);
        assert.equal(companies.body.total, 1);
        assert.equal(companies.body.items[0].id, registered.body.id);
        const company = await coordinator.agent
          .get(`/api/customers/${companies.body.items[0].id}`)
          .query({ branch: dossier.branch });
        ok(company);
        assert.deepEqual(
          company.body.members.map((member: any) => member.id),
          [dossier.customer_id],
        );
        const report = await root.agent.get("/api/reports").query({
          branch: dossier.branch,
          from: intake.received_at,
          to: intake.received_at,
          service: service.body.id,
        });
        ok(report);
        assert.deepEqual(
          report.body.services.map((item: any) => item.case_id),
          [dossier.id],
        );
      }
      const dashboard = await coordinator.agent
        .get("/api/dashboard")
        .query({ branch: "HN" });
      ok(dashboard);
      assert.equal(dashboard.body.kpi.cases, 1);
      assert.equal(dashboard.body.tasks.total, 1);
      const submissionCalendar = (month: string, branch: string) =>
        coordinator.agent
          .get("/api/cases/submission-calendar")
          .query({ month, branch });
      const december = await submissionCalendar("2026-12", "HN");
      ok(december);
      assert.deepEqual(
        december.body.items.map(
          ({ id, due_at, customer_name, owner_name }: any) => [
            id,
            due_at,
            customer_name,
            owner_name,
          ],
        ),
        [[hn.body.id, "2026-12-01", "Khách miền Bắc", "Coordinator"]],
      );
      const november = await submissionCalendar("2026-11", "HN");
      ok(november);
      assert.deepEqual(november.body.items, []);
      ok(await submissionCalendar("2026-13", "HN"), 400);
      const hnTask = await one("SELECT id FROM tasks WHERE case_id=$1", [
        hn.body.id,
      ]);
      ok(
        await write(employee, "post", `/cases/${hn.body.id}/work/claim`, {
          task_ids: [hnTask!.id],
        }),
      );
      const employeeCases = (branch: string) =>
        coordinator.agent
          .get(`/api/tasks/team-progress/${employeeId}/cases`)
          .query({ branch, limit: 100 });
      const northWork = await employeeCases("HN");
      const southWork = await employeeCases("HCM");
      ok(northWork);
      ok(southWork);
      assert.deepEqual(
        northWork.body.items.map((item: any) => item.id),
        [hn.body.id],
      );
      assert(!southWork.body.items.some((item: any) => item.id === hn.body.id));

      const transfer = {
        branch: "HCM",
        owner_id: coordinatorId,
        due_at: hn.body.due_at,
        stage: hn.body.stage,
        priority: hn.body.priority,
      };
      ok(
        await write(coordinator, "patch", `/cases/${hn.body.id}`, transfer),
        403,
      );
      ok(await write(root, "patch", `/cases/${hn.body.id}`, transfer));
      assert.equal((await branchCases("HN")).body.total, 0);
      assert.equal((await branchCases("HCM")).body.total, 2);
      assert.deepEqual(
        (await submissionCalendar("2026-12", "HN")).body.items,
        [],
      );
    },
  );
  await t.test(
    "assigned employees report failed submissions and only the coordinator reschedules them",
    async () => {
      const dates = (await one(
        `SELECT (date_trunc('month',CURRENT_DATE)::date-1) AS past,
              CURRENT_DATE AS today,
              (date_trunc('month',CURRENT_DATE)+interval '1 month')::date AS next`,
      ))!;
      const owner = (await coordinator.agent.get("/api/auth/me")).body.user.id;
      const catalog = await coordinator.agent.get("/api/catalog");
      ok(catalog);
      const service = catalog.body.services.find(
        (entry: any) => entry.name === "Nộp hồ sơ" && entry.active,
      );
      assert(service);
      const intake = {
        owner_id: owner,
        type_name: "Hồ sơ thử lịch nộp",
        branch: "HN",
        received_at: dates.past,
        assignments: [{ catalog_id: service.id, assignee_id: employeeId }],
      };
      const failed = await receiveCase(coordinator, {
        ...intake,
        due_at: dates.today,
        submission_due_at: dates.past,
      });
      const submitted = await receiveCase(root, {
        ...intake,
        due_at: dates.past,
      });
      const pending = await receiveCase(root, {
        ...intake,
        due_at: dates.today,
      });
      for (const dossier of [failed, submitted, pending]) ok(dossier, 201);
      const assignedCase = await employee.agent.get(
        `/api/cases/${failed.body.id}`,
      );
      ok(assignedCase);
      assert.equal(assignedCase.body.tasks[0].title, "Nộp hồ sơ");
      assert.equal(assignedCase.body.tasks[0].assignee_id, employeeId);
      const mark = (actor: any, dossier: any, outcome: string) =>
        write(actor, "post", `/cases/${dossier.body.id}/submission-result`, {
          scheduled_for: dossier.body.submission_due_at ?? dossier.body.due_at,
          outcome,
          reason: outcome === "FAILED" ? "Thiếu giấy tờ" : "",
        });
      const reportable = (actor: any, case_id: string) =>
        actor.agent.get("/api/cases/submissions-to-report").query({ case_id });
      assert.equal((await reportable(employee, failed.body.id)).body.total, 1);
      assert.equal((await reportable(employee, pending.body.id)).body.total, 0);
      assert.equal((await reportable(coworker, failed.body.id)).body.total, 0);
      ok(await mark(employee, pending, "FAILED"), 400);
      ok(await mark(coordinator, failed, "FAILED"), 403);
      ok(await mark(coworker, failed, "FAILED"), 404);
      ok(await mark(employee, failed, "SUBMITTED"), 403);
      ok(
        await write(
          employee,
          "post",
          `/cases/${failed.body.id}/submission-result`,
          {
            scheduled_for: dates.past,
            outcome: "FAILED",
            reason: " ",
          },
        ),
        400,
      );
      ok(await mark(coordinator, submitted, "SUBMITTED"));
      ok(await mark(employee, submitted, "FAILED"), 409);

      const firstReports = await Promise.all([
        mark(employee, failed, "FAILED"),
        mark(employee, failed, "FAILED"),
      ]);
      firstReports.forEach((response) => ok(response));
      const issueId = firstReports[0].body.issue_id;
      assert.equal(firstReports[1].body.issue_id, issueId);
      const issues = await coordinator.agent
        .get("/api/task-issues")
        .query({ branch: "HN", q: failed.body.code });
      ok(issues);
      assert.equal(issues.body.total, 1);
      assert.equal(issues.body.items[0].id, issueId);
      assert.equal(issues.body.items[0].submission_due_at, dates.past);
      assert.equal(issues.body.items[0].task_id, null);
      assert.equal(issues.body.items[0].author_id, employeeId);
      assert.equal(issues.body.items[0].description, "Thiếu giấy tờ");
      assert.equal((await reportable(employee, failed.body.id)).body.total, 0);
      const notifications = await coordinator.agent.get("/api/notifications");
      ok(notifications);
      assert.equal(
        notifications.body.filter((n: any) => n.task_issue_id === issueId)
          .length,
        1,
      );
      ok(await employee.agent.get(`/api/task-issues/${issueId}`));
      ok(await coworker.agent.get(`/api/task-issues/${issueId}`), 404);
      const reschedule = (actor: any, due_at: string) =>
        write(actor, "post", `/task-issues/${issueId}/reschedule`, {
          due_at,
          message: "Đã bổ sung giấy tờ",
        });
      ok(await reschedule(root, dates.next), 403);
      ok(await reschedule(coordinator, dates.next), 409);
      ok(
        await write(coordinator, "post", `/task-issues/${issueId}/accept`, {}),
      );
      ok(await reschedule(coordinator, dates.past), 400);
      ok(
        await write(coordinator, "patch", `/cases/${failed.body.id}`, {
          owner_id: owner,
          due_at: dates.today,
          submission_due_at: dates.next,
          stage: failed.body.stage,
          priority: failed.body.priority,
        }),
        409,
      );
      ok(await reschedule(coordinator, dates.next));
      ok(await reschedule(coordinator, dates.next));
      const rescheduledDossier = await coordinator.agent.get(
        `/api/cases/${failed.body.id}`,
      );
      ok(rescheduledDossier);
      assert.equal(rescheduledDossier.body.submission_due_at, dates.next);
      assert.equal(rescheduledDossier.body.due_at, dates.today);
      const issue = await coordinator.agent.get(`/api/task-issues/${issueId}`);
      ok(issue);
      assert.equal(issue.body.status, "RESOLVED");
      assert.equal(issue.body.rescheduled_for, dates.next);
      assert.equal(issue.body.responses.length, 1);
      const employeeNotifications =
        await employee.agent.get("/api/notifications");
      ok(employeeNotifications);
      assert.equal(
        employeeNotifications.body.filter(
          (n: any) => n.task_issue_id === issueId,
        ).length,
        1,
      );
      const calendar = (day: string, branch = "HN") =>
        coordinator.agent
          .get("/api/cases/submission-calendar")
          .query({ month: day.slice(0, 7), branch });
      const history = await calendar(dates.past);
      ok(history);
      assert.deepEqual(
        history.body.items
          .filter((item: any) =>
            [failed.body.id, submitted.body.id].includes(item.id),
          )
          .map((item: any) => [
            item.id,
            item.due_at,
            item.submission_result,
            item.submission_reason,
            item.rescheduled_for,
          ]),
        [
          [failed.body.id, dates.past, "FAILED", "Thiếu giấy tờ", dates.next],
          [submitted.body.id, dates.past, "SUBMITTED", null, null],
        ],
      );
      const future = await calendar(dates.next);
      ok(future);
      const newPlan = future.body.items.filter(
        (item: any) => item.id === failed.body.id,
      );
      assert.equal(newPlan.length, 1);
      assert.equal(newPlan[0].due_at, dates.next);
      assert.equal(newPlan[0].submission_owner_id, employeeId);
      assert.equal(newPlan[0].submission_owner_name, "Worker");
      assert.equal(newPlan[0].owner_name, "Coordinator");
      assert.equal(newPlan[0].submission_result, null);
      assert.equal(newPlan[0].submission_reason, null);
      const otherBranch = await calendar(dates.next, "HCM");
      ok(otherBranch);
      assert(
        !otherBranch.body.items.some((item: any) => item.id === failed.body.id),
      );
    },
  );
  await t.test(
    "admin calendar follows an employee's planned submission date and time slot",
    async () => {
      const typeName = "Hồ sơ có lịch nộp";
      const created = await receiveCase(employee, {
        customer: { name: "Khách hẹn lịch nộp" },
        type_name: typeName,
        owner_id: employeeId,
        branch: "HN",
        received_at: "2096-12-30",
        submission_due_at: "2097-01-02",
        due_at: "2097-02-20",
      });
      const { id } = created.body;
      const calendar = async (
        month: string,
        actor = coordinator,
        branch?: string,
      ) => {
        const response = await actor.agent
          .get("/api/cases/submission-calendar")
          .query(branch ? { month, branch } : { month });
        ok(response);
        return response.body;
      };
      const december = await calendar("2096-12");
      assert.deepEqual(december.items, []);
      assert.equal(december.next_scheduled_for, "2097-01-02");
      assert.equal(
        (await calendar("2096-12", coordinator, "HCM")).next_scheduled_for,
        null,
      );
      assert.equal(
        (await calendar("2096-12", coworker)).next_scheduled_for,
        null,
      );
      assert.deepEqual(
        (await calendar("2097-01")).items.map((item: any) => [
          item.id,
          item.due_at,
          item.time_slot,
        ]),
        [[id, "2097-01-02", null]],
      );
      const setSlot = (
        time_slot: "AM" | "PM",
        previous_time_slot: "AM" | null,
      ) =>
        write(employee, "patch", `/cases/${id}/time-slot`, {
          time_slot,
          previous_time_slot,
        });
      ok(await setSlot("AM", null));
      const [morning] = (await calendar("2097-01")).items;
      assert.equal(morning.time_slot, "AM");
      assert.equal(morning.submission_owner_id, employeeId);
      assert.equal(morning.submission_owner_name, "Worker");

      ok(
        await write(employee, "patch", `/cases/${id}`, {
          type_name: typeName,
          priority: "NORMAL",
          submission_due_at: "2097-02-03",
          due_at: "2097-02-20",
        }),
      );
      const january = await calendar("2097-01");
      assert.deepEqual(january.items, []);
      assert.equal(january.next_scheduled_for, "2097-02-03");
      ok(await setSlot("PM", "AM"));
      assert.deepEqual(
        (await calendar("2097-02")).items.map((item: any) => [
          item.id,
          item.due_at,
          item.time_slot,
        ]),
        [[id, "2097-02-03", "PM"]],
      );

      ok(await write(employee, "post", `/cases/${id}/archive`, {}));
      assert.equal((await calendar("2097-01")).next_scheduled_for, null);
      assert.deepEqual((await calendar("2097-02")).items, []);
    },
  );
  await t.test(
    "intake publishes assigned and self-assignable work immediately",
    async () => {
      const dates = (await one(
        "SELECT CURRENT_DATE-2 AS past, CURRENT_DATE+3 AS next",
      ))!;
      const intake = {
        owner_id: employeeId,
        type_name: "Hồ sơ nhân viên tự tiếp nhận",
        branch: "HN",
        customer: {
          name: "Khách hồ sơ nhân viên",
          phone: "0917256349",
          email: "intake@example.test",
        },
        company_name: "Công ty hồ sơ nhân viên",
        received_at: dates.past,
        due_at: dates.next,
        priority: "FAST",
        quantity: "3 bộ",
        total_price: "2350000",
        stamp_type: "APOSTILLE",
        notes: "Kiểm tra hộ chiếu.\nKhách nhận bản giấy tại văn phòng.",
        submission_due_at: dates.past,
      };
      ok(
        await write(employee, "post", "/cases", {
          ...intake,
          due_at: "2000-01-01",
        }),
        400,
      );
      ok(
        await write(employee, "post", "/cases", {
          ...intake,
          owner_id: coworkerId,
        }),
        403,
      );
      const catalogId = (await one(
        "SELECT id FROM service_catalog WHERE name='Nộp hồ sơ'",
      ))!.id;
      const coordinatorId = (await coordinator.agent.get("/api/auth/me")).body
        .user.id;
      const catalog = await employee.agent.get("/api/catalog");
      ok(catalog);
      assert(
        catalog.body.assignees.some((person: any) => person.id === coworkerId),
      );
      assert(
        !catalog.body.assignees.some(
          (person: any) => person.id === coordinatorId,
        ),
      );
      ok(
        await write(employee, "post", "/cases", {
          ...intake,
          assignments: [{ catalog_id: catalogId, assignee_id: coordinatorId }],
        }),
        400,
      );
      const openCatalog = catalog.body.services.find(
        (item: any) => item.active && item.id !== catalogId,
      );
      const selections = [
        { catalog_id: catalogId, assignee_id: coworkerId },
        { catalog_id: openCatalog.id, assignee_id: null },
      ];
      const created = await write(employee, "post", "/cases", {
        ...intake,
        assignments: selections,
      });
      ok(created, 201);
      const id = created.body.id;
      const path = "/api/cases/" + id;
      const designated = (worker: typeof employee) =>
        worker.agent
          .get("/api/tasks")
          .query({ case_id: id, view: "designated" });
      ok(await coworker.agent.get(path));
      const mine = await employee.agent
        .get("/api/cases")
        .query({ view: "mine", branch: "HN" });
      ok(mine);
      assert.deepEqual(
        mine.body.items.map((item: any) => item.id),
        [id],
      );
      const open = await employee.agent
        .get("/api/cases")
        .query({ view: "work", q: created.body.code });
      ok(open);
      assert.equal(open.body.total, 1);
      const [listed] = open.body.items;
      for (const [actor, issuerTotal] of [
        [employee, 1],
        [coworker, 0],
        [root, 1],
        [coordinator, 1],
      ] as const) {
        const results = await actor.agent.get("/api/cases").query({
          view: "service-results",
          q: created.body.code,
        });
        ok(results);
        assert.equal(results.body.total, issuerTotal);
        if (issuerTotal) {
          const [item] = results.body.items;
          assert.equal(item.id, id);
          assert.equal(item.notes, intake.notes);
          assert.equal(item.fee, intake.total_price);
          assert.deepEqual(
            item.service_progress.map((service: any) => service.name).sort(),
            ["Nộp hồ sơ", openCatalog.name].sort(),
          );
          if (actor === root || actor === coordinator) {
            assert.equal(item.received_by_name, "Worker");
            assert(item.service_progress.every((service: any) => !service.can_report));
          } else {
            assert.equal(item.received_by_name, undefined);
          }
        }
      }
      const adminWork = (assignee: string) =>
        root.agent.get("/api/cases").query({
          view: "service-results",
          q: created.body.code,
          assignee,
          task_status: "WAITING",
          task_deadline: "upcoming",
        });
      const assignedWork = await adminWork(coworkerId);
      ok(assignedWork);
      assert.deepEqual(assignedWork.body.items.map((item: any) => item.id), [id]);
      const unrelatedWork = await adminWork(employeeId);
      ok(unrelatedWork);
      assert.equal(unrelatedWork.body.total, 0);
      const coworkerPool = await coworker.agent.get("/api/cases").query({
        view: "work",
        q: created.body.code,
      });
      ok(coworkerPool);
      assert.equal(coworkerPool.body.total, 0);
      ok(
        await write(coworker, "patch", `/cases/${id}/payment-code`, {
          payment_code: "Mã không được đổi",
          previous_payment_code: created.body.code,
        }),
        404,
      );
      assert.deepEqual(
        {
          id: listed.id,
          branch: listed.branch,
          received_at: listed.received_at,
          due_at: listed.due_at,
          submission_due_at: listed.submission_due_at,
          priority: listed.priority,
          quantity: listed.quantity,
          stamp_type: listed.stamp_type,
          notes: listed.notes,
          customer_phone: listed.customer_phone,
          customer_email: listed.customer_email,
          services: listed.services,
        },
        {
          id,
          branch: intake.branch,
          received_at: intake.received_at,
          due_at: intake.due_at,
          submission_due_at: intake.submission_due_at,
          priority: intake.priority,
          quantity: intake.quantity,
          stamp_type: intake.stamp_type,
          notes: intake.notes,
          customer_phone: intake.customer.phone,
          customer_email: intake.customer.email,
          services: openCatalog.name,
        },
      );
      ok(
        await write(employee, "post", `/cases/${id}/status`, {
          status: "ARCHIVED",
          reason: "test",
        }),
        403,
      );
      const upload = (actor: any, case_id: string) =>
        actor.agent
          .post("/api/files")
          .set("Origin", "http://localhost:3000")
          .set("X-CSRF-Token", actor.csrf)
          .field("case_id", case_id)
          .attach("file", Buffer.from("%PDF-1.4\nOriginal intake document"), {
            filename: "ho-so-goc.pdf",
            contentType: "application/pdf",
          });
      ok(await upload(coworker, id), 400);
      const assigned = await one(
        `SELECT assigned.case_id FROM tasks assigned JOIN cases c ON c.id=assigned.case_id
         WHERE assigned.assignee_id=$1 AND c.created_by IS DISTINCT FROM $1 LIMIT 1`,
        [employeeId],
      );
      assert(assigned);
      ok(await upload(employee, assigned.case_id), 400);
      const document = await upload(employee, id);
      ok(document, 201);
      const details = await employee.agent.get(path);
      ok(details);
      assert.equal(details.body.customer_name, intake.customer.name);
      assert.equal(details.body.branch, "HN");
      assert.equal(details.body.received_at, dates.past);
      assert.equal(details.body.due_at, dates.next);
      assert.equal(details.body.quantity, "3 bộ");
      assert.equal(details.body.total_price, intake.total_price);
      assert.equal(details.body.notes, intake.notes);
      assert.equal(details.body.submission_due_at, dates.past);
      assert.equal(details.body.priority, "FAST");
      assert.equal(details.body.tasks.length, 0);
      assert.equal(details.body.attachments[0].name, "ho-so-goc.pdf");
      const managed = await coordinator.agent.get(path);
      ok(managed);
      assert.equal(managed.body.attachments[0].id, document.body.id);
      assert.equal(managed.body.services.length, 2);
      assert.equal(listed.own_intake, true);
      const ownList = await employee.agent
        .get("/api/cases")
        .query({ view: "work", q: created.body.code });
      ok(ownList);
      assert.equal(ownList.body.items[0].own_intake, true);
      assert.equal(ownList.body.items[0].fee, intake.total_price);
      const editForm = await employee.agent.get(path + "/intake");
      ok(editForm);
      assert.equal(editForm.body.customer_name, intake.customer.name);
      assert.equal(editForm.body.customer_phone, intake.customer.phone);
      assert.equal(editForm.body.customer_email, intake.customer.email);
      assert.equal(editForm.body.company_name, intake.company_name);
      assert.equal(editForm.body.notes, intake.notes);
      assert.equal(editForm.body.total_price, intake.total_price);
      const changes = {
        type_name: "Hồ sơ xác nhận bổ sung",
        due_at: dates.next,
        submission_due_at: dates.next,
        quantity: "4 bộ",
        total_price: "2750000",
        stamp_type: "NORMAL",
        priority: "FAST",
        notes: "Đã bổ sung giấy tờ",
      };
      ok(await write(coworker, "patch", `/cases/${id}`, changes), 403);
      ok(
        await write(employee, "patch", `/cases/${id}`, {
          ...changes,
          branch: "HCM",
          owner_id: coworkerId,
        }),
        400,
      );
      ok(await write(employee, "patch", `/cases/${id}`, changes));
      const edited = await coordinator.agent.get(path);
      ok(edited);
      for (const [field, value] of Object.entries(changes))
        assert.equal(edited.body[field], value);
      assert.equal(edited.body.branch, intake.branch);
      assert.equal(edited.body.owner_id, employeeId);
      assert.equal(edited.body.tasks[0].assignee_id, coworkerId);
      const inlineNotes = "Đã nhận đủ bản gốc.";
      ok(
        await write(employee, "patch", `/cases/${id}/notes`, {
          notes: inlineNotes,
          previous_notes: changes.notes,
        }),
      );
      const refreshedIntake = await employee.agent.get(path + "/intake");
      ok(refreshedIntake);
      assert.equal(refreshedIntake.body.notes, inlineNotes);
      const notifications = await coordinator.agent.get("/api/notifications");
      ok(notifications);
      assert(
        notifications.body.some(
          (item: any) =>
            item.case_id === id && item.title === "Nhân viên đã tải hồ sơ",
        ),
      );
      const regular = await write(employee, "post", "/cases", {
        ...intake,
        priority: "NORMAL",
        assignments: selections,
      });
      const urgent = await write(employee, "post", "/cases", {
        ...intake,
        priority: "HIGH",
      });
      ok(regular, 201);
      ok(urgent, 201);
      const listPage = (page: number, sort?: string) =>
        employee.agent.get("/api/cases").query({
          view: "mine",
          branch: "HN",
          q: intake.company_name,
          limit: 2,
          page,
          ...(sort ? { sort } : {}),
        });
      const firstPage = await listPage(1);
      const secondPage = await listPage(2);
      const newest = await listPage(1, "newest");
      for (const response of [firstPage, secondPage, newest]) ok(response);
      assert.deepEqual(
        firstPage.body.items.map((item: any) => item.id),
        [urgent.body.id, id],
      );
      assert.deepEqual(
        secondPage.body.items.map((item: any) => item.id),
        [regular.body.id],
      );
      assert.deepEqual(
        newest.body.items.map((item: any) => item.id),
        [urgent.body.id, regular.body.id],
      );
      const work = await employee.agent.get(path + "/work");
      ok(work);
      assert.equal(work.body.items.length, 1);
      const [available] = work.body.items;
      assert.equal(available.service_name, openCatalog.name);
      assert.equal(available.selectable, true);
      const coworkerWork = await coworker.agent.get(path + "/work");
      ok(coworkerWork);
      assert.deepEqual(coworkerWork.body.items, []);
      const pending = await designated(coworker);
      ok(pending);
      assert.equal(pending.body.total, 1);
      const [task] = pending.body.items;
      assert.equal(task.assignee_id, coworkerId);
      assert.equal(task.status, "WAITING");
      const creatorAssignments = await designated(employee);
      ok(creatorAssignments);
      assert.equal(creatorAssignments.body.total, 0);
      const taskNotices = await coworker.agent.get("/api/notifications");
      ok(taskNotices);
      assert.equal(
        taskNotices.body.filter(
          (item: any) =>
            item.case_id === id && item.title === "Bạn có đầu việc mới",
        ).length,
        1,
      );
      ok(
        await write(coworker, "post", `/cases/${id}/work/claim`, {
          task_ids: [task.id],
          service_ids: [available.service_id],
        }),
        403,
      );
      ok(
        await write(coworker, "post", `/cases/${id}/work/claim`, {
          task_ids: [task.id],
        }),
      );
      const history = await coworker.agent.get(`/api/tasks/${task.id}/history`);
      ok(history);
      assert.deepEqual(
        history.body.map((item: any) => [item.new_status, item.actor_id]),
        [
          ["PROCESSING", coworkerId],
          ["WAITING", employeeId],
        ],
      );
      const claimed = await coworker.agent.get(path + "/work");
      ok(claimed);
      assert.deepEqual(claimed.body.items, []);
    },
  );
  await t.test(
    "employee edits a coordinator dossier and preserves accepted work",
    async () => {
      const coordinatorId = (await coordinator.agent.get("/api/auth/me")).body
        .user.id;
      const catalogs = await query(
        "SELECT id,name FROM service_catalog WHERE active ORDER BY name LIMIT 4",
      );
      assert.equal(catalogs.length, 4);
      const company = await write(coordinator, "post", "/customers", {
        kind: "BUSINESS",
        name: "Công ty đổi thông tin khi sửa hồ sơ",
      });
      ok(company, 201);
      const posted = await receiveCase(coordinator, {
        type_name: "Xác nhận công việc",
        owner_id: coordinatorId,
        customer: { name: "Khách kiểm thử chỉnh sửa", phone: "0917010444" },
        received_at: "2026-11-24",
        due_at: "2026-12-02",
        branch: "HCM",
        assignments: [
          { catalog_id: catalogs[0].id, assignee_id: null },
          { catalog_id: catalogs[1].id, assignee_id: coworkerId },
          { catalog_id: catalogs[2].id, assignee_id: null },
        ],
      });
      const caseId = posted.body.id;
      const path = `/cases/${caseId}`;
      const readIntake = async () => {
        const response = await employee.agent.get("/api" + path + "/intake");
        ok(response);
        return response.body;
      };
      const initial = await readIntake();
      const pending = initial.services.find(
        (service: any) => service.catalog_id === catalogs[1].id,
      );
      const remove = initial.services.find(
        (service: any) => service.catalog_id === catalogs[2].id,
      );
      const values = {
        due_at: posted.body.due_at,
        priority: posted.body.priority,
        type_name: "Xác nhận công việc",
      };
      const change = (
        service: any,
        assignee_id: string | null,
        deleting = false,
      ) => ({
        service_id: service.id,
        task_id: service.task_id,
        previous_assignee_id: service.assignee_id,
        assignee_id,
        remove: deleting,
      });
      ok(
        await write(employee, "patch", path, {
          ...values,
          branch: "HN",
          received_at: "2026-11-25",
          customer: {
            name: "Khách đã cập nhật",
            phone: "0917010445",
            email: "edit@example.test",
          },
          company_id: company.body.id,
          assignments: [
            { catalog_id: catalogs[3].id, assignee_id: coworkerId },
          ],
          service_changes: [
            change(pending, employeeId),
            change(remove, null, true),
          ],
        }),
      );
      const updated = await readIntake();
      assert.equal(updated.customer_name, "Khách đã cập nhật");
      assert.equal(updated.customer_phone, "0917010445");
      assert.equal(updated.customer_email, "edit@example.test");
      assert.equal(updated.company_id, company.body.id);
      assert.equal(updated.branch, "HN");
      assert.equal(updated.received_at, "2026-11-25");
      assert.equal(updated.services.length, 3);
      const reassigned = updated.services.find(
        (service: any) => service.id === pending.id,
      );
      assert.equal(reassigned.assignee_id, employeeId);
      assert.equal(reassigned.task_id, pending.task_id);
      assert(
        !updated.services.some((service: any) => service.id === remove.id),
      );

      const added = updated.services.find(
        (service: any) => service.catalog_id === catalogs[3].id,
      );
      ok(
        await write(employee, "patch", path, {
          ...values,
          service_changes: [change(added, null)],
        }),
      );
      const released = await readIntake();
      const open = released.services.find(
        (service: any) => service.id === added.id,
      );
      assert.equal(open.assignee_id, null);
      assert.equal(open.task_id, null);

      ok(
        await write(employee, "post", path + "/work/claim", {
          task_ids: [reassigned.task_id],
        }),
      );
      const started = await readIntake();
      const active = started.services.find(
        (service: any) => service.id === reassigned.id,
      );
      assert.equal(active.editable, true);
      assert.equal(active.releasable, false);
      ok(
        await write(employee, "patch", path, {
          ...values,
          branch: "HCM",
          service_changes: [change(active, null)],
        }),
        409,
      );
      assert.equal((await readIntake()).branch, "HN");
      const originalReport = await write(
        employee,
        "post",
        `/tasks/${active.task_id}/reports`,
        { content: "Đã xử lý một phần.", progress: 45, status: "PROCESSING" },
      );
      ok(originalReport, 201);
      ok(
        await write(employee, "post", `/tasks/${active.task_id}/issues`, {
          title: "Thiếu giấy tờ",
          description: "Đang chờ bổ sung giấy tờ.",
        }),
        201,
      );
      ok(
        await write(employee, "patch", path, {
          ...values,
          service_changes: [change(active, coworkerId)],
        }),
      );
      const continued = await coworker.agent
        .get("/api/tasks")
        .query({ case_id: caseId });
      ok(continued);
      const transferred = continued.body.items.find(
        (task: any) => task.id === active.task_id,
      );
      assert.equal(transferred.assignee_id, coworkerId);
      assert.equal(transferred.status, "PROCESSING");
      assert.equal(transferred.progress, 45);
      const reports = await coordinator.agent
        .get("/api/task-reports")
        .query({ task_id: active.task_id });
      ok(reports);
      assert.equal(reports.body.items[0].id, originalReport.body.id);
      assert.equal(reports.body.items[0].author_id, employeeId);
      ok(
        await write(employee, "post", `/tasks/${active.task_id}/reports`, {
          content: "Tiếp tục xử lý",
          progress: 50,
          status: "PROCESSING",
        }),
        404,
      );
      const claimed = await write(coworker, "post", path + "/work/claim", {
        service_ids: [open.id],
      });
      ok(claimed);
      ok(
        await write(
          coworker,
          "post",
          `/tasks/${claimed.body.task_ids[0]}/reports`,
          {
            content: "Đã hoàn thành dịch vụ.",
            progress: 100,
            status: "COMPLETED",
          },
        ),
        201,
      );
      const listed = await coworker.agent.get("/api/cases").query({
        view: "work",
        q: posted.body.code,
      });
      ok(listed);
      const progress = listed.body.items[0].service_progress;
      assert.deepEqual(
        new Map(
          progress.map((service: any) => [
            service.name,
            {
              status: service.status,
              selectable: service.selectable,
              accepted: service.accepted,
            },
          ]),
        ),
        new Map([
          [
            catalogs[0].name,
            { status: "INCOMPLETE", selectable: true, accepted: false },
          ],
          [
            catalogs[1].name,
            { status: "ISSUE", selectable: false, accepted: true },
          ],
          [
            catalogs[3].name,
            { status: "COMPLETED", selectable: false, accepted: false },
          ],
        ]),
      );
    },
  );
  await t.test(
    "employee and admin archive the same dossier and hide it from active lists",
    async () => {
      const adminId = (await coordinator.agent.get("/api/auth/me")).body.user
        .id;
      const services = await query(
        "SELECT id FROM service_catalog WHERE active ORDER BY id LIMIT 2",
      );
      const created = await receiveCase(root, {
        type_name: "Kiểm thử lưu trữ hồ sơ",
        owner_id: adminId,
        received_at: "2026-11-24",
        due_at: "2026-12-02",
        assignments: [
          { catalog_id: services[0].id, assignee_id: employeeId },
          { catalog_id: services[1].id, assignee_id: null },
        ],
      });
      ok(created, 201);
      const path = `/cases/${created.body.id}`;
      const taskList = () =>
        employee.agent.get("/api/tasks").query({ case_id: created.body.id });
      const before = await taskList();
      ok(before);
      const task = before.body.items[0];
      ok(
        await write(employee, "post", path + "/work/claim", {
          task_ids: [task.id],
        }),
      );
      const browse = () =>
        coworker.agent.get("/api/cases").query({
          view: "work",
          q: created.body.code,
        });
      const adminList = (status?: "ARCHIVED") =>
        coordinator.agent.get("/api/cases").query({
          view: "service-results",
          q: created.body.code,
          status,
        });
      assert.equal((await adminList()).body.total, 1);
      assert.equal((await browse()).body.items[0].can_archive, true);
      ok(await write(coworker, "post", path + "/archive", {}));
      ok(await write(coworker, "post", path + "/archive", {}));
      assert.equal((await browse()).body.total, 0);
      assert.equal((await taskList()).body.total, 0);
      const active = await adminList();
      ok(active);
      assert.equal(active.body.total, 0);
      const archiveList = await adminList("ARCHIVED");
      ok(archiveList);
      assert.equal(archiveList.body.items[0].id, created.body.id);
      const dashboardList = await employee.agent.get("/api/cases").query({
        q: created.body.code,
      });
      ok(dashboardList);
      assert.equal(dashboardList.body.total, 0);
      const archived = await coordinator.agent.get("/api" + path);
      ok(archived);
      assert.equal(archived.body.status, "ARCHIVED");
      assert.equal(archived.body.services.length, 2);
      assert.equal(archived.body.history[0].actor_id, coworkerId);
      assert.equal(
        archived.body.history.filter(
          (entry: any) => entry.new_status === "ARCHIVED",
        ).length,
        1,
      );
      ok(
        await write(coordinator, "post", path + "/status", {
          status: archived.body.history[0].old_status,
          reason: "Khôi phục từ lưu trữ",
        }),
      );
      assert.equal((await browse()).body.total, 1);
      const restoredTasks = await taskList();
      ok(restoredTasks);
      assert.equal(restoredTasks.body.items[0].id, task.id);
      assert.equal(restoredTasks.body.items[0].status, "PROCESSING");
      ok(await write(coordinator, "post", path + "/archive", {}));
      ok(await write(coordinator, "post", path + "/archive", {}));
      assert.equal((await adminList()).body.total, 0);
      assert.equal((await browse()).body.total, 0);
      ok(
        await write(coordinator, "post", path + "/status", {
          status: archived.body.history[0].old_status,
          reason: "Khôi phục từ lưu trữ",
        }),
      );
    },
  );
  await t.test(
    "employees record service outcomes without a separate claim",
    async () => {
      const catalogs = await query(
        "SELECT id FROM service_catalog WHERE active ORDER BY id LIMIT 2",
      );
      const { body: dossier } = await receiveCase(employee, {
        type_name: "Kiểm thử ghi kết quả dịch vụ",
        owner_id: employeeId,
        customer: { name: "Khách kiểm thử kết quả dịch vụ" },
        received_at: "2026-11-24",
        due_at: "2026-12-02",
        assignments: [
          { catalog_id: catalogs[0].id, assignee_id: null },
          { catalog_id: catalogs[1].id, assignee_id: employeeId },
        ],
      });
      const services = await query(
        "SELECT id,catalog_id FROM case_services WHERE case_id=$1",
        [dossier.id],
      );
      const resultPath = (catalogId: string) =>
        `/cases/${dossier.id}/services/${services.find((item) => item.catalog_id === catalogId)!.id}/result`;
      const completionPath = resultPath(catalogs[0].id);
      const issuePath = resultPath(catalogs[1].id);
      const paymentPath = `/cases/${dossier.id}/payment-code`;
      const paymentCode = "CK-843";
      ok(
        await write(employee, "patch", paymentPath, {
          payment_code: paymentCode,
          previous_payment_code: dossier.code,
        }),
      );
      ok(
        await write(employee, "patch", paymentPath, {
          payment_code: "CK-844",
          previous_payment_code: dossier.code,
        }),
        409,
      );
      const timeSlotPath = `/cases/${dossier.id}/time-slot`;
      const setTimeSlot = (time_slot: string, previous_time_slot: string | null) =>
        write(employee, "patch", timeSlotPath, { time_slot, previous_time_slot });
      ok(await setTimeSlot("AM", null));
      ok(await setTimeSlot("PM", null), 409);
      ok(await setTimeSlot("PM", "AM"));
      ok(await setTimeSlot("NIGHT", "PM"), 400);
      const completion = { outcome: "COMPLETED" };
      const coordinatorList = await coordinator.agent.get("/api/cases").query({
        view: "service-results",
        q: dossier.code,
      });
      ok(coordinatorList);
      assert(
        coordinatorList.body.items[0].service_progress.some(
          (item: any) => item.can_assign,
        ),
      );
      ok(await write(coworker, "post", issuePath, completion), 403);
      const submissions = await Promise.all([
        write(employee, "post", completionPath, completion),
        write(employee, "post", completionPath, completion),
      ]);
      submissions.forEach((response) => ok(response));
      ok(
        await write(employee, "post", issuePath, {
          outcome: "ISSUE",
          reason: " ",
        }),
        400,
      );
      const incident = { outcome: "ISSUE", reason: "Thiếu bản gốc." };
      ok(await write(employee, "post", issuePath, incident));
      ok(await write(employee, "post", issuePath, incident));
      ok(await write(employee, "post", issuePath, completion), 409);
      const listed = await employee.agent.get("/api/cases").query({
        view: "service-results",
        q: dossier.code,
      });
      ok(listed);
      assert.equal(listed.body.items[0].payment_code, paymentCode);
      assert.equal(listed.body.items[0].time_slot, "PM");
      assert.equal(listed.body.items[0].code, dossier.code);
      assert.deepEqual(
        listed.body.items[0].service_progress
          .map((item: any) => item.status)
          .sort(),
        ["COMPLETED", "ISSUE"],
      );
      const reports = await employee.agent
        .get("/api/task-reports")
        .query({ q: dossier.code });
      ok(reports);
      assert.equal(reports.body.total, 1);
      assert.equal(reports.body.items[0].progress, 100);
      const byPaymentCode = await employee.agent
        .get("/api/tasks")
        .query({ q: paymentCode });
      ok(byPaymentCode);
      assert.equal(byPaymentCode.body.total, 2);
      assert(
        byPaymentCode.body.items.every(
          (item: any) => item.payment_code === paymentCode,
        ),
      );
      const issues = await coordinator.agent
        .get("/api/task-issues")
        .query({ q: dossier.code });
      ok(issues);
      assert.equal(issues.body.total, 1);
      assert.equal(issues.body.items[0].description, incident.reason);
      const reopen = { outcome: "REOPEN" };
      assert(
        listed.body.items[0].service_progress.find(
          (item: any) => item.status === "COMPLETED",
        ).can_reopen,
      );
      ok(await write(coworker, "post", completionPath, reopen), 403);
      ok(await write(employee, "post", completionPath, reopen));
      ok(await write(employee, "post", completionPath, reopen));
      const reopened = await employee.agent.get("/api/cases").query({
        view: "service-results",
        q: dossier.code,
      });
      ok(reopened);
      assert.deepEqual(
        reopened.body.items[0].service_progress
          .map((item: any) => item.status)
          .sort(),
        ["INCOMPLETE", "ISSUE"],
      );
      const reopenedReports = await employee.agent
        .get("/api/task-reports")
        .query({ q: dossier.code });
      ok(reopenedReports);
      assert.deepEqual(
        reopenedReports.body.items.map((item: any) => [
          item.task_status,
          item.progress,
        ]),
        [
          ["PROCESSING", 0],
          ["COMPLETED", 100],
        ],
      );
      const issueId = issues.body.items[0].id;
      const withdrawal = { outcome: "WITHDRAW_ISSUE", issue_ids: [issueId] };
      const withIssue = reopened.body.items[0].service_progress.find(
        (item: any) => item.status === "ISSUE",
      );
      assert.deepEqual(withIssue.withdrawable_issue_ids, [issueId]);
      ok(await write(coworker, "post", issuePath, withdrawal), 403);
      ok(
        await write(coordinator, "post", `/task-issues/${issueId}/accept`, {}),
      );
      ok(await write(employee, "post", issuePath, withdrawal));
      ok(await write(employee, "post", issuePath, withdrawal));
      const withdrawn = await coordinator.agent.get(
        `/api/task-issues/${issueId}`,
      );
      ok(withdrawn);
      assert.equal(withdrawn.body.status, "RESOLVED");
      assert.equal(withdrawn.body.description, incident.reason);
      assert.equal(withdrawn.body.responses.length, 1);
      assert.equal(
        withdrawn.body.responses[0].message,
        "Nhân viên đã rút báo cáo sự cố.",
      );
      const cleared = await employee.agent.get("/api/cases").query({
        view: "service-results",
        q: dossier.code,
      });
      ok(cleared);
      assert(
        cleared.body.items[0].service_progress.every(
          (item: any) =>
            item.status === "INCOMPLETE" && !item.withdrawable_issue_ids.length,
        ),
      );
      ok(
        await write(employee, "post", issuePath, {
          ...incident,
          reason: "Sự cố mới.",
        }),
      );
      ok(await write(employee, "post", issuePath, withdrawal));
      const openIssues = await coordinator.agent
        .get("/api/task-issues")
        .query({ q: dossier.code, status: "OPEN" });
      ok(openIssues);
      assert.equal(openIssues.body.total, 1);
      assert.equal(openIssues.body.items[0].description, "Sự cố mới.");
    },
  );
  await t.test(
    "legacy pending work is published once and closed dossiers stay closed",
    async () => {
      const services = await query(
        "SELECT id FROM service_catalog WHERE active ORDER BY name LIMIT 2",
      );
      const plan = [
        { catalog_id: services[0].id, assignee_id: coworkerId },
        { catalog_id: services[1].id, assignee_id: null },
      ];
      const cases = await query(
        `INSERT INTO cases(code,owner_id,due_at,created_by,status,awaiting_approval,pending_assignments)
         VALUES('TEST-OLD-PENDING',$1,CURRENT_DATE,$1,'PROCESSING',true,$2),
               ('TEST-OLD-ARCHIVED',$1,CURRENT_DATE,$1,'ARCHIVED',true,$2)
         RETURNING id,status`,
        [employeeId, JSON.stringify(plan)],
      );
      const open = cases.find((dossier) => dossier.status === "PROCESSING")!;
      const archived = cases.find((dossier) => dossier.status === "ARCHIVED")!;
      const migration = await readFile(
        new URL("../migrations/025_release_pending_cases.sql", import.meta.url),
        "utf8",
      );
      await pool.query(migration);
      await pool.query(migration);

      const released = await coworker.agent.get("/api/cases/" + open.id);
      ok(released);
      assert.equal(released.body.tasks.length, 1);
      assert.equal(released.body.tasks[0].status, "WAITING");
      const available = await employee.agent.get(
        "/api/cases/" + open.id + "/work",
      );
      ok(available);
      assert.equal(available.body.items.length, 1);
      const kept = await coordinator.agent.get("/api/cases/" + archived.id);
      ok(kept);
      assert.equal(kept.body.status, "ARCHIVED");
      assert.deepEqual(kept.body.services, []);
    },
  );
  await t.test(
    "only the designated employee can decline with a reason, and Admin cấp 2 can offer the task again",
    async () => {
      const actor = (await coordinator.agent.get("/api/auth/me")).body.user;
      const { services } = (await coordinator.agent.get("/api/catalog")).body;
      const dossier = await receiveCase(coordinator, {
        type_name: "Hồ sơ kiểm tra từ chối đầu việc",
        owner_id: actor.id,
        received_at: "2026-11-25",
        due_at: "2026-12-01",
        assignments: [{ catalog_id: services[0].id, assignee_id: employeeId }],
      });
      const dossierId = dossier.body.id;
      const designated = (worker: any) =>
        worker.agent
          .get("/api/tasks")
          .query({ view: "designated", case_id: dossierId });
      const pending = await designated(employee);
      ok(pending);
      assert.equal(pending.body.total, 1);
      const task = pending.body.items[0];
      assert.equal(task.status, "WAITING");
      assert.equal((await designated(coworker)).body.total, 0);
      const decline = (worker: any, reason: string) =>
        write(worker, "post", `/tasks/${task.id}/decline`, { reason });
      const reason = "Đã có lịch nộp hồ sơ cùng ngày";
      ok(await decline(employee, "   "), 400);
      ok(await decline(coworker, reason), 404);
      ok(await decline(coordinator, reason), 403);
      const declined = await decline(employee, `  ${reason}  `);
      ok(declined);
      assert.equal(declined.body.status, "DECLINED");
      assert.equal(declined.body.decline_reason, reason);
      ok(
        await write(employee, "post", `/cases/${dossierId}/work/claim`, {
          task_ids: [task.id],
        }),
        409,
      );
      const saved = await designated(employee);
      ok(saved);
      assert.equal(saved.body.items[0].decline_reason, reason);
      const alerts = await coordinator.agent.get("/api/notifications");
      ok(alerts);
      assert.equal(
        alerts.body.filter(
          (item: any) =>
            item.case_id === dossierId && item.message.includes(reason),
        ).length,
        1,
      );
      const managed = await coordinator.agent.get(`/api/cases/${dossierId}`);
      ok(managed);
      assert.equal(managed.body.tasks[0].decline_reason, reason);
      const assigned = await write(coordinator, "patch", `/tasks/${task.id}`, {
        assignee_id: coworkerId,
      });
      ok(assigned);
      assert.equal(assigned.body.status, "WAITING");
      assert.equal(assigned.body.decline_reason, null);
      assert.equal((await designated(employee)).body.total, 0);
      assert.equal((await designated(coworker)).body.items[0].id, task.id);
      ok(
        await write(coworker, "post", `/cases/${dossierId}/work/claim`, {
          task_ids: [task.id],
        }),
      );
      assert.equal((await designated(coworker)).body.total, 0);
    },
  );
});
test.after(async () => {
  await pool.end();
  if (!/^kun_workflow_test_\d+$/.test(name)) throw new Error("Invalid test DB");
  await setup.query(`DROP DATABASE ${name} WITH (FORCE)`);
  await setup.end();
});
