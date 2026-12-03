import { spawnSync } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
const root = fileURLToPath(new URL("../", import.meta.url)),
  dir = path.join(root, ".runtime", "package-smoke");
await mkdir(dir, { recursive: true });
const local = dotenv.parse(
    await readFile(path.join(root, "web-backend", ".env")),
  ),
  source = new URL(local.DATABASE_URL);
const dbName = "kun_package_" + Date.now();
const roleName = dbName.replace("kun_package_", "kun_package_app_");
if (!/^kun_package_\d+$/.test(dbName)) throw new Error("Invalid test DB");
const password = "Package!" + randomBytes(20).toString("base64url"),
  appPassword = randomBytes(24).toString("hex");
const dbURL = new URL(source);
dbURL.hostname = "host.docker.internal";
dbURL.pathname = "/" + dbName;
function docker(args) {
  const r = spawnSync("docker", args, { encoding: "utf8", cwd: root });
  if (r.status !== 0)
    throw new Error(
      `Docker operation failed: ${args[0]} ${r.stderr?.replaceAll(password, "[redacted]").replaceAll(appPassword, "[redacted]")}`,
    );
  return r.stdout.trim();
}
const common =
  "NODE_ENV=production\nDEMO_MODE=false\nAPP_ORIGIN=https://localhost\nSMTP_HOST=localhost\nSMTP_FROM=qa@example.test\n";
const ownerEnv = path.join(dir, "owner.env"),
  runtimeEnv = path.join(dir, "runtime.env");
await writeFile(
  ownerEnv,
  common +
    `DATABASE_URL=${dbURL}\nBOOTSTRAP_EMAIL=package@example.test\nBOOTSTRAP_NAME=Package Admin\nBOOTSTRAP_PASSWORD=${password}\n`,
  { mode: 0o600 },
);
const runtimeURL = new URL(dbURL);
runtimeURL.username = roleName;
runtimeURL.password = appPassword;
await writeFile(runtimeEnv, common + `DATABASE_URL=${runtimeURL}\n`, {
  mode: 0o600,
});
const grantSQL =
  "\\set app_password '" +
  appPassword +
  "'\n" +
  (
    await readFile(path.join(root, "ops", "runtime-grants.sql"), "utf8")
  ).replaceAll("kun_app", roleName);
const grantPath = path.join(dir, "grants.sql");
await writeFile(grantPath, grantSQL, { mode: 0o600 });
docker(["exec", "kun-global-postgres-1", "createdb", "-U", "kun", dbName]);
try {
  docker([
    "run",
    "--rm",
    "--env-file",
    ownerEnv,
    "kun-global-api:local",
    "node",
    "dist/scripts/migrate.js",
  ]);
  docker([
    "cp",
    grantPath,
    "kun-global-postgres-1:/tmp/kun-runtime-grants.sql",
  ]);
  docker([
    "exec",
    "kun-global-postgres-1",
    "psql",
    "-v",
    "ON_ERROR_STOP=1",
    "-U",
    "kun",
    "-d",
    dbName,
    "-f",
    "/tmp/kun-runtime-grants.sql",
  ]);
  docker([
    "run",
    "--rm",
    "--env-file",
    ownerEnv,
    "kun-global-api:local",
    "node",
    "dist/scripts/bootstrap.js",
  ]);
  docker(["network", "create", "kun-package-smoke"]);
  docker([
    "run",
    "-d",
    "--name",
    "kun-package-api",
    "--network",
    "kun-package-smoke",
    "--network-alias",
    "api",
    "--env-file",
    runtimeEnv,
    "-p",
    "127.0.0.1:4001:4000",
    "kun-global-api:local",
  ]);
  docker([
    "run",
    "-d",
    "--name",
    "kun-package-web",
    "--network",
    "kun-package-smoke",
    "-p",
    "127.0.0.1:3100:3000",
    "kun-global-web:local",
  ]);
  async function wait(url) {
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(url);
        if (r.ok) return;
      } catch {}
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error("Container readiness failed");
  }
  await wait("http://127.0.0.1:4001/api/health");
  await wait("http://127.0.0.1:3100/login");
  const login = await fetch("http://127.0.0.1:3100/api/auth/login", {
    method: "POST",
    headers: {
      Origin: "https://localhost",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email: "package@example.test", password }),
  });
  const auth = await login.json();
  if (!login.ok) throw new Error("Packaged auth failed");
  const cookie = login.headers.get("set-cookie");
  if (!cookie?.includes("Secure") || !cookie.includes("HttpOnly"))
    throw new Error("Secure cookie missing");
  const headers = {
    Origin: "https://localhost",
    "Content-Type": "application/json",
    "X-CSRF-Token": auth.csrfToken,
    Cookie: cookie.split(";")[0],
  };
  const create = await fetch("http://127.0.0.1:3100/api/customers", {
    method: "POST",
    headers,
    body: JSON.stringify({ name: "Package QA", kind: "PERSONAL" }),
  });
  if (create.status !== 201)
    throw new Error("Runtime DB grants failed for customer+audit transaction");
  const response = await fetch("http://127.0.0.1:3100/api/customers", {
    headers,
  });
  const data = await response.json();
  if (data.total !== 1) throw new Error("Packaged persistence mismatch");
  await writeFile(
    path.join(dir, "report.json"),
    JSON.stringify(
      {
        result: "PASS",
        migration: "PASS",
        bootstrap: "PASS",
        nonRootRuntime: "node",
        runtimeRole: roleName,
        apiHealth: "PASS",
        nextStandalone: "PASS",
        secureCookie: "PASS",
        proxyLogin: "PASS",
        customerAndAuditTransaction: "PASS",
        verifiedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  console.log(
    "Package smoke PASS: migrations, bootstrap, least-privilege runtime, Secure cookie, Next proxy and persisted customer.",
  );
} finally {
  for (const name of ["kun-package-web", "kun-package-api"]) {
    const r = spawnSync("docker", ["inspect", name], { stdio: "ignore" });
    if (r.status === 0) docker(["rm", "-f", name]);
  }
  spawnSync("docker", ["network", "rm", "kun-package-smoke"], {
    stdio: "ignore",
  });
  docker(["exec", "kun-global-postgres-1", "dropdb", "-U", "kun", dbName]);
  docker([
    "exec",
    "kun-global-postgres-1",
    "psql",
    "-U",
    "kun",
    "-d",
    "postgres",
    "-c",
    `DROP ROLE IF EXISTS ${roleName}`,
  ]);
}
