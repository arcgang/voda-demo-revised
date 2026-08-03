import { Pool } from "pg";

const connectionString =
  process.env.TEST_DATABASE_URL ||
  "postgresql://postgres:postgres@localhost:5432/voda_demo_test";

export const pool = new Pool({ connectionString });
