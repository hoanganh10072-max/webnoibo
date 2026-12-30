import type { Request, Response, NextFunction } from "express";
import { one, query, type DB } from "../infrastructure/database.js";
import { assert } from "./http.js";
import { employeePermissions } from "./workflow-permissions.js";
export const validEmployeePermissions = (permissions: string[]) =>
  permissions.every((p) => employeePermissions.includes(p));
export const managementPermissions = [
  "admin.manage",
  "admin.roles.manage",
  "admin.settings.manage",
];
export const isRoot = (req: Request) => req.auth.adminLevel === 1;
export function rootOnly(req: Request, _res: Response, next: NextFunction) {
  assert(
    isRoot(req),
    "Chỉ Admin tổng được quản lý phân quyền và cấu hình hệ thống",
    403,
  );
  next();
}
export async function validateAccountRoles(
  req: Request,
  ids: string[],
  db: DB,
  targetId?: string,
) {
  const roles = await query(
    "SELECT * FROM roles WHERE id=ANY($1::uuid[])",
    [ids],
    db,
  );
  assert(
    roles.length === ids.length,
    "Vai trò không hợp lệ hoặc bị trùng",
    400,
  );
  const privileged = roles.filter((r) => r.admin_level > 0);
  assert(
    privileged.length <= 1,
    "Một tài khoản chỉ được giữ một cấp quản trị",
    409,
  );
  if (!isRoot(req))
    assert(
      privileged.length === 0,
      "Admin cấp 2 không được cấp vai trò quản trị",
      403,
    );
  if (targetId) {
    const current = await one(
      "SELECT level FROM admin_accounts WHERE user_id=$1",
      [targetId],
      db,
    );
    if (current) {
      assert(
        isRoot(req),
        "Admin cấp 2 không được sửa hoặc khóa tài khoản quản trị",
        403,
      );
      assert(
        privileged.some((r) => r.admin_level === current.level),
        "Không được gỡ hoặc thay đổi cấp của tài khoản quản trị đã đăng ký",
        409,
      );
    }
  }
  for (const role of privileged) {
    const registered = await one(
      "SELECT user_id FROM admin_accounts WHERE level=$1",
      [role.admin_level],
      db,
    );
    assert(
      !registered || registered.user_id === targetId,
      `Hệ thống chỉ có một ${role.admin_level === 1 ? "Admin tổng" : "Admin cấp 2"}`,
      409,
    );
  }
  return privileged.length > 0;
}
