/**
 * Acceptance tests: demo seed data — market_config and product_cache rows.
 *
 * Acceptance criteria covered:
 *   - At least South Africa (ZA) and one additional market (Kenya KE) are
 *     seeded in market_config with correct currency, locale, tax label,
 *     mobile_money_enabled, and lite_mode_default values.
 *   - Seed data contains at least six product_cache rows representing the
 *     devices and plans visible on wireframe_product_listing and
 *     wireframe_product_detail.
 *   - Migration and seed scripts are idempotent and fully reset the demo
 *     environment between rehearsal runs (upsert or DELETE-then-INSERT — not
 *     merely "no error on re-run").
 */

import * as path from "path";
import * as fs from "fs/promises";
import { Client } from "pg";
import { getClient } from "./helpers";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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

async function findSeedSql(): Promise<string> {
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
  throw new Error("No seed SQL file found. Expected one of: db/seed.sql");
}

interface MarketRow {
  market_code: string;
  market_name: string;
  locale_code: string;
  currency_code: string;
  tax_label: string;
  mobile_money_enabled: boolean;
  card_payment_enabled: boolean;
  lite_mode_default: boolean;
}

interface ProductRow {
  product_id: string;
  market_code: string;
  product_type: string;
  name: string;
  price_once_off: string;
  price_recurring: string;
  availability_status: string;
}

// ---------------------------------------------------------------------------
// Seed: market_config rows
// ---------------------------------------------------------------------------

describe("Seed: market_config rows", () => {
  let client: Client;
  let markets: MarketRow[];

  beforeAll(async () => {
    client = await getClient();
    const migrationSql = await findMigrationSql();
    await client.query(migrationSql);
    const seedSql = await findSeedSql();
    await client.query(seedSql);

    const result = await client.query<MarketRow>(
      `SELECT market_code, market_name, locale_code, currency_code,
              tax_label, mobile_money_enabled, card_payment_enabled,
              lite_mode_default
       FROM market_config
       ORDER BY market_code`
    );
    markets = result.rows;
  });

  afterAll(async () => {
    await client.end();
  });

  it("seeds at least two markets", () => {
    expect(markets.length).toBeGreaterThanOrEqual(2);
  });

  // -------------------------------------------------------------------------
  // South Africa (ZA)
  // -------------------------------------------------------------------------

  it("seeds South Africa (ZA) market", () => {
    const za = markets.find((m) => m.market_code === "ZA");
    expect(za).toBeDefined();
  });

  it("ZA has currency_code ZAR", () => {
    const za = markets.find((m) => m.market_code === "ZA")!;
    expect(za.currency_code).toBe("ZAR");
  });

  it("ZA has locale_code en-ZA", () => {
    const za = markets.find((m) => m.market_code === "ZA")!;
    expect(za.locale_code).toBe("en-ZA");
  });

  it("ZA has tax_label 'VAT 15%'", () => {
    const za = markets.find((m) => m.market_code === "ZA")!;
    expect(za.tax_label).toBe("VAT 15%");
  });

  it("ZA has mobile_money_enabled = true", () => {
    const za = markets.find((m) => m.market_code === "ZA")!;
    expect(za.mobile_money_enabled).toBe(true);
  });

  it("ZA has lite_mode_default = false", () => {
    const za = markets.find((m) => m.market_code === "ZA")!;
    expect(za.lite_mode_default).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Additional market: Kenya (KE)
  // -------------------------------------------------------------------------

  it("seeds Kenya (KE) as an additional market", () => {
    const ke = markets.find((m) => m.market_code === "KE");
    expect(ke).toBeDefined();
  });

  it("KE has currency_code KES", () => {
    const ke = markets.find((m) => m.market_code === "KE")!;
    expect(ke.currency_code).toBe("KES");
  });

  it("KE has locale_code en-KE", () => {
    const ke = markets.find((m) => m.market_code === "KE")!;
    expect(ke.locale_code).toBe("en-KE");
  });

  it("KE has tax_label 'VAT 16%'", () => {
    const ke = markets.find((m) => m.market_code === "KE")!;
    expect(ke.tax_label).toBe("VAT 16%");
  });

  it("KE has mobile_money_enabled = true", () => {
    const ke = markets.find((m) => m.market_code === "KE")!;
    expect(ke.mobile_money_enabled).toBe(true);
  });

  it("KE has lite_mode_default = true", () => {
    const ke = markets.find((m) => m.market_code === "KE")!;
    expect(ke.lite_mode_default).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Seed: product_cache rows — devices
// ---------------------------------------------------------------------------

describe("Seed: product_cache device rows (wireframe_product_listing)", () => {
  let client: Client;
  let zaProducts: ProductRow[];

  beforeAll(async () => {
    client = await getClient();
    const migrationSql = await findMigrationSql();
    await client.query(migrationSql);
    const seedSql = await findSeedSql();
    await client.query(seedSql);

    const result = await client.query<ProductRow>(
      `SELECT product_id, market_code, product_type, name,
              price_once_off::text, price_recurring::text, availability_status
       FROM product_cache
       WHERE market_code = 'ZA'
       ORDER BY product_type, name`
    );
    zaProducts = result.rows;
  });

  afterAll(async () => {
    await client.end();
  });

  it("seeds at least six ZA product_cache rows (devices + plans)", () => {
    expect(zaProducts.length).toBeGreaterThanOrEqual(6);
  });

  it("includes iPhone 15 Pro 256GB priced at R 24,999", () => {
    const row = zaProducts.find(
      (p) =>
        p.product_type === "DEVICE" &&
        /iphone\s*15\s*pro/i.test(p.name) &&
        parseFloat(p.price_once_off) === 24999
    );
    expect(row).toBeDefined();
  });

  it("includes Samsung Galaxy S24 Ultra 256GB priced at R 22,999", () => {
    const row = zaProducts.find(
      (p) =>
        p.product_type === "DEVICE" &&
        /samsung\s*galaxy\s*s24\s*ultra/i.test(p.name) &&
        parseFloat(p.price_once_off) === 22999
    );
    expect(row).toBeDefined();
  });

  it("includes iPhone 15 128GB priced at R 18,999", () => {
    const row = zaProducts.find(
      (p) =>
        p.product_type === "DEVICE" &&
        /iphone\s*15\b/i.test(p.name) &&
        !/pro/i.test(p.name) &&
        parseFloat(p.price_once_off) === 18999
    );
    expect(row).toBeDefined();
  });

  it("includes Samsung Galaxy S24 256GB priced at R 16,999", () => {
    const row = zaProducts.find(
      (p) =>
        p.product_type === "DEVICE" &&
        /samsung\s*galaxy\s*s24\b/i.test(p.name) &&
        !/ultra/i.test(p.name) &&
        parseFloat(p.price_once_off) === 16999
    );
    expect(row).toBeDefined();
  });

  it("includes Samsung Galaxy A54 128GB priced at R 8,999", () => {
    const row = zaProducts.find(
      (p) =>
        p.product_type === "DEVICE" &&
        /samsung\s*galaxy\s*a54/i.test(p.name) &&
        parseFloat(p.price_once_off) === 8999
    );
    expect(row).toBeDefined();
  });

  it("includes iPhone 14 128GB priced at R 15,999", () => {
    const row = zaProducts.find(
      (p) =>
        p.product_type === "DEVICE" &&
        /iphone\s*14\b/i.test(p.name) &&
        parseFloat(p.price_once_off) === 15999
    );
    expect(row).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Seed: product_cache rows — plans
// ---------------------------------------------------------------------------

describe("Seed: product_cache plan rows (wireframe_product_detail)", () => {
  let client: Client;
  let zaPlans: ProductRow[];

  beforeAll(async () => {
    client = await getClient();
    const migrationSql = await findMigrationSql();
    await client.query(migrationSql);
    const seedSql = await findSeedSql();
    await client.query(seedSql);

    const result = await client.query<ProductRow>(
      `SELECT product_id, market_code, product_type, name,
              price_once_off::text, price_recurring::text, availability_status
       FROM product_cache
       WHERE market_code = 'ZA' AND product_type = 'PLAN'
       ORDER BY name`
    );
    zaPlans = result.rows;
  });

  afterAll(async () => {
    await client.end();
  });

  it("includes Vodacom Red 5GB plan at R 299/month", () => {
    const row = zaPlans.find(
      (p) =>
        /vodacom\s*red\s*5gb/i.test(p.name) &&
        parseFloat(p.price_recurring) === 299
    );
    expect(row).toBeDefined();
  });

  it("includes Unlimited 20GB plan at R 799/month", () => {
    const row = zaPlans.find(
      (p) =>
        /unlimited\s*20\s*gb/i.test(p.name) &&
        parseFloat(p.price_recurring) === 799
    );
    expect(row).toBeDefined();
  });

  it("includes Red Premium plan at R 1,299/month", () => {
    const row = zaPlans.find(
      (p) =>
        /red\s*premium/i.test(p.name) &&
        parseFloat(p.price_recurring) === 1299
    );
    expect(row).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Seed: full-reset idempotency
//
// ON CONFLICT DO NOTHING only skips inserts — it does NOT restore rows that
// were modified after the initial seed.  The acceptance criterion requires that
// re-running the seed script fully resets the demo data (upsert / DELETE-then-
// INSERT).  This test mutates a seed row and then verifies re-running the seed
// restores the canonical value.
// ---------------------------------------------------------------------------

describe("Seed: re-run fully resets demo data (not just no-error)", () => {
  let client: Client;

  beforeAll(async () => {
    client = await getClient();
    const migrationSql = await findMigrationSql();
    await client.query(migrationSql);
    const seedSql = await findSeedSql();
    await client.query(seedSql);
  });

  afterAll(async () => {
    await client.end();
  });

  it("restores a ZA market_config row after it is modified between runs", async () => {
    // Corrupt the ZA row with a wrong tax_label.
    await client.query(
      `UPDATE market_config SET tax_label = 'CORRUPTED' WHERE market_code = 'ZA'`
    );

    // Re-run the seed — a true reset seed must restore the canonical value.
    const seedSql = await findSeedSql();
    await client.query(seedSql);

    const result = await client.query<{ tax_label: string }>(
      `SELECT tax_label FROM market_config WHERE market_code = 'ZA'`
    );
    expect(result.rows[0].tax_label).toBe("VAT 15%");
  });

  it("restores a product_cache row after it is deleted between runs", async () => {
    // Delete all ZA products to simulate a wiped demo environment.
    await client.query(
      `DELETE FROM product_cache WHERE market_code = 'ZA'`
    );

    // Re-run the seed.
    const seedSql = await findSeedSql();
    await client.query(seedSql);

    const result = await client.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM product_cache WHERE market_code = 'ZA'`
    );
    expect(parseInt(result.rows[0].count, 10)).toBeGreaterThanOrEqual(6);
  });
});
