import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { env } from "../src/config/env.js";
import {
  pool,
  transaction,
  one,
  query,
} from "../src/infrastructure/database.js";
import { passwordHash } from "../src/core/auth.js";
if (env.DEMO_MODE !== "true" || env.NODE_ENV === "production")
  throw new Error(
    "Only for local demo; production uses the root administrator account form",
  );
const password = "Kun!" + randomBytes(18).toString("base64url");
const hash = await passwordHash(password);
const result = await transaction(async (db) => {
  await query(
    "SELECT pg_advisory_xact_lock(hashtext('kun-admin-roles'))",
    [],
    db,
  );
  const root = await one(
    "SELECT u.id,u.email FROM admin_accounts aa JOIN users u ON u.id=aa.user_id WHERE aa.level=1",
    [],
    db,
  );
  if (!root) throw new Error("Root administrator must exist first");
  const current = await one(
    "SELECT u.id,u.name,u.email FROM admin_accounts aa JOIN users u ON u.id=aa.user_id WHERE aa.level=2",
    [],
    db,
  );
  if (current) return { root, user: current, created: false };
  const email = "admin2@kun.demo";
  if (await one("SELECT id FROM users WHERE email=$1", [email], db))
    throw new Error(
      "Requested demo email already belongs to an existing account",
    );
  const user = await one(
    "INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id,name,email",
    ["Admin cấp 2", email, hash],
    db,
  );
  await query(
    "INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE admin_level=2",
    [user!.id],
    db,
  );
  await query(
    "INSERT INTO employees(user_id,code,name,department,position) VALUES($1::uuid,'NV-'||upper(substr($1::text,1,8)),$2,'Quản trị','Admin cấp 2')",
    [user!.id, user!.name],
    db,
  );
  await query(
    "INSERT INTO audit_logs(actor_id,action,entity,entity_id,after_data) VALUES($1,'CREATE_SECONDARY_ADMIN','users',$2,$3)",
    [root.id, user!.id, JSON.stringify({ email, adminLevel: 2 })],
    db,
  );
  return { root, user: user!, created: true };
});
if (result.created) {
  const accessURL = new URL("../../.runtime/demo-access.json", import.meta.url);
  const access = JSON.parse(await readFile(accessURL, "utf8"));
  access.accounts = access.accounts.map((a: any) =>
    a.email === result.root.email ? { ...a, role: "Admin tổng" } : a,
  );
  access.accounts.push({
    email: result.user.email,
    name: result.user.name,
    role: "Admin cấp 2",
  });
  access.passwords = { ...access.passwords, [result.user.email]: password };
  await writeFile(accessURL, JSON.stringify(access, null, 2), { mode: 0o600 });
  await writeFile(
    new URL("../../.runtime/demo-access.txt", import.meta.url),
    `KUN GLOBAL • CHỈ DÙNG LOCAL DEMO\nURL http://localhost:3000\n\n${access.accounts.map((a: any) => `${a.role} — ${a.name}\nEmail: ${a.email}\nMật khẩu: ${access.passwords?.[a.email] || access.password}\n`).join("\n")}`,
    { mode: 0o600 },
  );
  await writeFile(
    new URL("../../.runtime/admin2-access.txt", import.meta.url),
    `Admin cấp 2 — Local demo\nEmail: ${result.user.email}\nMật khẩu: ${password}\n`,
    { mode: 0o600 },
  );
}
console.log(
  result.created
    ? "Secondary admin created. Existing root password preserved. Access details saved in .runtime/admin2-access.txt."
    : "Existing secondary admin retained.",
);
await pool.end();
