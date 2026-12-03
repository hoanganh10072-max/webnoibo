import { readFile, writeFile, mkdir } from "node:fs/promises";
const paths = {};
const string = { type: "string" },
  uuid = { type: "string", format: "uuid" },
  date = { type: "string", format: "date" },
  money = { type: "string", pattern: "^[0-9]+$" };
const object = (properties, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
});
const allocation = {
  type: "array",
  minItems: 1,
  items: object({ service_id: uuid, amount: money }),
};
const schemas = {
  "POST /api/auth/login": object({
    email: {
      ...string,
      description: "Địa chỉ email hoặc NHANVIEN khi bật chế độ demo.",
      anyOf: [
        { format: "email" },
        { pattern: "^[Nn][Hh][Aa][Nn][Vv][Ii][Ee][Nn]$" },
      ],
    },
    password: string,
  }),
  "POST /api/customers": object(
    {
      name: string,
      kind: { type: "string", enum: ["PERSONAL", "BUSINESS"] },
      phone: string,
      email: string,
      contact_name: string,
      address: string,
      tax_code: string,
      notes: string,
      source: string,
    },
    ["name", "kind"],
  ),
  "POST /api/cases": {
    ...object(
      {
        customer_id: { ...uuid, type: ["string", "null"] },
        type_id: uuid,
        type_name: { type: "string", minLength: 1, maxLength: 1000 },
        company_name: { type: "string", maxLength: 250 },
        owner_id: uuid,
        received_at: date,
        due_at: date,
        priority: string,
        stage: string,
        notes: string,
        assignments: {
          type: "array",
          description:
            "Bắt buộc chọn ít nhất một dòng với Admin cấp 2. Mỗi công việc chỉ xuất hiện một lần.",
          items: object(
            {
              catalog_id: uuid,
              assignee_id: { ...uuid, type: ["string", "null"] },
            },
            ["catalog_id", "assignee_id"],
          ),
        },
      },
      ["owner_id", "received_at", "due_at"],
    ),
    oneOf: [{ required: ["type_name"] }, { required: ["type_id"] }],
  },
  "POST /api/cases/{id}/work/claim": object(
    {
      service_ids: { type: "array", items: uuid },
      task_ids: { type: "array", items: uuid },
    },
    [],
  ),
  "PATCH /api/cases/{id}": object(
    {
      owner_id: uuid,
      due_at: date,
      stage: string,
      priority: string,
      notes: string,
      company_name: { type: "string", maxLength: 250 },
    },
    ["owner_id", "due_at", "stage", "priority"],
  ),
  "POST /api/tasks": object(
    {
      case_id: uuid,
      service_id: uuid,
      title: string,
      assignee_id: uuid,
      start_at: date,
      due_at: date,
      description: string,
      priority: string,
    },
    ["case_id", "service_id", "title", "assignee_id", "start_at", "due_at"],
  ),
  "POST /api/finance/{caseId}/payments": object({
    amount: money,
    method: { type: "string", enum: ["BANK", "CASH", "OTHER"] },
    reference: string,
    paid_at: date,
    allocations: allocation,
  }),
  "POST /api/finance/{caseId}/refunds": object({
    payment_id: uuid,
    amount: money,
    reference: string,
    reason: string,
    refunded_at: date,
    allocations: allocation,
  }),
  "POST /api/finance/{caseId}/revenue": object({
    service_id: uuid,
    amount: { type: "string", pattern: "^-?[0-9]+$" },
    reference: string,
    recognized_at: date,
    reason: string,
  }),
  "POST /api/commissions/calculate": object({
    task_id: uuid,
    rule_id: uuid,
    calculated_at: date,
  }),
};
for (const module of [
  "auth",
  "crm",
  "operations",
  "finance",
  "reports",
  "admin",
]) {
  let source = await readFile(
    new URL(`../web-backend/src/modules/${module}/routes.ts`, import.meta.url),
    "utf8",
  );
  if (module === "operations") {
    for (const feature of ["task-reports", "task-issues"])
      source +=
        "\n" +
        (await readFile(
          new URL(
            `../web-backend/src/modules/operations/${feature}.ts`,
            import.meta.url,
          ),
          "utf8",
        ));
  }
  const pattern =
    /\b(?:authRouter|crm|operations|taskReports|taskIssues|finance|reports|admin)\.(get|post|patch|put)\(\s*["']([^"']+)["']/g;
  for (const match of source.matchAll(pattern)) {
    const method = match[1],
      route = ("/api" + (module === "auth" ? "/auth" : "") + match[2]).replace(
        /:([A-Za-z]+)/g,
        "{$1}",
      );
    const parameters = [...route.matchAll(/\{([^}]+)\}/g)].map((m) => ({
      in: "path",
      name: m[1],
      required: true,
      schema: { type: "string" },
    }));
    const operation = {
      tags: [module],
      summary: `${method.toUpperCase()} ${route}`,
      operationId: method + route.replace(/[^a-zA-Z]/g, "_"),
      parameters,
      responses: {
        200: { description: "Thành công" },
        201: { description: "Đã tạo" },
        400: { description: "Validation" },
        401: { description: "Session" },
        403: { description: "Quyền hoặc CSRF" },
        404: { description: "Không tồn tại hoặc ngoài phạm vi" },
        409: { description: "Trùng hoặc không thỏa nghiệp vụ" },
      },
    };
    if (["post", "patch", "put"].includes(method)) {
      operation.parameters.push(
        { in: "header", name: "Origin", required: true, schema: string },
        {
          in: "header",
          name: "X-CSRF-Token",
          required:
            module !== "auth" ||
            !["/login", "/forgot-password", "/reset-password"].includes(
              match[2],
            ),
          schema: string,
        },
      );
      operation.requestBody = {
        required: true,
        content: {
          "application/json": {
            schema: schemas[method.toUpperCase() + " " + route] || {
              type: "object",
              additionalProperties: true,
            },
          },
        },
      };
    }
    if (
      module === "auth" &&
      ["/login", "/forgot-password", "/reset-password"].includes(match[2])
    )
      operation.security = [];
    if (route === "/api/files" && method === "post")
      operation.requestBody = {
        required: true,
        content: {
          "multipart/form-data": {
            schema: object(
              {
                case_id: uuid,
                file: { type: "string", format: "binary" },
                category: string,
                service_id: uuid,
                task_id: uuid,
                document_key: uuid,
              },
              ["case_id", "file"],
            ),
          },
        },
      };
    (paths[route] ??= {})[method] = operation;
  }
}
paths["/api/health"] = {
  get: {
    security: [],
    responses: { 200: { description: "Database reachable" } },
  },
};
const spec = {
  openapi: "3.1.0",
  info: {
    title: "KUN GLOBAL ERP CRM API",
    version: "1.0.0",
    description:
      "Server-side session, RBAC and CSRF. See docs/api.md for complete business payload constraints.",
  },
  servers: [{ url: "/" }],
  security: [{ session: [] }],
  components: {
    securitySchemes: {
      session: { type: "apiKey", in: "cookie", name: "kun_session" },
    },
  },
  paths,
};
await mkdir(new URL("../web-backend/docs", import.meta.url), {
  recursive: true,
});
await writeFile(
  new URL("../web-backend/docs/openapi.yaml", import.meta.url),
  JSON.stringify(spec, null, 2) + "\n",
);
console.log(`${Object.keys(paths).length} API paths documented.`);
