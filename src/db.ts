import { Pool } from "pg";

// TEST_DATABASE_URL takes precedence so test runs hit the test database.
// DATABASE_URL is the fallback for application deployments.
const connectionString =
  process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "Missing required environment variable: set TEST_DATABASE_URL (for tests) or DATABASE_URL"
  );
}

export const pool = new Pool({ connectionString });
