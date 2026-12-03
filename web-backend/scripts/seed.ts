import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import {
  pool,
  query,
  one,
  transaction,
} from "../src/infrastructure/database.js";
import { passwordHash } from "../src/core/auth.js";
import { env } from "../src/config/env.js";
import { migrate } from "./migrate.js";
if (env.DEMO_MODE !== "true" || env.NODE_ENV === "production")
  throw new Error("Seed requires DEMO_MODE=true and non-production");
await migrate();
if ((await one("SELECT count(*)::int AS n FROM users"))!.n) {
  console.log("Seed skipped: users already exist.");
  await pool.end();
  process.exit(0);
}
const password = "Kun!" + randomBytes(16).toString("base64url");
const hashed = await passwordHash(password);
const accounts = [
  ["admin@kun.demo", "Admin tổng", "Admin tổng"],
  ["linh@kun.demo", "Nguyễn Thu Linh", "Nhân viên xử lý"],
  ["huy@kun.demo", "Trần Quang Huy", "Nhân viên xử lý"],
  ["phuong@kun.demo", "Lê Mai Phương", "Quản lý"],
  ["ketoan@kun.demo", "Phạm Bảo Ngọc", "Kế toán"],
  ["nhansu@kun.demo", "Đặng Minh Châu", "Nhân sự"],
  ["admin2@kun.demo", "Admin cấp 2", "Admin cấp 2"],
];
await transaction(async (db) => {
  const userIds: string[] = [];
  for (const [i, a] of accounts.entries()) {
    const u = await one(
      "INSERT INTO users(email,name,password_hash) VALUES($1,$2,$3) RETURNING id",
      [a[0], a[1], hashed],
      db,
    );
    userIds.push(u!.id);
    await query(
      "INSERT INTO user_roles SELECT $1,id FROM roles WHERE name=$2",
      [u!.id, a[2]],
      db,
    );
    await query(
      "INSERT INTO employees(user_id,code,name,department,position) VALUES($1,$2,$3,$4,$5)",
      [u!.id, `NV-00${i + 1}`, a[1], i === 4 ? "Tài chính" : "Vận hành", a[2]],
      db,
    );
  }
  const admin = userIds[0];
  const typeIds: string[] = [];
  for (const name of [
    "Du học",
    "Xuất khẩu lao động",
    "Kết hôn",
    "Doanh nghiệp",
  ])
    typeIds.push(
      (await one(
        "INSERT INTO case_types(name) VALUES($1) RETURNING id",
        [name],
        db,
      ))!.id,
    );
  const catalog: string[] = [];
  for (const [name, price] of [
    ["Dịch thuật", 1200000],
    ["Công chứng", 800000],
    ["Hợp pháp hóa lãnh sự", 2500000],
    ["Xin dấu đại sứ quán", 1800000],
  ])
    catalog.push(
      (await one(
        "INSERT INTO service_catalog(name,description,default_price) VALUES($1,$2,$3) RETURNING id",
        [name, `Dịch vụ ${name.toString().toLowerCase()}`, price],
        db,
      ))!.id,
    );
  for (const name of ["Dịch vụ thuê ngoài", "Vận chuyển", "Lệ phí"])
    await query("INSERT INTO expense_categories(name) VALUES($1)", [name], db);
  const rule = await one(
    "INSERT INTO commission_rules(name,catalog_id,basis,rate_bps,effective_from,demo,created_by) VALUES('Minh họa 10% lợi nhuận gộp',$1,'GROSS_PROFIT',1000,CURRENT_DATE-365,true,$2) RETURNING id",
    [catalog[0], admin],
    db,
  );
  const names = [
    "Nguyễn Minh Anh",
    "Công ty TNHH An Phát",
    "Trần Hoàng Nam",
    "Lê Thu Hà",
    "Phạm Gia Bảo",
    "Công ty Minh Khang",
    "Vũ Thảo Nguyên",
    "Đặng Quốc Hưng",
    "Công ty Việt Hưng",
    "Đỗ Hải Yến",
    "Nguyễn Đức Anh",
    "Trần Bảo Trâm",
  ];
  for (let i = 0; i < names.length; i++) {
    const customer = await one(
      "INSERT INTO customers(kind,name,contact_name,phone,email,address,source,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
      [
        names[i].startsWith("Công ty") ? "BUSINESS" : "PERSONAL",
        names[i],
        names[i].startsWith("Công ty") ? "Nguyễn Hoàng Minh" : "",
        `0901234${String(i).padStart(3, "0")}`,
        `kh${i + 1}@example.test`,
        "TP. Hồ Chí Minh",
        "Giới thiệu",
        admin,
      ],
      db,
    );
    const owner = userIds[1 + (i % 3)];
    const completed = i === 4 || i === 9;
    const offset = i === 2 ? -2 : i === 5 ? -1 : (i % 6) + 1;
    const c = await one(
      "INSERT INTO cases(code,customer_id,type_id,owner_id,received_at,due_at,status,stage,priority,created_by,returned_at) VALUES('HS-'||lpad(nextval('case_code_seq')::text,5,'0'),$1,$2,$3,CURRENT_DATE-($4::int),CURRENT_DATE+($5::int),$6,$7,$8,$9,CASE WHEN $6='COMPLETED' THEN CURRENT_DATE-1 ELSE NULL END) RETURNING id,code",
      [
        customer!.id,
        typeIds[i % 4],
        owner,
        12 - i,
        offset,
        completed ? "COMPLETED" : i === 7 ? "WAITING" : "PROCESSING",
        completed ? "Đã trả" : i % 2 ? "Công chứng" : "Dịch thuật",
        i === 2 ? "HIGH" : "NORMAL",
        admin,
      ],
      db,
    );
    await query(
      "INSERT INTO case_status_history(case_id,new_status,reason,actor_id) VALUES($1,$2,$3,$4)",
      [
        c!.id,
        completed ? "COMPLETED" : "PROCESSING",
        "Khởi tạo dữ liệu minh họa",
        admin,
      ],
      db,
    );
    for (let j = 0; j < (i % 3 === 0 ? 2 : 1); j++) {
      const catalogIndex = j === 0 ? i % 4 : 1;
      const prices = [1200000, 800000, 2500000, 1800000];
      const price = prices[catalogIndex],
        cost = Number((BigInt(price) * 40n) / 100n);
      const s = await one(
        "INSERT INTO case_services(case_id,catalog_id,name,price,cost,status,due_at,owner_id) SELECT $1,id,name,$3,$4,$5,CURRENT_DATE+$6::int,$7 FROM service_catalog WHERE id=$2 RETURNING id",
        [
          c!.id,
          catalog[catalogIndex],
          price,
          cost,
          completed ? "COMPLETED" : "PROCESSING",
          offset,
          owner,
        ],
        db,
      );
      await query(
        "INSERT INTO revenue_entries(service_id,amount,recognized_at,reason,reference,created_by) VALUES($1,$2,CURRENT_DATE-$3::int,$4,$5,$6)",
        [
          s!.id,
          completed ? price : Number(BigInt(price) / 2n),
          12 - i,
          "Ghi nhận doanh thu minh họa",
          `DEMO-REV-${i}-${j}`,
          admin,
        ],
        db,
      );
      const pay = await one(
        "INSERT INTO payments(case_id,code,amount,method,reference,paid_at,created_by) VALUES($1,'PT-'||lpad(nextval('receipt_code_seq')::text,6,'0'),$2,'BANK',$3,CURRENT_DATE-$4::int,$5) RETURNING id",
        [
          c!.id,
          completed ? price : Number((BigInt(price) * 60n) / 100n),
          `DEMO-PAY-${i}-${j}`,
          12 - i,
          admin,
        ],
        db,
      );
      await query(
        "INSERT INTO payment_allocations(payment_id,service_id,amount) VALUES($1,$2,$3)",
        [
          pay!.id,
          s!.id,
          completed ? price : Number((BigInt(price) * 60n) / 100n),
        ],
        db,
      );
      const task = await one(
        "INSERT INTO tasks(case_id,service_id,title,assigned_by,assignee_id,start_at,due_at,status) VALUES($1,$2,$3,$4,$5,CURRENT_DATE-10,CURRENT_DATE+$6::int,$7) RETURNING id",
        [
          c!.id,
          s!.id,
          j ? "Nộp bản dịch công chứng" : "Kiểm tra và xử lý giấy tờ",
          admin,
          owner,
          offset,
          completed ? "COMPLETED" : i % 3 === 1 ? "WAITING" : "PROCESSING",
        ],
        db,
      );
      await query(
        "INSERT INTO task_status_history(task_id,new_status,actor_id) VALUES($1,$2,$3)",
        [task!.id, completed ? "COMPLETED" : "PROCESSING", admin],
        db,
      );
      if (catalogIndex === 0 && completed)
        await query(
          "INSERT INTO commission_records(task_id,employee_id,rule_id,snapshot,basis_amount,amount,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)",
          [
            task!.id,
            owner,
            rule!.id,
            JSON.stringify({
              demo: true,
              basis: "GROSS_PROFIT",
              rate_bps: 1000,
              rounding: "HALF_UP_VND",
            }),
            price - cost,
            ((BigInt(price) - BigInt(cost)) / 10n).toString(),
            admin,
          ],
          db,
        );
    }
    await query(
      "INSERT INTO notifications(user_id,title,message,case_id) VALUES($1,$2,$3,$4)",
      [owner, "Hồ sơ được phân công", `${c!.code} • ${names[i]}`, c!.id],
      db,
    );
  }
  await query(
    "INSERT INTO audit_logs(actor_id,action,entity,entity_id,after_data) VALUES($1,'DEMO_SEED','system','demo','{\"label\":\"Dữ liệu minh họa\"}')",
    [admin],
    db,
  );
  await query(
    "INSERT INTO system_settings(key,value) VALUES('demo_seed','true')",
    [],
    db,
  );
});
await mkdir(new URL("../../.runtime/", import.meta.url), { recursive: true });
await writeFile(
  new URL("../../.runtime/demo-access.json", import.meta.url),
  JSON.stringify(
    {
      password,
      accounts: accounts.map(([email, name, role]) => ({ email, name, role })),
    },
    null,
    2,
  ),
  { mode: 0o600 },
);
await writeFile(
  new URL("../../.runtime/demo-access.txt", import.meta.url),
  `KUN GLOBAL • CHỈ DÙNG LOCAL DEMO\nURL http://localhost:3000\nMật khẩu demo dùng chung: ${password}\n${accounts.map((a) => `${a[0]} — ${a[1]} — ${a[2]}`).join("\n")}\nKhông dùng các tài khoản này trong production.\n`,
  { mode: 0o600 },
);
console.log(
  "Demo seeded. Access details saved in .runtime/demo-access.txt (ignored by Git).",
);
await pool.end();
