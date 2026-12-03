import pg, { type PoolClient, type QueryResultRow } from "pg";
import { env } from "../config/env.js";
// Preserve date-only business values; parsing them as JS Date shifts calendar days.
pg.types.setTypeParser(1082, (value) => value);
export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  options: "-c timezone=Asia/Ho_Chi_Minh",
  max: 12,
});
export type DB = Pick<PoolClient, "query">;
export async function query<T extends QueryResultRow = any>(
  sql: string,
  params: unknown[] = [],
  db: DB = pool,
): Promise<T[]> {
  return (await db.query<T>(sql, params)).rows;
}
export async function one<T extends QueryResultRow = any>(
  sql: string,
  params: unknown[] = [],
  db: DB = pool,
): Promise<T | undefined> {
  return (await query<T>(sql, params, db))[0];
}
export async function transaction<T>(
  fn: (db: PoolClient) => Promise<T>,
): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const value = await fn(db);
    await db.query("COMMIT");
    return value;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
