import { Pool } from "pg";

// Resolve once at startup. TEST_DATABASE_URL takes precedence so test runs hit
// the test database. Falls back to the same hardcoded default as
// tests/migration/helpers.ts so local dev works without extra configuration.
// DATABASE_URL is intentionally not consulted here — in the SDLC runner
// environment it points to a platform-internal database, not the app database.
const connectionString =
  process.env.TEST_DATABASE_URL ||
  "postgresql://postgres:postgres@localhost:5432/voda_demo_test";

export const pool = new Pool({ connectionString });
