import { Pool } from "pg";

function createPool(): Pool {
  const connectionString =
    process.env.TEST_DATABASE_URL ||
    "postgresql://postgres:postgres@localhost:5432/voda_demo_test";

  return new Pool({ connectionString });
}

let _pool: Pool | null = null;

export function getPool(): Pool {
  if (!_pool) {
    _pool = createPool();
  }
  return _pool;
}
