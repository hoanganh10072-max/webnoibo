import type { Request } from "express";
import { audit } from "../../core/audit.js";
import { assert } from "../../core/http.js";
import { one, query, type DB } from "../../infrastructure/database.js";

type CustomerInput = { name: string; phone: string; email: string };
type Company = { id: string; name: string };
type MatchedCustomer = {
  id: string;
  name: string;
  kind: "PERSONAL" | "BUSINESS";
  phone: string | null;
  email: string | null;
  company_id: string | null;
  match_rank: number;
};

const cleanName = (name: string) => name.trim().replace(/\s+/g, " ");
const normalizedPhone =
  "regexp_replace(coalesce(c.phone,''), '[^0-9]', '', 'g')";
export const companyNameLockKey = (name: string) =>
  `intake:company:${cleanName(name).toLowerCase()}`;

export const findCompaniesByName = (db: DB, name: string, lock = true) =>
  query<Company>(
    `SELECT id,name FROM customers
     WHERE kind='BUSINESS' AND archived_at IS NULL
       AND lower(regexp_replace(btrim(name), '[[:space:]]+', ' ', 'g'))=lower($1)
     LIMIT 2 ${lock ? "FOR SHARE" : ""}`,
    [cleanName(name)],
    db,
  );

export async function resolveIntakeCustomer(
  db: DB,
  req: Request,
  input: CustomerInput,
  inputCompany: string,
  selectedCompanyId?: string,
) {
  const name = cleanName(input.name);
  const companyName = cleanName(inputCompany);
  const phone = input.phone;
  const phoneDigits = phone.replace(/\D/g, "");
  const email = input.email.toLowerCase();
  assert(!phone || phoneDigits.length >= 6, "Số điện thoại không hợp lệ", 400);

  const lockKeys = [`intake:customer:${name.toLowerCase()}`];
  if (companyName) lockKeys.push(companyNameLockKey(companyName));
  if (phoneDigits) lockKeys.push(`intake:phone:${phoneDigits}`);
  for (const key of lockKeys.sort())
    await query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [key],
      db,
    );

  let company: Company | undefined;
  if (selectedCompanyId) {
    company = await one<Company>(
      "SELECT id,name FROM customers WHERE id=$1 AND kind='BUSINESS' AND archived_at IS NULL FOR SHARE",
      [selectedCompanyId],
      db,
    );
    assert(company, "Công ty không tồn tại hoặc đã lưu trữ", 400);
  } else if (companyName) {
    const companies = await findCompaniesByName(db, companyName);
    assert(
      companies.length <= 1,
      "Có nhiều công ty trùng tên. Hãy kiểm tra lại tên công ty.",
      409,
    );
    company = companies[0];
    if (!company) {
      const created = (await one<Company>(
        "INSERT INTO customers(kind,name,created_by) VALUES('BUSINESS',$1,$2) RETURNING *",
        [companyName, req.auth.id],
        db,
      ))!;
      await audit(db, req, "CREATE", "customers", created.id, null, created);
      company = created;
    }
  }

  // Prefer a matching phone, then name and email, then name within the company.
  const matches = await query<MatchedCustomer>(
    `SELECT c.*, CASE
        WHEN $2<>'' AND ${normalizedPhone}=$2 THEN 0
        WHEN $3<>'' AND lower(c.email)=$3 THEN 1
        ELSE 2
      END AS match_rank
     FROM customers c
     WHERE c.archived_at IS NULL AND (
       ($2<>'' AND ${normalizedPhone}=$2)
       OR (c.kind='PERSONAL' AND lower(regexp_replace(btrim(c.name), '[[:space:]]+', ' ', 'g'))=lower($1)
         AND (($3<>'' AND lower(c.email)=$3)
           OR (c.company_id IS NOT DISTINCT FROM $4::uuid
             AND ($2='' OR ${normalizedPhone} IN ('',$2))
             AND ($3='' OR coalesce(lower(c.email),'') IN ('',$3)))))
     ) ORDER BY match_rank,c.id LIMIT 2 FOR UPDATE OF c`,
    [name, phoneDigits, email, company?.id ?? null],
    db,
  );
  const best = matches[0];
  assert(
    !best || matches[1]?.match_rank !== best.match_rank,
    "Có nhiều khách hàng trùng thông tin. Hãy kiểm tra lại số điện thoại hoặc email.",
    409,
  );

  if (!best) {
    const created = (await one<{ id: string }>(
      `INSERT INTO customers(kind,name,phone,email,company_id,created_by)
       VALUES('PERSONAL',$1,NULLIF($2,''),NULLIF($3,''),$4,$5) RETURNING *`,
      [name, phone, email, company?.id ?? null, req.auth.id],
      db,
    ))!;
    await audit(db, req, "CREATE", "customers", created.id, null, created);
    return { customerId: created.id, companyName: company?.name ?? null };
  }

  assert(
    best.kind === "PERSONAL" &&
      cleanName(best.name).toLowerCase() === name.toLowerCase(),
    "Số điện thoại đã thuộc về một khách hàng khác. Hãy kiểm tra lại tên và số điện thoại.",
    409,
  );
  const { match_rank: _rank, ...before } = best;
  const canReplace = req.auth.adminLevel > 0;
  const companyId = canReplace
    ? (company?.id ?? before.company_id)
    : (before.company_id ?? company?.id ?? null);
  const nextPhone = canReplace
    ? phone || before.phone
    : before.phone || phone || null;
  const nextEmail = canReplace
    ? email || before.email
    : before.email || email || null;
  if (
    nextPhone !== before.phone ||
    nextEmail !== before.email ||
    companyId !== before.company_id
  ) {
    const updated = await one(
      "UPDATE customers SET phone=$1,email=$2,company_id=$3,updated_at=now() WHERE id=$4 RETURNING *",
      [nextPhone, nextEmail, companyId, before.id],
      db,
    );
    await audit(db, req, "UPDATE", "customers", before.id, before, updated);
  }
  if (!company && companyId)
    company = await one<Company>(
      "SELECT id,name FROM customers WHERE id=$1 AND archived_at IS NULL",
      [companyId],
      db,
    );
  return { customerId: before.id, companyName: company?.name ?? null };
}

export async function editIntakeCustomer(
  db: DB,
  req: Request,
  dossier: { customer_id: string | null; company_name: string | null },
  input?: CustomerInput,
  selectedCompanyId?: string | null,
) {
  if (!input && selectedCompanyId === undefined)
    return {
      customerId: dossier.customer_id,
      companyName: dossier.company_name,
    };

  const company = selectedCompanyId
    ? await one<Company>(
        "SELECT id,name FROM customers WHERE id=$1 AND kind='BUSINESS' AND archived_at IS NULL FOR SHARE",
        [selectedCompanyId],
        db,
      )
    : null;
  assert(
    !selectedCompanyId || company,
    "Công ty không tồn tại hoặc đã lưu trữ",
    400,
  );
  const companyName =
    selectedCompanyId === undefined
      ? dossier.company_name
      : (company?.name ?? null);

  const current = await one<MatchedCustomer & { archived_at: string | null }>(
    "SELECT * FROM customers WHERE id=$1",
    [dossier.customer_id],
    db,
  );
  if (!current || current.kind === "BUSINESS") {
    if (!input) return { customerId: dossier.customer_id, companyName };
    const customer = await resolveIntakeCustomer(
      db,
      req,
      input,
      "",
      selectedCompanyId ?? undefined,
    );
    return { customerId: customer.customerId, companyName };
  }

  if (input) {
    const phone = input.phone.replace(/\D/g, "");
    assert(
      !input.phone || phone.length >= 6,
      "Số điện thoại không hợp lệ",
      400,
    );
    const keys = [`intake:customer:${cleanName(input.name).toLowerCase()}`];
    if (phone) keys.push(`intake:phone:${phone}`);
    for (const key of keys.sort())
      await query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [key],
        db,
      );
    if (phone)
      assert(
        !(await one(
          `SELECT id FROM customers c WHERE c.id<>$1 AND c.archived_at IS NULL AND ${normalizedPhone}=$2`,
          [current.id, phone],
          db,
        )),
        "Số điện thoại đã thuộc về khách hàng khác",
        409,
      );
  }

  const before = await one<MatchedCustomer & { archived_at: string | null }>(
    "SELECT * FROM customers WHERE id=$1 FOR UPDATE",
    [current.id],
    db,
  );
  assert(
    before?.kind === "PERSONAL" && !before.archived_at,
    "Khách hàng đã ngừng sử dụng",
    409,
  );
  const updated = await one(
    `UPDATE customers SET name=$1,phone=$2,email=$3,company_id=$4,updated_at=now()
     WHERE id=$5 RETURNING *`,
    [
      input ? cleanName(input.name) : before.name,
      input ? input.phone || null : before.phone,
      input ? input.email.toLowerCase() || null : before.email,
      selectedCompanyId === undefined ? before.company_id : selectedCompanyId,
      before.id,
    ],
    db,
  );
  await audit(db, req, "UPDATE", "customers", before.id, before, updated);
  return { customerId: before.id, companyName };
}
