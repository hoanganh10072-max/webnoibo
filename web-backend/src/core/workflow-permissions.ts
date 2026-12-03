export const employeePermissions = [
  "customers.read",
  "customers.create_company",
  "cases.read",
  "cases.intake",
  "tasks.read",
  "tasks.update",
  "tasks.report",
  "task_reports.read",
  "files.read",
  "files.write",
];
export const coordinatorPermissions = [
  "customers.read",
  "customers.write",
  "cases.read",
  "cases.write",
  "tasks.read",
  "tasks.assign",
  "tasks.update",
  "task_reports.read",
  "files.read",
  "files.write",
  "employees.read",
  "admin.manage",
];
export const assignableEmployeeSQL = `u.active
  AND NOT EXISTS(SELECT 1 FROM admin_accounts aa WHERE aa.user_id=u.id)
  AND EXISTS(SELECT 1 FROM user_roles ur JOIN role_permissions rp ON rp.role_id=ur.role_id
             WHERE ur.user_id=u.id AND rp.permission='tasks.update')`;

export function workflowPermissions(level: number, granted: string[]) {
  if (level === 1) return granted;
  const allowed = new Set(
    level === 2 ? coordinatorPermissions : employeePermissions,
  );
  return granted.filter((p) => allowed.has(p));
}
