import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { pool, transaction, query } from "../src/infrastructure/database.js";
export async function migrate() {
  await pool.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, applied_at timestamptz DEFAULT now())",
  );
  for (const name of (await readdir(new URL("../migrations/", import.meta.url)))
    .filter((n) => n.endsWith(".sql"))
    .sort()) {
    await transaction(async (db) => {
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtext('kun-migrations'))",
      );
      if (
        (
          await query(
            "SELECT name FROM schema_migrations WHERE name=$1",
            [name],
            db,
          )
        ).length
      )
        return;
      await db.query(
        await readFile(
          new URL(`../migrations/${name}`, import.meta.url),
          "utf8",
        ),
      );
      await db.query("INSERT INTO schema_migrations(name) VALUES($1)", [name]);
      console.log(`Applied ${name}`);
    });
  }
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await migrate();
  await pool.end();
}
