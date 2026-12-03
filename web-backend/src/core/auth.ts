import {
  randomBytes,
  createHash,
  scrypt as scryptCb,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import type { Request, Response, NextFunction } from "express";
import { one, query, type DB, pool } from "../infrastructure/database.js";
import { assert, AppError } from "./http.js";
import { workflowPermissions } from "./workflow-permissions.js";
const scrypt = promisify(scryptCb);
export const hashToken = (v: string) =>
  createHash("sha256").update(v).digest("hex");
export const token = () => randomBytes(32).toString("hex");
export async function passwordHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt}:${hash.toString("hex")}`;
}
export async function passwordCheck(password: string, stored: string) {
  const [salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const actual = (await scrypt(password, salt, 64)) as Buffer;
  const expected = Buffer.from(key, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  const raw = req.cookies?.kun_session;
  assert(typeof raw === "string", "Vui lòng đăng nhập", 401);
  const session = await one(
    `SELECT s.*,u.name,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE token_hash=$1 AND expires_at>now() AND u.active AND s.version=u.session_version`,
    [hashToken(raw)],
  );
  assert(session, "Phiên đăng nhập đã hết hạn", 401);
  const roles = await query(
    `SELECT r.name,r.scope,r.admin_level FROM roles r JOIN user_roles ur ON ur.role_id=r.id WHERE ur.user_id=$1 ORDER BY r.admin_level DESC,r.name`,
    [session.user_id],
  );
  const perms = await query(
    `SELECT DISTINCT rp.permission FROM role_permissions rp JOIN user_roles ur ON ur.role_id=rp.role_id WHERE ur.user_id=$1`,
    [session.user_id],
  );
  const adminLevel = (roles.find((r) => r.admin_level > 0)?.admin_level ||
    0) as 0 | 1 | 2;
  req.auth = {
    id: session.user_id,
    name: session.name,
    email: session.email,
    scope: adminLevel > 0 ? "ALL" : "ASSIGNED",
    permissions: workflowPermissions(
      adminLevel,
      perms.map((r) => r.permission),
    ),
    roles: roles.map((r) => r.name),
    adminLevel,
    csrfToken: session.csrf_token,
  };
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method))
    assert(
      req.get("X-CSRF-Token") === session.csrf_token,
      "CSRF token không hợp lệ",
      403,
    );
  next();
}
export const permit =
  (permission: string) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth.permissions.includes(permission))
      throw new AppError(403, "Bạn không có quyền thực hiện thao tác này");
    next();
  };
export const has = (req: Request, p: string) =>
  req.auth.permissions.includes(p);
export const caseAssignmentSQL = (alias = "c", param = 1) =>
  `EXISTS(SELECT 1 FROM tasks scoped_task WHERE scoped_task.case_id=${alias}.id AND scoped_task.assignee_id=$${param} AND scoped_task.status<>'DECLINED')`;
export function scopeSQL(req: Request, alias = "c", param = 1) {
  if (req.auth.scope === "ALL") return "TRUE";
  const assigned = caseAssignmentSQL(alias, param);
  return has(req, "cases.intake")
    ? `(${alias}.created_by=$${param} OR ${assigned})`
    : assigned;
}
export function taskScopeSQL(req: Request, alias = "t", param = 1) {
  return req.auth.scope === "ALL" ? "TRUE" : `${alias}.assignee_id=$${param}`;
}
export async function taskAccess(req: Request, id: string, db: DB = pool) {
  const t = await one(
    `SELECT t.* FROM tasks t WHERE id=$1 AND ${taskScopeSQL(req, "t", 2)}`,
    [id, ...(req.auth.scope === "ALL" ? [] : [req.auth.id])],
    db,
  );
  assert(t, "Không có quyền truy cập công việc", 404);
  return t;
}
export async function attachmentAccess(
  req: Request,
  attachment: any,
  db: DB = pool,
) {
  await caseAccess(req, attachment.case_id, db);
  if (
    req.auth.scope === "ASSIGNED" &&
    (attachment.task_id || attachment.service_id)
  ) {
    const t = await one(
      "SELECT id FROM tasks WHERE case_id=$1 AND assignee_id=$2 AND ($3::uuid IS NULL OR id=$3) AND ($4::uuid IS NULL OR service_id=$4) LIMIT 1",
      [
        attachment.case_id,
        req.auth.id,
        attachment.task_id || null,
        attachment.service_id || null,
      ],
      db,
    );
    assert(t, "Không có quyền truy cập tài liệu công việc", 404);
  }
}
export async function caseAccess(
  req: Request,
  id: string,
  db: DB = pool,
  lock = false,
) {
  const c = await one(
    `SELECT c.* FROM cases c WHERE c.id=$1 AND ${scopeSQL(req, "c", 2)}${lock ? " FOR UPDATE OF c" : ""}`,
    [id, ...(req.auth.scope === "ALL" ? [] : [req.auth.id])],
    db,
  );
  assert(c, "Không có quyền truy cập hồ sơ", 404);
  return c;
}
