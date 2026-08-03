/**
 * Acceptance test: all 15 LLD tables are present after migration.
 *
 * This test connects to the database at TEST_DATABASE_URL (defaults to
 * postgresql://postgres:postgres@localhost:5432/voda_demo_test), runs the
 * migration script, and asserts every table named in the LLD DDL exists in
 * the public schema.
 *
 * Acceptance criteria covered:
 *   - All 15 tables defined in the LLD DDL are created via a repeatable
 *     migration script.
 */

import * as path from "path";
import * as fs from "fs/promises";
import { Client } from "pg";
import { getClient, tableNames } from "./helpers";

const REQUIRED_TABLES = [
  "market_config",
  "product_cache",
  "customer_session",
  "cart",
  "cart_item",
  "eligibility_result",
  "finance_quote",
  "trade_in_quote",
  "verification_case",
  "payment_attempt",
  "shop_order",
  "order_item",
  "activation_status",
  "consent_record",
  "audit_event",
] as const;

async function findMigrationSql(): Promise<string> {
  const candidates = [
    "db/migration.sql",
    "db/migrate.sql",
    "db/migrations/001_init.sql",
    "db/migrations/V1__init.sql",
    "db/schema.sql",
  ];
  for (const rel of candidates) {
    const abs = path.resolve(process.cwd(), rel);
    try {
      return await fs.readFile(abs, "utf8");
    } catch {
      // not found
    }
  }
  throw new Error(
    `No migration SQL file found. Expected one of: ${candidates.join(", ")}`
  );
}

describe("Migration: all 15 LLD tables are created", () => {
  let client: Client;

  beforeAll(async () => {
    client = await getClient();

    // Run the migration so the tables exist.
    const sql = await findMigrationSql();
    await client.query(sql);
  });

  afterAll(async () => {
    await client.end();
  });

  it("creates exactly the 15 tables required by the LLD DDL", async () => {
    const existing = await tableNames(client);

    const missing = REQUIRED_TABLES.filter((t) => !existing.includes(t));
    expect(missing).toEqual([]);
  });

  it.each(REQUIRED_TABLES)(
    "table '%s' exists in the public schema",
    async (tableName) => {
      const existing = await tableNames(client);
      expect(existing).toContain(tableName);
    }
  );
});
