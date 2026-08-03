import { Pool } from "pg";

const connectionString = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "Missing required environment variable: DATABASE_URL " +
      "(or TEST_DATABASE_URL for test environments). " +
      "Set the connection string before starting the application."
  );
}

const pool = new Pool({
  connectionString,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
});

export function getPool(): Pool {
  return pool;
}
