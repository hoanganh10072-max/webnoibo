import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const access = JSON.parse(readFileSync(".runtime/demo-access.json", "utf8"));
test("coordinator adds a company from the company tab", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Tài khoản", { exact: true }).fill("admin2@kun.demo");
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill(access.passwords?.["admin2@kun.demo"] || access.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.waitForURL("**/dashboard");
  const company = {
    id: "d26accfa-9327-4cc9-9c26-6da8d9bce8c6",
    name: "Công ty kiểm thử đăng ký",
    code: "KH-TEST-COMPANY",
    kind: "BUSINESS",
    contact_name: "Người liên hệ",
    registered_branch: "HCM",
    case_count: 0,
  };
  let created = false;
  await page.route("**/api/customers?**", (route) => {
    const kind = new URL(route.request().url()).searchParams.get("kind");
    const items = created && kind === "BUSINESS" ? [company] : [];
    return route.fulfill({
      json: { items, total: items.length, page: 1, limit: 10 },
    });
  });
  await page.route("**/api/customers", (route) => {
    created = true;
    return route.fulfill({ status: 201, json: company });
  });
  await page.route(`**/api/customers/${company.id}?**`, (route) =>
    route.fulfill({
      json: { ...company, cases: [], contacts: [], members: [] },
    }),
  );
  await page.goto("/customers");
  const groups = page.getByRole("group", { name: "Nhóm khách hàng" });
  const add = page.getByRole("button", { name: "Thêm công ty", exact: true });
  await groups.getByRole("button", { name: "Khách hàng", exact: true }).click();
  await expect(add).toHaveCount(0);
  await groups.getByRole("button", { name: "Công ty", exact: true }).click();
  await add.click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Tên công ty").fill(company.name);
  await form.getByLabel("Người liên hệ").fill(company.contact_name);
  const create = page.waitForRequest(
    (r) => r.url().endsWith("/api/customers") && r.method() === "POST",
  );
  await form.getByRole("button", { name: "Lưu thay đổi", exact: true }).click();
  expect((await create).postDataJSON()).toMatchObject({
    kind: "BUSINESS",
    branch: "HCM",
    name: company.name,
    contact_name: company.contact_name,
  });
  await page.getByRole("button", { name: company.name, exact: true }).click();
  await expect(
    page.getByText("Công ty chưa có khách hàng", { exact: true }),
  ).toBeVisible();
});

test("employee can report a work issue and Admin cấp 2 can accept it and schedule recovery", async ({
  page,
  browser,
}) => {
  const login = async (target: typeof page, email: string) => {
    await target.goto("/login");
    await target.getByLabel("Tài khoản", { exact: true }).fill(email);
    await target
      .getByLabel("Mật khẩu", { exact: true })
      .fill(access.passwords?.[email] || access.password);
    await target
      .getByRole("button", { name: "Đăng nhập", exact: true })
      .click();
  };
  await login(page, "linh@kun.demo");
  await page.waitForURL("**/dashboard");
  await page.goto("/work-reports");
  await expect(
    page.getByRole("heading", { name: "Công việc đang thực hiện" }),
  ).toBeVisible();
  const issueButton = page
    .getByRole("button", { name: "Báo cáo sự cố", exact: true })
    .first();
  await issueButton.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Tiêu đề sự cố").fill("Yêu cầu hỗ trợ kiểm thử");
  await dialog.getByLabel("Mô tả sự cố").fill("Tài liệu bị mờ.");
  await dialog
    .getByLabel("Bạn cần Admin cấp 2 hỗ trợ gì?")
    .fill("Xin lại bản rõ hơn.");
  const issueId = "d2cc2036-bba7-414a-87d3-f71aa57f5514";
  await page.route("**/api/tasks/*/issues", (route) =>
    route.fulfill({ status: 201, json: { id: issueId } }),
  );
  const issueRequest = page.waitForRequest(
    (r) => r.url().endsWith("/issues") && r.method() === "POST",
  );
  await dialog
    .getByRole("button", { name: "Gửi báo cáo sự cố", exact: true })
    .click();
  expect((await issueRequest).postDataJSON()).toEqual({
    title: "Yêu cầu hỗ trợ kiểm thử",
    description: "Tài liệu bị mờ.",
    support_needed: "Xin lại bản rõ hơn.",
  });
  await expect(
    page.getByText("Đã gửi sự cố cho Admin cấp 2.", { exact: true }),
  ).toBeVisible();

  const coordinator = await browser.newPage({
    baseURL: "http://localhost:3000",
    viewport: page.viewportSize() ?? undefined,
  });
  try {
    await login(coordinator, "admin2@kun.demo");
    await expect(
      coordinator.getByRole("heading", { name: "Tổng quan quản lý" }),
    ).toBeVisible();
    await coordinator.goto("/task-issues");
    await expect(
      coordinator.getByRole("heading", { name: "Hỗ trợ nhân viên" }),
    ).toBeVisible();
    await expect(coordinator.getByLabel("Trạng thái hỗ trợ")).toBeVisible();
    let accepted = false;
    let recoveryDate: string | null = null;
    const issue = () => ({
      id: issueId,
      title: "Yêu cầu hỗ trợ kiểm thử",
      description: "Tài liệu bị mờ.",
      support_needed: "Xin lại bản rõ hơn.",
      status: accepted ? "IN_SUPPORT" : "OPEN",
      task_title: "Dịch thuật",
      case_code: "HS-001",
      case_id: null,
      author_name: "Linh",
      created_at: "2026-11-25T09:00:00Z",
      recovery_due_at: recoveryDate,
      responses: [],
    });
    await coordinator.route("**/api/notifications", (route) =>
      route.fulfill({
        json: [
          {
            id: "1923051d-c12a-4bcc-8fb9-a03f46ed92c8",
            task_issue_id: issueId,
            task_issue_status: accepted ? "IN_SUPPORT" : "OPEN",
            title: "Nhân viên báo trục trặc",
            message: "Yêu cầu hỗ trợ kiểm thử",
            created_at: "2026-11-25T09:00:00Z",
          },
        ],
      }),
    );
    await coordinator.route("**/api/task-issues/" + issueId, (route) =>
      route.fulfill({ json: issue() }),
    );
    await coordinator.route(`**/api/task-issues/${issueId}/accept`, (route) => {
      accepted = true;
      return route.fulfill({ json: { id: issueId, status: "IN_SUPPORT" } });
    });
    await coordinator.goto("/notifications");
    await coordinator.getByRole("button", { name: "Tiếp nhận sự cố" }).click();
    await expect(coordinator).toHaveURL(`/task-issues/${issueId}`);
    await coordinator
      .getByRole("button", { name: "Hẹn ngày khắc phục" })
      .click();
    const responseForm = coordinator.getByRole("dialog");
    const selectedDate = await responseForm
      .getByLabel("Ngày khắc phục")
      .inputValue();
    await responseForm.getByLabel("Hướng xử lý").fill("Xin lại bản rõ hơn.");
    await coordinator.route("**/api/task-issues/*/responses", (route) => {
      recoveryDate = route.request().postDataJSON().recovery_due_at;
      return route.fulfill({ status: 201, json: { ok: true } });
    });
    const resolution = coordinator.waitForRequest(
      (r) => r.url().endsWith("/responses") && r.method() === "POST",
    );
    await responseForm
      .getByRole("button", { name: "Gửi lịch hẹn cho nhân viên", exact: true })
      .click();
    expect((await resolution).postDataJSON()).toEqual({
      message: "Xin lại bản rõ hơn.",
      status: "IN_SUPPORT",
      recovery_due_at: selectedDate,
    });
    await page.route("**/api/task-issues/" + issueId, (route) =>
      route.fulfill({ json: issue() }),
    );
    await page.goto("/task-issues/" + issueId);
    await expect(
      page.getByText("Ngày hẹn khắc phục", { exact: true }),
    ).toBeVisible();
  } finally {
    await coordinator.close();
  }
});
test("administrators see dossier status and Admin cấp 2 uses the same case table on both pages", async ({
  page,
  browser,
}) => {
  const dossier = {
    id: "c3621a79-ea3b-463b-bbba-7c43b5cd9352",
    code: "HS-DANG-XU-LY",
    customer_name: "Hồ sơ kiểm thử trạng thái",
    type_name: "Du học",
    branch: "HCM",
    owner_name: "Nhân viên test",
    received_at: "2026-11-26",
    due_at: "2026-11-30",
    stage: "Tiếp nhận",
    priority: "NORMAL",
    status: "PROCESSING",
    service_progress: [
      {
        id: "d26accfa-932b-4c29-9c26-6da8d9bce8c6",
        name: "Dịch thuật",
        status: "INCOMPLETE",
        can_assign: true,
      },
    ],
    attachments: [],
    history: [],
    tasks: [],
    services: [],
  };
  const check = async (tab: typeof page, email: string) => {
    const coordinator = email === "admin2@kun.demo";
    await tab.goto("/login");
    await tab.getByLabel("Tài khoản", { exact: true }).fill(email);
    await tab
      .getByLabel("Mật khẩu", { exact: true })
      .fill(access.passwords?.[email] || access.password);
    await tab.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await tab.waitForURL("**/dashboard");
    await expect(
      tab.getByRole("heading", { name: "Tổng quan quản lý" }),
    ).toBeVisible();
    await expect(tab.locator('.sidebar nav a[href="/cases"]')).toHaveCount(0);
    await tab.route("**/api/cases?**", (route) =>
      route.fulfill({ json: { items: [dossier], total: 1 } }),
    );
    await tab.route("**/api/cases/" + dossier.id, (route) =>
      route.fulfill({ json: dossier }),
    );
    const row = tab.getByRole("row").filter({ hasText: dossier.code });
    for (const path of coordinator ? ["/dashboard", "/cases"] : ["/cases"]) {
      const listRequest = tab.waitForRequest(
        (request) => new URL(request.url()).pathname === "/api/cases",
      );
      await tab.goto(path);
      const query = new URL((await listRequest).url()).searchParams;
      await expect(row.getByText("Đang xử lý", { exact: true })).toBeVisible();
      if (coordinator) {
        expect(query.get("view")).toBe("service-results");
        await expect(tab.getByRole("columnheader")).toHaveText([
          "Tên công ty",
          "Khách hàng",
          "Loại hồ sơ",
          "Dịch vụ cần làm",
          "Loại tem",
          "Số lượng",
          "Ngày tiếp nhận",
          "Ngày nộp dự kiến",
          "Ngày trả dự kiến",
          "Mức độ ưu tiên",
          "Ghi chú",
          "Mã thanh toán",
          "Tổng tiền",
          "Thao tác",
        ]);
        await expect(
          row.getByRole("textbox", {
            name: `Mã thanh toán hồ sơ ${dossier.code}`,
          }),
        ).toHaveValue(dossier.code);
        await row.getByRole("button", { name: "Giao việc Dịch thuật" }).click();
        const assign = tab.getByRole("dialog", {
          name: "Giao việc Dịch thuật",
        });
        await expect(assign.getByLabel("Nhân viên")).toBeVisible();
        await assign.getByRole("button", { name: "Hủy", exact: true }).click();
      }
    }
    await row.getByRole("link", { name: dossier.customer_name }).click();
    await expect(tab.locator(".case-summary .badge")).toHaveText("Đang xử lý");
    await expect(
      tab.getByRole("button", { name: "Cập nhật trạng thái", exact: true }),
    ).toHaveCount(0);
  };
  const root = await browser.newPage({
    baseURL: "http://localhost:3000",
    viewport: page.viewportSize() ?? undefined,
  });
  try {
    await check(page, "admin2@kun.demo");
    await check(root, "admin@kun.demo");
  } finally {
    await root.close();
  }
});
test("admin case badges follow service completion in Overview and Work", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Tài khoản", { exact: true }).fill("admin2@kun.demo");
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill(access.passwords?.["admin2@kun.demo"] || access.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.waitForURL("**/dashboard");

  const rows = [
    { code: "HS-XONG", status: "PROCESSING", services: ["COMPLETED"] },
    {
      code: "HS-DANG-LAM",
      status: "PROCESSING",
      services: ["COMPLETED", "INCOMPLETE"],
    },
    {
      code: "HS-CO-SU-CO",
      status: "PROCESSING",
      services: ["COMPLETED", "ISSUE"],
    },
    { code: "HS-LUU-TRU", status: "ARCHIVED", services: ["COMPLETED"] },
    { code: "HS-KHONG-DICH-VU", status: "PROCESSING", services: [] },
  ];
  await page.route("**/api/cases?**", (route) =>
    route.fulfill({
      json: {
        page: 1,
        total: rows.length,
        items: rows.map(({ code, status, services }) => ({
          id: code,
          code,
          customer_name: `Khách ${code}`,
          priority: "NORMAL",
          fee: "0",
          status,
          service_progress: services.map((serviceStatus, index) => ({
            id: `${code}-${index}`,
            name: index ? "Công chứng" : "Hợp pháp hóa lãnh sự",
            status: serviceStatus,
          })),
        })),
      },
    }),
  );

  for (const path of ["/dashboard", "/tasks"]) {
    await page.goto(path);
    const badge = (code: string) =>
      page.getByRole("row").filter({ hasText: code }).locator(".badge");
    await expect(
      badge("HS-XONG").filter({ hasText: /^Hoàn thành$/ }),
    ).toBeVisible();
    for (const code of ["HS-DANG-LAM", "HS-CO-SU-CO", "HS-KHONG-DICH-VU"]) {
      await expect(
        badge(code).filter({ hasText: /^Đang xử lý$/ }),
      ).toBeVisible();
    }
    await expect(
      badge("HS-LUU-TRU").filter({ hasText: /^Đã lưu trữ$/ }),
    ).toBeVisible();
  }
});
test("coordinator selects jobs and assigns a different employee to each during intake", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Tài khoản", { exact: true }).fill("admin2@kun.demo");
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill(access.passwords?.["admin2@kun.demo"] || access.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  const company = {
    id: "d26accfa-9327-4cc9-9c26-6da8d9bce8c6",
    name: "Công ty Minh An",
    code: "KH-MINHAN",
  };
  await page.route("**/api/cases/intake-companies?**", (route) => {
    const query =
      new URL(route.request().url()).searchParams.get("q")?.toLowerCase() ?? "";
    return route.fulfill({
      json: {
        items: company.name.toLowerCase().includes(query) ? [company] : [],
      },
    });
  });
  await page
    .getByRole("button", { name: "Tiếp nhận hồ sơ", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  const catalog = await (await page.request.get("/api/catalog")).json();
  const deadline = dialog.getByLabel("Hạn hoàn thành", { exact: true });
  await expect(deadline).toHaveValue(/^\d{2}\/\d{2}\/\d{4}$/);
  const receivedAt = (await deadline.inputValue())
    .split("/")
    .reverse()
    .join("-");
  await expect(dialog.locator('input[type="date"]')).toHaveCount(2);
  await expect(
    dialog.getByLabel("Ngày nộp dự kiến", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByLabel(/^(Người phụ trách hồ sơ|Độ ưu tiên|Giai đoạn|Ghi chú)$/),
  ).toHaveCount(0);
  const services = catalog.services.filter((s: any) => s.active).slice(0, 2);
  expect(services).toHaveLength(2);
  await expect(dialog.getByLabel("Khách hàng", { exact: true })).toHaveCount(0);
  await dialog
    .getByLabel("Tên khách hàng", { exact: true })
    .fill("Trần Minh An");
  await dialog
    .getByLabel("Loại hồ sơ", { exact: true })
    .fill("Hồ sơ xác nhận thông tin");
  const companyInput = dialog.getByRole("combobox", {
    name: "Công ty",
    exact: true,
  });
  await companyInput.fill("Không trùng");
  await expect(dialog.getByText("Không tìm thấy công ty.")).toBeVisible();
  await companyInput.fill("Công ty Mi");
  await expect(
    dialog.getByRole("option", { name: `${company.name} ${company.code}` }),
  ).toBeVisible();
  await companyInput.press("ArrowDown");
  await companyInput.press("Enter");
  await expect(companyInput).toHaveValue(company.name);
  await expect(
    dialog.getByRole("listbox", { name: "Công ty gợi ý" }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Chọn ít nhất một công việc",
  );
  const expected = [];
  for (const [i, service] of services.entries()) {
    const employee = catalog.assignees[i];
    const assignee = dialog.getByLabel("Nhân viên phụ trách " + service.name, {
      exact: true,
    });
    await expect(assignee).toBeDisabled();
    await dialog
      .getByRole("checkbox", { name: service.name, exact: true })
      .check();
    await expect(assignee).toHaveValue("");
    await assignee.selectOption(employee.id);
    expected.push({ catalog_id: service.id, assignee_id: employee.id });
  }
  await page.route("**/api/cases", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 422,
          json: { error: "Đã kiểm tra dữ liệu phân công" },
        })
      : route.continue(),
  );
  const request = page.waitForRequest(
    (r) => r.url().endsWith("/api/cases") && r.method() === "POST",
  );
  await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
  const data = (await request).postDataJSON();
  expect(data).not.toHaveProperty("customer_id");
  expect(data).toMatchObject({
    customer: { name: "Trần Minh An" },
    type_name: "Hồ sơ xác nhận thông tin",
    company_id: company.id,
    received_at: receivedAt,
    due_at: receivedAt,
    assignments: expected,
  });
  await expect(dialog.getByRole("alert")).toContainText(
    "Đã kiểm tra dữ liệu phân công",
  );
});
test("secondary administrator manages employee forms without access to administrator or permission controls", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Tài khoản", { exact: true }).fill("admin2@kun.demo");
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill(access.passwords?.["admin2@kun.demo"] || access.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.locator("main h1")).toBeVisible();
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/employees$/);
  await expect(
    page.getByRole("link", { name: "Cấu hình", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.locator(".sidebar").getByText("HỆ THỐNG", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Vai trò & quyền", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Chính sách tài chính", exact: true }),
  ).toHaveCount(0);
  const usersResponse = await page.request.get("/api/admin/users");
  expect(usersResponse.status()).toBe(200);
  const users = await usersResponse.json();
  const root = users.find((u: any) => u.admin_level === 1),
    secondary = users.find((u: any) => u.admin_level === 2),
    employee = users.find((u: any) => u.admin_level === 0);
  expect(root).toBeTruthy();
  expect(secondary).toBeTruthy();
  const rootRow = page.locator("tbody tr").filter({ hasText: root.email });
  const secondaryRow = page
    .locator("tbody tr")
    .filter({ hasText: secondary.email });
  await expect(
    page.getByRole("heading", {
      name: "Quản lý tài khoản nhân viên",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.locator("tbody tr").filter({ hasText: employee.email }),
  ).toBeVisible();
  await expect(rootRow).toHaveCount(0);
  await expect(secondaryRow).toHaveCount(0);
  await expect(
    page.getByRole("columnheader", { name: /^(Vai trò|Chức vụ|Phòng ban)$/ }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Tạo tài khoản", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel(/^(Vai trò|Chức vụ|Phòng ban)$/)).toHaveCount(
    0,
  );
  const branch = dialog.getByRole("combobox", { name: "Chi nhánh" });
  await expect(branch).toHaveAttribute("required", "");
  await expect(branch.getByRole("option")).toHaveText([
    "Chọn chi nhánh",
    "Hồ Chí Minh",
    "Hà Nội",
  ]);
  await dialog.getByRole("button", { name: "Hủy", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Tìm theo tên, email hoặc mã nhân viên…" })
    .fill(employee.email);
  await expect(page.locator("main tbody tr")).toHaveCount(1);
  await page
    .locator("tbody tr")
    .filter({ hasText: employee.email })
    .getByRole("button")
    .click();
  await expect(dialog.getByLabel("Họ và tên", { exact: true })).toBeVisible();
  await expect(dialog.getByLabel(/^(Vai trò|Chức vụ|Phòng ban)$/)).toHaveCount(
    0,
  );
  await dialog.getByRole("button", { name: "Hủy", exact: true }).click();
  const me = await (await page.request.get("/api/auth/me")).json();
  const headers = {
    Origin: "http://localhost:3000",
    "X-CSRF-Token": me.user.csrfToken,
  };
  const promotion = await page.request.patch(
    "/api/admin/users/" + secondary.id,
    {
      headers,
      data: { name: secondary.name, active: true, role_ids: root.role_ids },
    },
  );
  expect(promotion.status()).toBe(403);
  const lockRoot = await page.request.patch("/api/admin/users/" + root.id, {
    headers,
    data: { name: root.name, active: false, role_ids: root.role_ids },
  });
  expect(lockRoot.status()).toBe(403);
  expect((await page.request.get("/api/admin/settings")).status()).toBe(403);
  expect((await page.request.get("/api/commission-rules")).status()).toBe(403);
  await page.goto("/cases");
  await expect(
    page.getByRole("button", { name: "Tiếp nhận hồ sơ", exact: true }),
  ).toBeVisible();
  await page.goto("/tasks");
  await expect(
    page.getByRole("link", { name: "Giao việc từ hồ sơ" }),
  ).toBeVisible();
  await page.goto("/work-reports");
  await expect(page).toHaveURL(/\/tasks$/);
  await expect(
    page.getByRole("heading", {
      name: "Tiến độ nhân viên hôm nay",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Báo cáo công việc", exact: true }),
  ).toHaveCount(0);
  await page.screenshot({
    path: test.info().outputPath("admin-level-2.png"),
    fullPage: true,
  });
});
test("root administrator has the role and policy controls and exactly one account at each admin level", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Tài khoản", { exact: true }).fill("admin@kun.demo");
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill(access.passwords?.["admin@kun.demo"] || access.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page.locator("main h1")).toBeVisible();
  await page.goto("/settings");
  await expect(
    page.getByRole("link", { name: "Cấu hình", exact: true }),
  ).toHaveAttribute("href", "/settings");
  await expect(
    page.getByRole("button", { name: "Vai trò & quyền", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Chính sách tài chính", exact: true }),
  ).toBeVisible();
  const users = await (await page.request.get("/api/admin/users")).json();
  expect(users.filter((u: any) => u.admin_level === 1)).toHaveLength(1);
  expect(users.filter((u: any) => u.admin_level === 2)).toHaveLength(1);
  const secondary = users.find((u: any) => u.admin_level === 2);
  await page
    .locator("tbody tr")
    .filter({ hasText: secondary.email })
    .getByRole("button")
    .click();
  await expect(
    page.getByRole("dialog").getByLabel("Vai trò", { exact: true }),
  ).toHaveValues(secondary.role_ids);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Hủy", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Vai trò & quyền", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Sửa quyền Admin cấp 2", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Sửa quyền Admin tổng", exact: true }),
  ).toHaveCount(0);
});
