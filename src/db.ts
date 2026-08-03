import { Pool } from "pg";

let _pool: Pool | null = null;

export function getPool(): Pool {
  if (!_pool) {
    const connectionString =
      process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error(
        "Missing database connection string: set TEST_DATABASE_URL or DATABASE_URL"
      );
    }
    _pool = new Pool({ connectionString });
  }
  return _pool;
}
