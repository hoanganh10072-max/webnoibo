import { passwordHash } from "../src/core/auth.js";
import {
  pool,
  transaction,
  one,
  query,
} from "../src/infrastructure/database.js";
import { z } from "zod";
const d = z
  .object({
    BOOTSTRAP_EMAIL: z.email(),
    BOOTSTRAP_NAME: z.string().min(1),
    BOOTSTRAP_PASSWORD: z.string().min(16),
  })
  .parse(process.env);
await transaction(async (db) => {
  await query(
    "SELECT pg_advisory_xact_lock(hashtext('kun-bootstrap'))",
    [],
    db,
  );
  const count = await one("SELECT count(*)::int AS n FROM users", [], db);
  if (count!.n)
    throw new Error("Bootstrap only allowed on an empty user database");
  const u = await one(
    "INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id",
    [
      d.BOOTSTRAP_NAME,
      d.BOOTSTRAP_EMAIL.toLowerCase(),
      await passwordHash(d.BOOTSTRAP_PASSWORD),
    ],
    db,
  );
  await query(
    "INSERT INTO user_roles SELECT $1,id FROM roles WHERE admin_level=1",
    [u!.id],
    db,
  );
  await query(
    "INSERT INTO audit_logs(actor_id,action,entity,entity_id,after_data) VALUES($1::uuid,'BOOTSTRAP','users',$1::text,'{\"created\":true}')",
    [u!.id],
    db,
  );
});
console.log("Initial admin created. Password was not logged.");
await pool.end();
