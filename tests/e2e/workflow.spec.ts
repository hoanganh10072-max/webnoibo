import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
const credentials = JSON.parse(
  readFileSync(path.resolve(".runtime/demo-access.json"), "utf8"),
);
test("dashboard, create customer and case, service, task and finance in browser", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/login");
  await page.getByLabel("Tài khoản", { exact: true }).fill("admin@kun.demo");
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill(credentials.passwords?.["admin@kun.demo"] || credentials.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Tổng quan quản lý" }),
  ).toBeVisible();
  await expect(
    page.locator(".kpi-grid .kpi").first().locator("strong"),
  ).not.toHaveText("—");
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("dashboard.png"),
    fullPage: true,
  });
  if (testInfo.project.name === "mobile") {
    await page.getByRole("button", { name: "Mở menu" }).click();
    await expect(page.locator(".sidebar")).toHaveClass(/open/);
    await page.getByRole("link", { name: "Khách hàng", exact: true }).click();
  } else
    await page.getByRole("link", { name: "Khách hàng", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Khách hàng", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Thêm khách hàng", exact: true }),
  ).toHaveCount(0);
  const name = "QA Browser " + testInfo.project.name + " " + Date.now();
  const company = "Công ty " + name;
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Thêm công ty", exact: true }).click();
  await dialog.getByLabel("Tên công ty", { exact: true }).fill(company);
  await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(dialog).toHaveCount(0);
  await page.goto("/cases");
  await page
    .getByRole("button", { name: "Tiếp nhận hồ sơ", exact: true })
    .click();
  await dialog.getByLabel("Tên khách hàng", { exact: true }).fill(name);
  await dialog
    .getByRole("combobox", { name: "Công ty", exact: true })
    .fill(company);
  await dialog.getByRole("option", { name: new RegExp(company) }).click();
  await dialog.getByLabel("Loại hồ sơ").fill("Du học");
  await dialog.getByLabel("Hạn hoàn thành", { exact: true }).fill("2026-12-15");
  await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  const caseUrl = page.url();
  await expect(page.locator(".case-summary .badge")).toHaveText("Đang xử lý");
  await page.goto("/customers");
  const customerSearch = page.getByRole("textbox", {
    name: "Tìm theo tên, mã hoặc điện thoại…",
  });
  await customerSearch.fill(company);
  await page.getByRole("button", { name: company, exact: true }).click();
  await expect(dialog.getByRole("button", { name, exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
  await page
    .getByRole("group", { name: "Nhóm khách hàng", exact: true })
    .getByRole("button", { name: "Khách hàng", exact: true })
    .click();
  await customerSearch.fill(name);
  await expect(
    page.getByRole("button", { name: "Sửa " + name, exact: true }),
  ).toBeVisible();
  await page.goto(caseUrl);
  await page.getByRole("button", { name: "Thêm dịch vụ", exact: true }).click();
  await dialog
    .getByLabel("Dịch vụ", { exact: true })
    .selectOption({ label: "Dịch thuật" });
  await dialog.getByLabel("Phí dịch vụ (VND)").fill("1000000");
  await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator(".service-panel h2")).toHaveText("Dịch thuật");
  await page
    .getByRole("button", { name: "Thêm đầu việc", exact: true })
    .click();
  await dialog.getByLabel("Tên đầu việc").fill("Kiểm thử trình duyệt");
  await dialog
    .getByLabel("Người thực hiện")
    .selectOption({ label: "Nguyễn Thu Linh" });
  await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "Kiểm thử trình duyệt", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cập nhật", exact: true }).click();
  await dialog
    .getByLabel("Trạng thái", { exact: true })
    .selectOption("COMPLETED");
  await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page.locator("tbody").getByText("Hoàn thành", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Tài chính & chi phí", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Ghi nhận thu tiền", exact: true })
    .click();
  await dialog
    .getByLabel("Mã giao dịch / Tham chiếu duy nhất")
    .fill("BROWSER-" + Date.now());
  await dialog
    .getByRole("spinbutton", { name: "Số tiền phân bổ Dịch thuật" })
    .fill("300000");
  await dialog.getByRole("button", { name: "Xác nhận ghi nhận" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page.locator(".metrics-strip").getByText(/300.000/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Tài liệu (0)", exact: true }).click();
  await page.getByRole("button", { name: "Tải tài liệu lên" }).click();
  await dialog.locator("input[type=file]").setInputFiles({
    name: "browser.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\nBrowser test"),
  });
  await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText("browser.pdf", { exact: true })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("case-detail.png"),
    fullPage: true,
  });
  await page.goto("/revenue");
  await expect(
    page.getByRole("heading", { name: "Thống kê doanh số" }),
  ).toBeVisible();
  await expect(page.locator(".finance-kpi").first()).toBeVisible();
  await expect
    .poll(async () => {
      const box = await page
        .locator(".recharts-bar-rectangle path")
        .first()
        .boundingBox();
      return box?.height || 0;
    })
    .toBeGreaterThan(0);
  await page.screenshot({
    path: testInfo.outputPath("revenue.png"),
    fullPage: true,
  });
  for (const route of [
    "/tasks",
    "/employees",
    "/commissions",
    "/settings",
    "/audit",
    "/notifications",
    "/account",
  ]) {
    await page.goto(route);
    await expect(page.locator("main h1")).toBeVisible();
    await expect(page.locator("main .error-box")).toHaveCount(0);
  }
  await page.goto("/settings");
  for (const tab of [
    "Vai trò & quyền",
    "Danh mục",
    "Quy tắc hoa hồng",
    "Chính sách tài chính",
  ]) {
    await page.getByRole("button", { name: tab, exact: true }).click();
    await expect(page.locator("main .error-box")).toHaveCount(0);
  }
  expect(errors).toEqual([]);
  // Responsive screens must scroll inside tables rather than overflowing the page.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  expect(overflow).toBe(false);
});
test("scoped employee cannot navigate to financial data or admin API", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Tài khoản", { exact: true }).fill("linh@kun.demo");
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill(credentials.passwords?.["linh@kun.demo"] || credentials.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Tổng quan", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Công việc của tôi", exact: true }),
  ).toHaveCount(0);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.locator(".sidebar nav .nav-item")).toHaveText([
    "Tổng quan",
    "Khách hàng",
    "Hồ sơ",
    "Báo cáo công việc",
    "Việc sự cố",
  ]);
  await expect(
    page.getByRole("link", { name: "Doanh số & báo cáo", exact: true }),
  ).toHaveCount(0);
  const response = await page.request.get("/api/admin/users");
  expect(response.status()).toBe(403);
  const f = await page.request.get(
    "/api/reports?from=2026-11-01&to=2026-11-30",
  );
  expect(f.status()).toBe(403);
  await expect(
    page.getByRole("link", { name: "Giao việc từ hồ sơ" }),
  ).toHaveCount(0);
  const me = await (await page.request.get("/api/auth/me")).json();
  const jobs = await (await page.request.get("/api/tasks")).json();
  expect(jobs.items.every((job: any) => job.assignee_id === me.user.id)).toBe(
    true,
  );
  const workShortcut = page.getByRole("link", {
    name: "Xem việc được giao",
    exact: true,
  });
  if (await workShortcut.isVisible()) {
    await workShortcut.click();
  } else {
    await page.getByRole("button", { name: "Mở menu", exact: true }).click();
    await page
      .getByRole("link", { name: "Báo cáo công việc", exact: true })
      .click();
  }
  await expect(page).toHaveURL(/\/work-reports$/);
  const reportButton = page
    .getByRole("button", { name: "Hoàn thành", exact: true })
    .first();
  if (jobs.items.some((job: any) => job.status === "PROCESSING")) {
    await reportButton.click();
    await expect(
      page.getByRole("dialog").getByLabel("Kết quả và nội dung thực hiện"),
    ).toBeVisible();
    await expect(
      page.getByRole("dialog").getByLabel("Đính kèm kết quả mới"),
    ).toBeVisible();
    await page.getByRole("button", { name: "Hủy", exact: true }).click();
  }
  await page.goto("/tasks");
  await expect(page).toHaveURL(/\/work-reports$/);
  await expect(
    page.getByRole("heading", { name: "Công việc đang thực hiện" }),
  ).toBeVisible();
  await page.goto("/task-issues");
  await expect(page.getByRole("heading", { name: "Việc sự cố" })).toBeVisible();
  await page.goto("/work-reports");
  await expect(
    page.getByRole("heading", { name: "Báo cáo công việc", exact: true }),
  ).toBeVisible();
  const menuToggle = page.getByRole("button", { name: "Mở menu", exact: true });
  if (await menuToggle.isVisible()) await menuToggle.click();
  const companyList = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === "/api/customers" &&
      url.searchParams.get("kind") === "BUSINESS"
    );
  });
  await page.getByRole("link", { name: "Khách hàng", exact: true }).click();
  await expect(page).toHaveURL(/\/customers$/);
  await expect(
    page.getByRole("heading", { name: "Khách hàng", exact: true }),
  ).toBeVisible();
  expect((await companyList).status()).toBe(200);
  await expect(
    page.getByRole("group", { name: "Nhóm khách hàng", exact: true }),
  ).toHaveCount(0);
  const company = {
    id: "9041c861-49e2-4fb1-9d7d-f238d987d28b",
    name: "Công ty kiểm thử nhân viên",
    code: "KH-TEST",
    kind: "BUSINESS",
    case_count: 0,
    created_by_me: true,
  };
  let created = false;
  let archived = false;
  await page.route("**/api/customers?**", (route) =>
    created
      ? route.fulfill({
          json: { items: archived ? [] : [company], total: archived ? 0 : 1 },
        })
      : route.fallback(),
  );
  await page.route("**/api/customers", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    expect(route.request().postDataJSON()).toMatchObject({
      name: company.name,
      kind: "BUSINESS",
      branch: "HN",
    });
    created = true;
    return route.fulfill({ status: 201, json: company });
  });
  await page.getByRole("button", { name: "Tạo công ty", exact: true }).click();
  const companyForm = page.getByRole("dialog", { name: "Tạo công ty" });
  await companyForm
    .getByLabel("Tên công ty", { exact: true })
    .fill(company.name);
  await companyForm.getByLabel("Chi nhánh", { exact: true }).selectOption("HN");
  await companyForm
    .getByRole("button", { name: "Lưu thay đổi", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: company.name, exact: true }),
  ).toBeVisible();
  const updatedName = "Công ty nhân viên đã sửa";
  await page.route(`**/api/customers/${company.id}`, (route) => {
    expect(route.request().method()).toBe("PATCH");
    expect(route.request().postDataJSON()).toMatchObject({
      name: updatedName,
      kind: "BUSINESS",
    });
    company.name = updatedName;
    return route.fulfill({ json: company });
  });
  await page
    .getByRole("button", { name: `Sửa ${company.name}`, exact: true })
    .click();
  const editForm = page.getByRole("dialog", { name: "Sửa công ty" });
  const name = editForm.getByLabel("Tên công ty", { exact: true });
  await expect(name).toHaveValue(company.name);
  await name.fill(updatedName);
  await editForm
    .getByRole("button", { name: "Lưu thay đổi", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: updatedName, exact: true }),
  ).toBeVisible();
  await page.route(`**/api/customers/${company.id}/archive`, (route) => {
    expect(route.request().method()).toBe("POST");
    archived = true;
    return route.fulfill({ json: { ok: true } });
  });
  const archive = page.getByRole("button", {
    name: `Xóa ${updatedName}`,
    exact: true,
  });
  const confirm = page.getByRole("dialog", { name: "Xóa công ty" });
  await archive.click();
  await expect(confirm.getByText(updatedName, { exact: true })).toBeVisible();
  await confirm.getByRole("button", { name: "Hủy", exact: true }).click();
  await expect(archive).toBeVisible();
  expect(archived).toBe(false);
  await archive.click();
  await confirm
    .getByRole("button", { name: "Xóa công ty", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: updatedName, exact: true }),
  ).toHaveCount(0);
  expect(archived).toBe(true);
});

test("employee creates a dossier with notes and uploads a document", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Tài khoản", { exact: true }).fill("linh@kun.demo");
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill(credentials.passwords?.["linh@kun.demo"] || credentials.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.waitForURL("**/dashboard");
  const { user } = await (await page.request.get("/api/auth/me")).json();
  const id = "d7f35044-4356-401c-b691-52afd3e180ee";
  const company = {
    id: "d26accfa-9327-4cc9-9c26-6da8d9bce8c6",
    name: "Công ty Test KUN",
    code: "KH-00015",
  };
  const dossier = {
    id,
    code: "HS-TEST-INTAKE",
    customer_name: "Khách hàng kiểm thử tải hồ sơ",
    type_name: "Du học",
    branch: "HN",
    created_by: user.id,
    owner_name: user.name,
    received_at: "2026-11-26",
    due_at: "2026-11-30",
    quantity: "3 bộ",
    total_price: "2450000",
    stamp_type: "APOSTILLE",
    notes: "Kiểm tra thông tin hộ chiếu.\nKhách nhận bản giấy tại văn phòng.",
    submission_due_at: "2026-11-29",
    stage: "Tiếp nhận",
    status: "PROCESSING",
    priority: "FAST",
    tasks: [],
    services: [],
    history: [],
  };
  const document = {
    id: "ef00c973-5214-45bc-985d-10d6f2ebd16b",
    document_key: "3fc1a70c-1c18-4427-a275-b97d7685ecce",
    name: "ho-so-goc.pdf",
    category: "Giấy tờ hồ sơ",
    uploaded_by: user.id,
    version: 1,
    size: 20,
    status: "RECEIVED",
    created_at: "2026-11-26",
  };
  let uploaded = false;
  await page.route("**/api/cases/intake-companies?**", (route) =>
    route.fulfill({ json: { items: [company] } }),
  );
  await page.route("**/api/cases", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 201, json: { id } })
      : route.continue(),
  );
  await page.route(`**/api/cases/${id}`, (route) =>
    route.fulfill({
      json: { ...dossier, attachments: uploaded ? [document] : [] },
    }),
  );
  await page.route("**/api/cases?**", (route) =>
    new URL(route.request().url()).searchParams.get("view") ===
    "service-results"
      ? route.fulfill({
          json: {
            items: [
              {
                ...dossier,
                id: "5763242e-05e2-4749-83fd-c59cf3496af4",
                code: "HS-TEST-URGENT",
                priority: "HIGH",
              },
              {
                ...dossier,
                id: "975ae595-5622-44b9-8928-6cd2777d321d",
                code: "HS-TEST-FAST",
              },
              {
                ...dossier,
                id: "c1d15c05-5351-4f40-bfe8-327cd6e15c09",
                code: "HS-TEST-NORMAL",
                priority: "NORMAL",
              },
            ],
            total: 3,
          },
        })
      : route.continue(),
  );
  await page.route("**/api/files", (route) => {
    uploaded = true;
    return route.fulfill({ status: 201, json: document });
  });
  await page.goto("/cases");
  await page
    .getByRole("button", { name: "Tải hồ sơ lên", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Tên khách hàng").fill(dossier.customer_name);
  await dialog.getByLabel("Loại hồ sơ").fill(dossier.type_name);
  const companyInput = dialog.getByRole("combobox", {
    name: "Công ty",
    exact: true,
  });
  await companyInput.fill("Công ty");
  await dialog
    .getByRole("option", { name: `${company.name} ${company.code}` })
    .click();
  await expect(companyInput).toHaveValue(company.name);
  await dialog.getByLabel("Chi nhánh").selectOption("HN");
  await dialog.getByLabel("Ngày tiếp nhận", { exact: true }).fill("26/11/2026");
  await dialog
    .getByLabel("Ngày trả dự kiến", { exact: true })
    .fill("31/11/2026");
  await dialog.getByRole("button", { name: "Tạo hồ sơ", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("DD/MM/YYYY");
  await dialog
    .getByLabel("Ngày trả dự kiến", { exact: true })
    .fill("20/11/2026");
  await dialog.getByRole("button", { name: "Tạo hồ sơ", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Ngày trả dự kiến không được trước ngày tiếp nhận",
  );
  const expectedReturn = dialog.getByLabel("Ngày trả dự kiến", { exact: true });
  const expectedSubmission = dialog.getByLabel("Ngày nộp dự kiến", {
    exact: true,
  });
  await expectedReturn.fill("30/11/2026");
  await dialog.getByLabel("Số lượng", { exact: true }).fill(dossier.quantity);
  await dialog
    .getByLabel("Chọn ngày nộp dự kiến trên lịch", { exact: true })
    .fill(dossier.submission_due_at);
  await expect(expectedSubmission).toHaveValue("29/11/2026");
  await dialog.getByLabel("Tổng giá (VND)", { exact: true }).fill("2.450.000");
  const returnBox = await expectedReturn.boundingBox();
  const submissionBox = await expectedSubmission.boundingBox();
  expect(returnBox).not.toBeNull();
  expect(submissionBox).not.toBeNull();
  if ((page.viewportSize()?.width ?? 0) > 760) {
    expect(submissionBox!.y).toBeCloseTo(returnBox!.y, 0);
    expect(submissionBox!.x).toBeGreaterThan(returnBox!.x);
  } else {
    expect(submissionBox!.y).toBeGreaterThan(returnBox!.y);
  }
  const serviceGroup = dialog.getByRole("group", { name: "Dịch vụ cần làm" });
  await expect(serviceGroup.getByRole("checkbox")).toHaveCount(4);
  await expect(
    serviceGroup.getByRole("checkbox", {
      name: "Hợp pháp hóa đại sứ quán",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    serviceGroup.getByRole("combobox", { includeHidden: true }),
  ).toHaveCount(4);
  const catalog = await (await page.request.get("/api/catalog")).json();
  const translation = catalog.services.find(
    (item: { name: string; active: boolean }) =>
      item.name === "Dịch thuật" && item.active,
  );
  const coworker = catalog.assignees.find(
    (person: { id: string }) => person.id !== user.id,
  );
  expect(coworker).toBeDefined();
  const translationAssignee = serviceGroup.getByRole("combobox", {
    name: "Nhân viên phụ trách Dịch thuật",
    exact: true,
    includeHidden: true,
  });
  const translationCheckbox = serviceGroup.getByRole("checkbox", {
    name: "Dịch thuật",
    exact: true,
  });
  await expect(translationAssignee).toBeDisabled();
  await expect(translationAssignee.locator("option:checked")).toHaveText(
    "Chọn nhân viên phụ trách",
  );
  await translationCheckbox.check();
  await expect(translationAssignee).toBeVisible();
  await expect(translationAssignee).toBeEnabled();
  await translationAssignee.selectOption(coworker.id);
  await expect(translationAssignee).toHaveValue(coworker.id);
  const priority = dialog.getByLabel("Mức ưu tiên");
  await expect(priority).toHaveValue("NORMAL");
  await expect(priority.getByRole("option")).toHaveText([
    "Chọn mức ưu tiên",
    "Gấp",
    "Nhanh",
    "Thường",
  ]);
  await priority.selectOption({ label: "Nhanh" });
  const stamp = dialog.getByLabel("Loại tem", { exact: true });
  await expect(stamp.getByRole("option")).toHaveText([
    "Chọn loại tem",
    "Thường",
    "APOSTILLE",
  ]);
  await stamp.selectOption(dossier.stamp_type);
  const notes = dialog.getByRole("textbox", { name: "Ghi chú", exact: true });
  await expect(notes).not.toHaveAttribute("required", "");
  await notes.fill(dossier.notes);
  const create = page.waitForRequest(
    (r) => r.url().endsWith("/api/cases") && r.method() === "POST",
  );
  await dialog.getByRole("button", { name: "Tạo hồ sơ", exact: true }).click();
  expect((await create).postDataJSON()).toMatchObject({
    branch: "HN",
    company_id: company.id,
    owner_id: user.id,
    assignments: [{ catalog_id: translation.id, assignee_id: coworker.id }],
    received_at: dossier.received_at,
    due_at: dossier.due_at,
    quantity: dossier.quantity,
    total_price: dossier.total_price,
    stamp_type: dossier.stamp_type,
    notes: dossier.notes,
    submission_due_at: dossier.submission_due_at,
    priority: "FAST",
    customer: { name: dossier.customer_name },
  });
  await expect(page).toHaveURL(`/cases/${id}?tab=documents`);
  await expect(page.getByText(dossier.quantity, { exact: true })).toBeVisible();
  await expect(page.getByText(/2\.450\.000\s*₫/)).toBeVisible();
  await expect(page.getByText("APOSTILLE", { exact: true })).toBeVisible();
  await expect(page.locator(".case-notes p")).toHaveText(dossier.notes);
  await expect(page.getByText("29/11/2026", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Tải tài liệu lên", exact: true })
    .click();
  await dialog.getByLabel("Tệp PDF / PNG / JPEG").setInputFiles({
    name: document.name,
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\nTest intake"),
  });
  await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(page.getByText(document.name, { exact: true })).toBeVisible();
  await page.goto("/cases");
  await expect(
    page.getByRole("group", { name: "Danh sách hồ sơ", exact: true }),
  ).toHaveCount(0);
  for (const [code, label, badgeColor, rowColor] of [
    ["HS-TEST-URGENT", "Gấp", "rgb(180, 35, 24)", "rgb(251, 224, 221)"],
    ["HS-TEST-FAST", "Nhanh", "rgb(242, 184, 37)", "rgb(255, 235, 186)"],
    ["HS-TEST-NORMAL", "Thường", "rgb(23, 114, 69)", "rgb(221, 240, 225)"],
  ]) {
    const row = page.getByRole("row").filter({ hasText: code });
    await expect(row).toHaveCSS("background-color", rowColor);
    await expect(row.getByText(label, { exact: true })).toHaveCSS(
      "background-color",
      badgeColor,
    );
  }
  await expect(
    page.getByRole("button", { name: "Xóa hồ sơ HS-TEST-FAST", exact: true }),
  ).toBeVisible();
});

test("employee records service results directly in the dossier table", async ({
  page,
}) => {
  const caseId = "23684f2b-6053-4ef6-a523-89ca66f6087b";
  const serviceId = "b730bdc6-43ec-4017-a47e-83a059749ffa";
  const taskId = "a17af045-b749-4291-84c0-126fa7feb04d";
  await page.goto("/login");
  await page.getByLabel("Tài khoản", { exact: true }).fill("linh@kun.demo");
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill(credentials.passwords?.["linh@kun.demo"] || credentials.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.waitForURL("**/dashboard");
  const { user } = await (await page.request.get("/api/auth/me")).json();
  const issueId = "4f2076fc-54f9-4e68-b88b-aff5dfb5e2e9";
  const dossier = {
    id: caseId,
    code: "HS-KIEMTRA",
    payment_code: null as string | null,
    fee: "1350000",
    own_intake: true,
    can_archive: false,
    customer_name: "Khách kiểm thử nhận việc",
    company_name: "Công ty kiểm thử nhận việc",
    type_name: "Dịch thuật",
    branch: "HN",
    customer_phone: "0901234567",
    customer_email: "khach@example.test",
    quantity: "2 bộ",
    received_at: "2026-11-25",
    due_at: "2026-12-01",
    submission_due_at: "2026-11-30",
    priority: "HIGH",
    stamp_type: "APOSTILLE",
    notes: "Khách nhận bản giấy",
    services: "Dịch thuật",
    service_progress: [
      {
        id: "done",
        name: "Công chứng",
        status: "COMPLETED",
        can_report: false,
        can_reopen: false,
        accepted: false,
      },
      {
        id: "submission",
        name: "Nộp hồ sơ",
        status: "INCOMPLETE",
        can_report: false,
        can_reopen: false,
        accepted: false,
      },
      {
        id: "embassy",
        name: "Xin dấu đại sứ quán",
        status: "INCOMPLETE",
        can_report: true,
        can_reopen: false,
        accepted: false,
      },
      {
        id: "issue",
        name: "Hợp pháp hóa lãnh sự",
        status: "ISSUE",
        can_report: false,
        can_reopen: false,
        accepted: true,
      },
      {
        id: serviceId,
        name: "Dịch thuật",
        status: "INCOMPLETE",
        can_report: true,
        can_reopen: false,
        accepted: false,
      },
    ].map((item) => ({ ...item, withdrawable_issue_ids: [] as string[] })),
    status: "PROCESSING",
    stage: "Tiếp nhận",
    owner_name: "Admin cấp 2",
    total_tasks: 0,
    done_tasks: 0,
  };
  let archived = false;
  const secondDossier = {
    ...dossier,
    code: "HS-TOI-TAI",
    id: "5e2d64b2-4c83-47f0-9caa-f67b37b950a9",
    own_intake: true,
    can_archive: true,
    notes: null,
  };
  const { services, assignees } = await (
    await page.request.get("/api/catalog")
  ).json();
  const translation = services.find(
    (service: any) => service.active && service.name === "Dịch thuật",
  );
  const firstAssignee = assignees.find((person: any) => person.id !== user.id);
  const company = {
    id: "4fbd9a07-796e-424f-83c6-72cf2228ab75",
    name: "Công ty chỉnh sửa",
    code: "KH-SUA",
  };
  const savedServices = [
    {
      id: serviceId,
      catalog_id: translation.id,
      name: translation.name,
      assignee_id: firstAssignee.id,
      assignee_name: firstAssignee.name,
      task_id: taskId,
      task_status: "PROCESSING",
      editable: true,
      releasable: false,
      removable: true,
    },
  ];
  await page.route("**/api/cases/intake-companies?**", (route) =>
    route.fulfill({ json: { items: [company] } }),
  );
  await page.route("**/api/cases?**", (route) =>
    new URL(route.request().url()).searchParams.get("view") ===
    "service-results"
      ? route.fulfill({
          json: {
            items: [dossier, ...(archived ? [] : [secondDossier])],
            total: archived ? 1 : 2,
          },
        })
      : route.continue(),
  );
  await page.route(`**/api/cases/${caseId}`, (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    const update = route.request().postDataJSON();
    dossier.notes = update.notes;
    return route.fulfill({ json: dossier });
  });
  await page.route(`**/api/cases/${caseId}/intake`, (route) =>
    route.fulfill({ json: { ...dossier, services: savedServices } }),
  );
  await page.route(`**/api/cases/${secondDossier.id}/intake`, (route) =>
    route.fulfill({
      json: { ...secondDossier, services: savedServices },
    }),
  );
  await page.route(`**/api/cases/${secondDossier.id}/notes`, (route) => {
    expect(route.request().method()).toBe("PATCH");
    const { notes, previous_notes } = route.request().postDataJSON();
    expect(previous_notes).toBe(secondDossier.notes ?? "");
    secondDossier.notes = notes;
    return route.fulfill({ json: { notes } });
  });
  await page.route(`**/api/cases/${secondDossier.id}`, (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    secondDossier.quantity = route.request().postDataJSON().quantity;
    return route.fulfill({ json: { id: secondDossier.id } });
  });
  await page.route(`**/api/cases/${secondDossier.id}/archive`, (route) => {
    archived = true;
    return route.fulfill({ json: { ok: true } });
  });
  await page.route(`**/api/cases/${caseId}/work`, (route) =>
    route.fulfill({
      json: {
        ...dossier,
        has_assignment: false,
        items: [
          {
            service_id: serviceId,
            service_name: "Dịch thuật",
            due_at: dossier.due_at,
            selectable: true,
          },
        ],
      },
    }),
  );
  await page.route(`**/api/cases/${caseId}/work/claim`, (route) =>
    route.fulfill({ json: { task_ids: [taskId] } }),
  );
  await page.route(`**/api/cases/${caseId}/services/*/result`, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    const service = dossier.service_progress.find((item) => item.id === id)!;
    const payload = route.request().postDataJSON();
    if (id === serviceId) {
      const wasCompleted = service.status === "COMPLETED";
      expect(payload).toEqual({
        outcome: wasCompleted ? "REOPEN" : "COMPLETED",
      });
      service.status = wasCompleted ? "INCOMPLETE" : "COMPLETED";
      service.can_reopen = !wasCompleted;
    } else if (service.status === "ISSUE") {
      expect(payload).toEqual({
        outcome: "WITHDRAW_ISSUE",
        issue_ids: [issueId],
      });
      service.status = "INCOMPLETE";
      service.withdrawable_issue_ids = [];
    } else {
      expect(payload).toEqual({ outcome: "ISSUE", reason: "Thiếu bản gốc." });
      service.status = "ISSUE";
      service.withdrawable_issue_ids = [issueId];
    }
    return route.fulfill({ json: { ok: true } });
  });
  await page.route(`**/api/cases/${caseId}/payment-code`, (route) => {
    expect(route.request().method()).toBe("PATCH");
    const { payment_code, previous_payment_code } = route
      .request()
      .postDataJSON();
    expect(previous_payment_code).toBe(dossier.payment_code ?? dossier.code);
    dossier.payment_code = payment_code;
    return route.fulfill({ json: { payment_code } });
  });
  await page.goto("/cases");
  await expect(page.getByRole("columnheader")).toHaveText([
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
  const row = page.getByRole("row").filter({ hasText: dossier.code });
  const serviceLabels = [
    "Dịch thuật",
    "Công chứng",
    "Hợp pháp hóa lãnh sự",
    "Xin dấu đại sứ quán",
    "Nộp hồ sơ",
  ];
  await expect(
    row.locator("td:not(.case-table-notes, .case-payment-code)"),
  ).toHaveText([
    dossier.company_name,
    dossier.customer_name + dossier.code,
    dossier.type_name,
    serviceLabels.join(""),
    "APOSTILLE",
    dossier.quantity,
    "25/11/2026",
    "30/11/2026",
    "01/12/2026",
    "Gấp",
    /1\.350\.000\s*₫/,
    "Chỉnh sửaXóa hồ sơ",
  ]);
  const paymentInput = row.getByRole("textbox", {
    name: `Mã thanh toán hồ sơ ${dossier.code}`,
  });
  await expect(paymentInput).toHaveValue(dossier.code);
  await paymentInput.fill("CK-843");
  await row.getByRole("button", { name: "Lưu mã thanh toán" }).click();
  await expect(row.getByRole("status")).toHaveText("Đã lưu");
  await page.reload();
  await expect(paymentInput).toHaveValue("CK-843");
  const serviceLines = row.locator(".case-service-item");
  await expect(serviceLines).toHaveText(serviceLabels);
  const pendingCircle = serviceLines.nth(0).locator(".case-service-status");
  await expect(pendingCircle).toHaveCSS("border-radius", "50%");
  await expect(pendingCircle).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await expect(pendingCircle.locator("svg")).toHaveCount(0);
  await expect(
    serviceLines.nth(1).getByRole("img", { name: "Hoàn thành" }),
  ).toHaveCSS("color", "rgb(23, 114, 69)");
  await expect(
    serviceLines.nth(2).getByRole("img", { name: "Có sự cố" }),
  ).toHaveCSS("color", "rgb(180, 35, 24)");
  const acceptedCard = serviceLines.nth(2).locator(".case-service-card");
  await expect(acceptedCard).toHaveCSS("border-top-color", "rgb(180, 35, 24)");
  await expect(row.getByText("Đã nhận", { exact: true })).toHaveCount(0);
  await expect(row.getByRole("checkbox")).toHaveCount(0);
  const action = row.getByRole("button", { name: `Xóa hồ sơ ${dossier.code}` });
  await action.scrollIntoViewIfNeeded();
  await expect(action).toBeInViewport();
  await expect(action).toBeEnabled();
  const inlineNote = row.getByRole("textbox", {
    name: `Ghi chú hồ sơ ${dossier.code}`,
  });
  await expect(inlineNote).toHaveValue(dossier.notes);
  await expect(
    page.getByRole("heading", { name: /Hồ sơ tôi tải lên/ }),
  ).toBeVisible();
  await row
    .getByRole("button", { name: `Chỉnh sửa hồ sơ ${dossier.code}` })
    .click();
  const edit = page.getByRole("dialog", {
    name: `Chỉnh sửa hồ sơ ${dossier.code}`,
  });
  await expect(edit.getByLabel("Loại hồ sơ")).toHaveValue(dossier.type_name);
  const updatedNotes = "Khách đổi sang nhận qua bưu điện";
  const notes = edit.getByLabel("Ghi chú");
  await expect(notes).toHaveValue(dossier.notes);
  await notes.fill(updatedNotes);
  const save = page.waitForRequest(
    (request) =>
      request.url().endsWith(`/api/cases/${caseId}`) &&
      request.method() === "PATCH",
  );
  await edit.getByRole("button", { name: "Lưu thay đổi" }).click();
  expect((await save).postDataJSON()).toMatchObject({ notes: updatedNotes });
  await expect(edit).toHaveCount(0);
  await expect(inlineNote).toHaveValue(updatedNotes);
  const secondRow = page
    .getByRole("row")
    .filter({ hasText: secondDossier.code });
  const employeeNote = "Đã kiểm tra giấy tờ.\nKhách sẽ mang bản gốc.";
  const editedInline = secondRow.getByRole("textbox", {
    name: `Ghi chú hồ sơ ${secondDossier.code}`,
  });
  await expect(editedInline).toHaveValue("");
  await editedInline.fill(employeeNote);
  await secondRow.getByRole("button", { name: "Lưu ghi chú" }).click();
  await expect(secondRow.getByRole("status")).toHaveText("Đã lưu");
  await page.reload();
  await expect(editedInline).toHaveValue(employeeNote);
  await secondRow
    .getByRole("button", { name: "Chỉnh sửa hồ sơ HS-TOI-TAI" })
    .click();
  const secondEdit = page.getByRole("dialog", {
    name: "Chỉnh sửa hồ sơ HS-TOI-TAI",
  });
  await expect(secondEdit.getByLabel("Tên khách hàng")).toHaveValue(
    secondDossier.customer_name,
  );
  await expect(secondEdit.getByLabel("Công ty")).toHaveValue(
    secondDossier.company_name,
  );
  await expect(secondEdit.getByLabel("Chi nhánh")).toHaveValue(
    secondDossier.branch,
  );
  await expect(secondEdit.getByLabel("Điện thoại")).toHaveValue(
    secondDossier.customer_phone,
  );
  await expect(secondEdit.getByLabel("Email")).toHaveValue(
    secondDossier.customer_email,
  );
  await expect(
    secondEdit.getByLabel("Ngày tiếp nhận", { exact: true }),
  ).toHaveValue(secondDossier.received_at.split("-").reverse().join("/"));
  await expect(secondEdit.getByLabel("Ghi chú")).toHaveValue(employeeNote);
  const serviceGroup = secondEdit.getByRole("group", {
    name: "Dịch vụ cần làm",
  });
  await expect(
    serviceGroup.getByRole("checkbox", { name: /Dịch thuật/ }),
  ).toBeChecked();
  await expect(
    serviceGroup.getByRole("checkbox", { name: /Dịch thuật/ }),
  ).toBeDisabled();
  await expect(
    serviceGroup.getByLabel("Nhân viên phụ trách Dịch thuật"),
  ).toBeVisible();
  await expect(
    serviceGroup.getByLabel("Nhân viên phụ trách Dịch thuật"),
  ).toHaveValue(firstAssignee.id);
  await secondEdit.getByLabel("Tên khách hàng").fill("Khách sửa thông tin");
  const companyInput = secondEdit.getByRole("combobox", {
    name: "Công ty",
    exact: true,
  });
  await companyInput.fill("Công ty chỉnh");
  await secondEdit
    .getByRole("option", { name: `${company.name} ${company.code}` })
    .click();
  await secondEdit.getByLabel("Chi nhánh").selectOption("HCM");
  await secondEdit.getByLabel("Điện thoại").fill("0901234568");
  await secondEdit.getByLabel("Email").fill("updated@example.test");
  await secondEdit
    .getByLabel("Ngày tiếp nhận", { exact: true })
    .fill("26/11/2026");
  await serviceGroup
    .getByLabel("Nhân viên phụ trách Dịch thuật")
    .selectOption(user.id);
  await secondEdit.getByLabel("Số lượng").fill("5 bộ");
  const saveSecond = page.waitForRequest(
    (request) =>
      request.method() === "PATCH" &&
      request.url().endsWith(`/api/cases/${secondDossier.id}`),
  );
  await secondEdit.getByRole("button", { name: "Lưu thay đổi" }).click();
  expect((await saveSecond).postDataJSON()).toMatchObject({
    customer: {
      name: "Khách sửa thông tin",
      phone: "0901234568",
      email: "updated@example.test",
    },
    company_id: company.id,
    branch: "HCM",
    received_at: "2026-11-26",
    quantity: "5 bộ",
    service_changes: [
      {
        service_id: serviceId,
        task_id: taskId,
        previous_assignee_id: firstAssignee.id,
        assignee_id: user.id,
        remove: false,
      },
    ],
  });
  await expect(secondEdit).toHaveCount(0);
  await expect(
    secondRow.getByRole("cell", { name: "5 bộ", exact: true }),
  ).toBeVisible();
  const archive = secondRow.getByRole("button", {
    name: "Xóa hồ sơ HS-TOI-TAI",
  });
  await archive.click();
  const confirmation = page.getByRole("dialog", {
    name: "Xóa hồ sơ HS-TOI-TAI",
  });
  await confirmation.getByRole("button", { name: "Hủy", exact: true }).click();
  await expect(secondRow).toHaveCount(1);
  await archive.click();
  const archivedRequest = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      request.url().endsWith(`/api/cases/${secondDossier.id}/archive`),
  );
  await confirmation
    .getByRole("button", { name: "Xóa hồ sơ", exact: true })
    .click();
  await archivedRequest;
  await expect(secondRow).toHaveCount(0);
  await page.goto(`/cases/${caseId}/work`);
  await expect(
    page.getByText("Hạn nộp hồ sơ 30/11/2026", { exact: false }),
  ).toBeVisible();
  await expect(page.locator(".case-work-deadline")).toHaveText([
    "Hạn nộp 01/12/2026",
  ]);
  await expect(page.getByText("Kiểm tra giấy tờ", { exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByRole("checkbox", { name: "Công chứng" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Nhận việc", exact: true }),
  ).toBeDisabled();
  await page.getByRole("link", { name: "Danh sách hồ sơ" }).click();
  await expect(page.getByRole("button", { name: /^Nhận việc/ })).toHaveCount(0);
  const noteDraft = "Đang nhập ghi chú.";
  await inlineNote.fill(noteDraft);
  const translationCard = row
    .locator(".case-service-item")
    .filter({ hasText: "Dịch thuật" });
  const embassy = row
    .locator(".case-service-item")
    .filter({ hasText: "Xin dấu đại sứ quán" });
  if (test.info().project.name === "mobile") {
    await translationCard
      .getByRole("button", { name: "Thao tác dịch vụ Dịch thuật" })
      .tap();
  } else {
    await translationCard.hover();
  }
  await expect(
    translationCard.getByRole("button", {
      name: "Hoàn thành Dịch thuật",
      exact: true,
    }),
  ).toBeEnabled();
  await translationCard
    .getByRole("button", { name: "Hoàn thành Dịch thuật", exact: true })
    .click();
  await expect(
    translationCard.getByRole("img", { name: "Hoàn thành", exact: true }),
  ).toBeVisible();
  const completedTick = translationCard.getByRole("button", {
    name: "Bỏ dấu hoàn thành Dịch thuật",
  });
  if (test.info().project.name === "mobile") {
    await completedTick.tap();
    await expect(completedTick).toBeVisible();
    await completedTick.tap();
  } else {
    await completedTick.dblclick();
  }
  await expect(
    translationCard.getByRole("img", { name: "Chưa hoàn thành", exact: true }),
  ).toBeVisible();
  await expect(inlineNote).toHaveValue(noteDraft);
  await embassy
    .getByRole("button", { name: "Thao tác dịch vụ Xin dấu đại sứ quán" })
    .click();
  await embassy
    .getByRole("button", { name: "Báo sự cố Xin dấu đại sứ quán", exact: true })
    .click();
  const issueDialog = page.getByRole("dialog", {
    name: "Báo sự cố · Xin dấu đại sứ quán",
  });
  await issueDialog.getByLabel("Nội dung sự cố").fill("Thiếu bản gốc.");
  await issueDialog.getByRole("button", { name: "Gửi Admin cấp 2" }).click();
  await expect(
    embassy.getByRole("img", { name: "Có sự cố", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    translationCard.getByRole("img", { name: "Chưa hoàn thành", exact: true }),
  ).toBeVisible();
  await expect(
    embassy.getByRole("img", { name: "Có sự cố", exact: true }),
  ).toBeVisible();
  const issueTick = embassy.getByRole("button", {
    name: "Rút báo cáo sự cố Xin dấu đại sứ quán",
  });
  if (test.info().project.name === "mobile") {
    await issueTick.tap();
    await expect(issueTick).toBeVisible();
    await issueTick.tap();
  } else {
    await issueTick.dblclick();
  }
  await expect(
    embassy.getByRole("img", { name: "Chưa hoàn thành", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    embassy.getByRole("img", { name: "Chưa hoàn thành", exact: true }),
  ).toBeVisible();

  await page.route("**/api/tasks?**", (route) =>
    new URL(route.request().url()).searchParams.has("case_id")
      ? route.fallback()
      : route.fulfill({
          json: {
            total: 1,
            items: [
              {
                id: taskId,
                case_id: caseId,
                case_code: dossier.code,
                title: "Việc đã giao",
                due_at: dossier.due_at,
                status: "WAITING",
                assignee_id: user.id,
              },
            ],
          },
        }),
  );
  await page.goto("/dashboard");
  const assignedClaim = page.waitForRequest(
    `**/api/cases/${caseId}/work/claim`,
  );
  await page
    .getByRole("row")
    .filter({ hasText: "Việc đã giao" })
    .getByRole("button", { name: "Tiếp nhận", exact: true })
    .click();
  expect((await assignedClaim).postDataJSON()).toEqual({ task_ids: [taskId] });
  await expect(page).toHaveURL(
    new RegExp(`/work-reports\\?case_id=${caseId}$`),
  );
});
test("employee accepts or declines designated work on the work reports page", async ({
  page,
}) => {
  const caseId = "23684f2b-6053-4ef6-a523-89ca66f6087b";
  const acceptId = "a17af045-b749-4291-84c0-126fa7feb04d";
  const declineId = "50c17891-c024-434b-a691-61744082eb7b";
  await page.goto("/login");
  await page.getByLabel("Tài khoản", { exact: true }).fill("linh@kun.demo");
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill(credentials.passwords?.["linh@kun.demo"] || credentials.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.waitForURL("**/dashboard");
  const { user } = await (await page.request.get("/api/auth/me")).json();
  const base = {
    case_id: caseId,
    case_code: "HS-CHIDINH",
    assignee_id: user.id,
    due_at: "2026-12-01",
  };
  const toAccept = {
    ...base,
    id: acceptId,
    title: "Dịch thuật được chỉ định",
    status: "WAITING",
  };
  const toDecline = {
    ...base,
    id: declineId,
    title: "Công chứng được chỉ định",
    status: "WAITING",
    decline_reason: "",
  };
  await page.route("**/api/tasks?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    const items =
      query.get("view") === "designated"
        ? [toAccept, toDecline].filter((task) => task.status !== "PROCESSING")
        : [toAccept].filter((task) => task.status === "PROCESSING");
    return route.fulfill({ json: { items, total: items.length } });
  });
  await page.route("**/api/cases/submissions-to-report?**", (route) =>
    route.fulfill({ json: { items: [], total: 0 } }),
  );
  await page.route(`**/api/cases/${caseId}/work/claim`, (route) => {
    expect(route.request().postDataJSON()).toEqual({ task_ids: [acceptId] });
    toAccept.status = "PROCESSING";
    return route.fulfill({ json: { task_ids: [acceptId] } });
  });
  await page.route(`**/api/tasks/${declineId}/decline`, (route) => {
    toDecline.status = "DECLINED";
    toDecline.decline_reason = route.request().postDataJSON().reason;
    return route.fulfill({ json: toDecline });
  });
  await page.goto("/work-reports");
  const designated = page.locator("#designated-work");
  await expect(
    designated.getByRole("heading", { name: "Công việc được chỉ định" }),
  ).toBeVisible();
  await expect(designated.getByRole("columnheader").last()).toHaveText(
    "Mã thanh toán",
  );
  await expect(
    page.getByRole("heading", { name: "Báo cáo đã gửi" }),
  ).toHaveCount(0);
  await designated
    .getByRole("row")
    .filter({ hasText: toAccept.title })
    .getByRole("button", { name: "Tiếp nhận", exact: true })
    .click();
  await expect(designated.getByText(toAccept.title)).toHaveCount(0);
  await expect(
    page
      .getByRole("row")
      .filter({ hasText: toAccept.title })
      .getByRole("button", { name: "Hoàn thành", exact: true }),
  ).toBeVisible();

  const declined = designated
    .getByRole("row")
    .filter({ hasText: toDecline.title });
  await declined.getByRole("button", { name: "Từ chối", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const reason = dialog.getByLabel("Lý do từ chối", { exact: true });
  await expect(reason).toHaveAttribute("required", "");
  await reason.fill("Trùng lịch đã được giao");
  await dialog.getByRole("button", { name: "Xác nhận từ chối" }).click();
  await expect(declined.getByText("Đã từ chối", { exact: true })).toBeVisible();
  await expect(
    declined.getByText("Lý do: Trùng lịch đã được giao"),
  ).toBeVisible();
  await expect(declined.getByRole("button")).toHaveCount(0);
});
