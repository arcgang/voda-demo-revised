import { Pool } from "pg";

let _pool: Pool | null = null;

export function getPool(): Pool {
  if (!_pool) {
    const connectionString =
      process.env.TEST_DATABASE_URL ||
      "postgresql://postgres:postgres@localhost:5432/voda_demo_test";
    _pool = new Pool({ connectionString });
  }
  return _pool;
}
