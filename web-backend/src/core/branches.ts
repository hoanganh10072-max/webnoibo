import { z } from "zod";

export const branchCode = z.enum(["HCM", "HN"]);

export function customerBranchSQL(alias: string, branchParam: number) {
  const branch = `$${branchParam}`;
  return `(${branch}::text IS NULL OR ${alias}.registered_branch=${branch} OR EXISTS (
    SELECT 1 FROM cases branch_case
    JOIN customers case_customer ON case_customer.id=branch_case.customer_id
    WHERE branch_case.branch=${branch} AND (
      case_customer.id=${alias}.id
      OR (case_customer.company_id=${alias}.id AND case_customer.archived_at IS NULL)
    )
  ))`;
}
