/**
 * Acceptance test: migration and seed scripts are idempotent and support a
 * full teardown-and-recreate path for demo reset between rehearsal runs.
 *
 * Strategy:
 *   1. Run the migration once and confirm the 15 tables exist.
 *   2. Run the migration a second time against the already-migrated database
 *      and confirm it completes without error and tables still exist.
 *   3. Run the teardown (reset) script and confirm all 15 tables are gone.
 *   4. Run the migration a third time (post-teardown) and confirm tables are
 *      re-created — proving the full "reset then recreate" rehearsal path.
 *   5. Confirm the seed script exists and, when run, populates at least one
 *      row in market_config without error (idempotent seed re-run also passes).
 *
 * Acceptance criteria covered:
 *   - Migration and seed scripts are idempotent and fully reset the demo
 *     environment between rehearsal runs.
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
];

async function readSqlFile(relPath: string): Promise<string> {
  const abs = path.resolve(process.cwd(), relPath);
  return fs.readFile(abs, "utf8");
}

async function findMigrationSql(): Promise<string> {
  const candidates = [
    "db/migration.sql",
    "db/migrate.sql",
    "db/migrations/001_init.sql",
    "db/migrations/V1__init.sql",
    "db/schema.sql",
  ];
  for (const rel of candidates) {
    try {
      return await readSqlFile(rel);
    } catch {
      // not found
    }
  }
  throw new Error(
    `No migration SQL file found. Expected one of: ${candidates.join(", ")}`
  );
}

async function findTeardownSql(): Promise<string> {
  const candidates = [
    "db/teardown.sql",
    "db/reset.sql",
    "db/drop.sql",
    "db/migrations/teardown.sql",
    "db/migrations/reset.sql",
  ];
  for (const rel of candidates) {
    try {
      return await readSqlFile(rel);
    } catch {
      // not found
    }
  }
  throw new Error(
    `No teardown/reset SQL file found. Expected one of: ${candidates.join(", ")}`
  );
}

async function findSeedSql(): Promise<string | null> {
  const candidates = [
    "db/seed.sql",
    "db/seeds/markets.sql",
    "db/seeds/seed.sql",
  ];
  for (const rel of candidates) {
    try {
      return await readSqlFile(rel);
    } catch {
      // not found
    }
  }
  return null;
}

describe("Migration: idempotency and demo reset", () => {
  let client: Client;

  beforeAll(async () => {
    client = await getClient();
  });

  afterAll(async () => {
    await client.end();
  });

  it("migration runs successfully the first time and creates all 15 tables", async () => {
    const sql = await findMigrationSql();
    await expect(client.query(sql)).resolves.toBeDefined();

    const existing = await tableNames(client);
    const missing = REQUIRED_TABLES.filter((t) => !existing.includes(t));
    expect(missing).toEqual([]);
  });

  it("migration is idempotent: re-running against an already-migrated database succeeds", async () => {
    const sql = await findMigrationSql();
    // Must not throw even though all objects already exist.
    await expect(client.query(sql)).resolves.toBeDefined();

    const existing = await tableNames(client);
    const missing = REQUIRED_TABLES.filter((t) => !existing.includes(t));
    expect(missing).toEqual([]);
  });

  it("teardown script drops all 15 LLD tables", async () => {
    const sql = await findTeardownSql();
    await expect(client.query(sql)).resolves.toBeDefined();

    const existing = await tableNames(client);
    const stillPresent = REQUIRED_TABLES.filter((t) => existing.includes(t));
    expect(stillPresent).toEqual([]);
  });

  it("migration re-run after teardown recreates all 15 tables (full reset path)", async () => {
    const sql = await findMigrationSql();
    await expect(client.query(sql)).resolves.toBeDefined();

    const existing = await tableNames(client);
    const missing = REQUIRED_TABLES.filter((t) => !existing.includes(t));
    expect(missing).toEqual([]);
  });

  it("seed script exists at a known path", async () => {
    const seed = await findSeedSql();
    expect(seed).not.toBeNull();
  });

  it("seed script runs without error and populates market_config", async () => {
    const seed = await findSeedSql();
    if (!seed) {
      // Fail if seed file is absent — this acceptance criterion requires it.
      throw new Error("No seed SQL file found; seed script is required.");
    }

    await expect(client.query(seed)).resolves.toBeDefined();

    const result = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM market_config`
    );
    const count = parseInt(result.rows[0].count, 10);
    expect(count).toBeGreaterThan(0);
  });

  it("seed script is idempotent: re-running does not raise a duplicate-key error", async () => {
    const seed = await findSeedSql();
    if (!seed) {
      throw new Error("No seed SQL file found; seed script is required.");
    }
    // Second run must succeed without error.
    await expect(client.query(seed)).resolves.toBeDefined();
  });
});
