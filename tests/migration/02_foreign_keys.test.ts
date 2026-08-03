/**
 * Acceptance test: all foreign-key constraints from the LLD DDL are present
 * and enforced after migration.
 *
 * Enforcement is verified structurally (constraint rows in
 * information_schema) AND behaviourally (inserting a row that violates a
 * representative FK must raise an error, and inserting a row that satisfies
 * it must succeed).
 *
 * Acceptance criteria covered:
 *   - All foreign-key constraints defined in the LLD DDL are enforced and
 *     validated by the migration.
 */

import * as path from "path";
import * as fs from "fs/promises";
import { Client } from "pg";
import { getClient, foreignKeys, FkRow } from "./helpers";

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

/**
 * Each tuple: [child_table, child_column, parent_table, parent_column]
 * Derived directly from the LLD DDL REFERENCES clauses.
 */
const EXPECTED_FKS: [string, string, string, string][] = [
  ["product_cache", "market_code", "market_config", "market_code"],
  ["customer_session", "market_code", "market_config", "market_code"],
  ["cart", "session_id", "customer_session", "session_id"],
  ["cart", "market_code", "market_config", "market_code"],
  ["cart_item", "cart_id", "cart", "cart_id"],
  ["eligibility_result", "session_id", "customer_session", "session_id"],
  ["finance_quote", "session_id", "customer_session", "session_id"],
  ["finance_quote", "market_code", "market_config", "market_code"],
  ["trade_in_quote", "session_id", "customer_session", "session_id"],
  ["trade_in_quote", "market_code", "market_config", "market_code"],
  ["verification_case", "session_id", "customer_session", "session_id"],
  ["verification_case", "market_code", "market_config", "market_code"],
  ["payment_attempt", "cart_id", "cart", "cart_id"],
  ["shop_order", "cart_id", "cart", "cart_id"],
  ["shop_order", "session_id", "customer_session", "session_id"],
  ["shop_order", "market_code", "market_config", "market_code"],
  ["order_item", "order_id", "shop_order", "order_id"],
  ["activation_status", "order_id", "shop_order", "order_id"],
  ["consent_record", "session_id", "customer_session", "session_id"],
  ["audit_event", "session_id", "customer_session", "session_id"],
  ["audit_event", "order_id", "shop_order", "order_id"],
];

describe("Migration: all LLD foreign-key constraints exist", () => {
  let client: Client;
  let fks: FkRow[];

  beforeAll(async () => {
    client = await getClient();
    const sql = await findMigrationSql();
    await client.query(sql);
    fks = await foreignKeys(client);
  });

  afterAll(async () => {
    await client.end();
  });

  it("has at least as many FK constraints as defined in the LLD", () => {
    expect(fks.length).toBeGreaterThanOrEqual(EXPECTED_FKS.length);
  });

  it.each(EXPECTED_FKS)(
    "FK: %s.%s → %s.%s is declared",
    (childTable, childCol, parentTable, parentCol) => {
      const match = fks.find(
        (fk) =>
          fk.table_name === childTable &&
          fk.column_name === childCol &&
          fk.foreign_table_name === parentTable &&
          fk.foreign_column_name === parentCol
      );
      expect(match).toBeDefined();
    }
  );
});

describe("Migration: FK constraints are enforced at runtime", () => {
  let client: Client;

  beforeAll(async () => {
    client = await getClient();
    const sql = await findMigrationSql();
    await client.query(sql);
  });

  afterAll(async () => {
    await client.end();
  });

  it("rejects insertion into product_cache with a non-existent market_code", async () => {
    await expect(
      client.query(
        `INSERT INTO product_cache
           (product_id, market_code, product_type, name, availability_status)
         VALUES ('test_prod_fk_violation', 'XX_NONEXISTENT', 'DEVICE', 'Test', 'AVAILABLE')`
      )
    ).rejects.toThrow(/foreign key/i);
  });

  it("rejects insertion into cart with a non-existent session_id", async () => {
    await expect(
      client.query(
        `INSERT INTO cart
           (cart_id, session_id, market_code, status, currency_code)
         VALUES (gen_random_uuid(), gen_random_uuid(), 'ZA', 'ACTIVE', 'ZAR')`
      )
    ).rejects.toThrow(/foreign key/i);
  });

  it("rejects insertion into shop_order referencing a non-existent cart_id", async () => {
    // We need a valid session and market first; use a fresh market + session.
    const mkCode = "T1";
    await client.query(
      `INSERT INTO market_config
         (market_code, market_name, locale_code, currency_code, tax_label)
       VALUES ($1, 'Test Market 1', 'en-ZA', 'ZAR', 'VAT')
       ON CONFLICT (market_code) DO NOTHING`,
      [mkCode]
    );

    const sessionResult = await client.query<{ session_id: string }>(
      `INSERT INTO customer_session
         (session_id, market_code, expires_at)
       VALUES (gen_random_uuid(), $1, NOW() + INTERVAL '1 hour')
       RETURNING session_id`,
      [mkCode]
    );
    const sessionId = sessionResult.rows[0].session_id;

    await expect(
      client.query(
        `INSERT INTO shop_order
           (order_id, cart_id, session_id, market_code, order_status,
            payment_status, total_amount, currency_code)
         VALUES (gen_random_uuid(), gen_random_uuid(), $1, $2,
                 'PENDING_PAYMENT', 'PENDING', 0, 'ZAR')`,
        [sessionId, mkCode]
      )
    ).rejects.toThrow(/foreign key/i);
  });

  it("accepts insertion into product_cache with a valid market_code", async () => {
    const mkCode = "T2";
    await client.query(
      `INSERT INTO market_config
         (market_code, market_name, locale_code, currency_code, tax_label)
       VALUES ($1, 'Test Market 2', 'en-ZA', 'ZAR', 'VAT')
       ON CONFLICT (market_code) DO NOTHING`,
      [mkCode]
    );

    await expect(
      client.query(
        `INSERT INTO product_cache
           (product_id, market_code, product_type, name, availability_status)
         VALUES ('test_prod_valid_fk', $1, 'DEVICE', 'Valid Product', 'AVAILABLE')
         ON CONFLICT (product_id) DO NOTHING`,
        [mkCode]
      )
    ).resolves.toBeDefined();
  });
});
