import { Pool } from "pg";

const connectionString = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error(
    "Missing required environment variable: TEST_DATABASE_URL or DATABASE_URL must be set before the process starts."
  );
}

const pool = new Pool({ connectionString });

export function getPool(): Pool {
  return pool;
}
