import { Pool } from "pg";

const connectionString =
  process.env.DATABASE_URL ?? process.env.TEST_DATABASE_URL;
if (!connectionString) {
  throw new Error(
    "Missing required environment variable: DATABASE_URL"
  );
}

export const pool = new Pool({ connectionString });
