/**
 * Acceptance tests: MarketContextService resolves market configuration from
 * the market_config table and enforces VAL-01 for all catalog and checkout
 * requests.
 *
 * Acceptance criteria covered:
 *   - The backend MarketContextModule resolves currency, locale, taxLabel,
 *     mobile_money_enabled, card_payment_enabled, and lite_mode_default from
 *     market_config for every catalog and checkout request per VAL-01.
 *   - Market configuration is maintainable through the market_config table
 *     without code changes per NFR-28.
 */

import * as path from "path";
import * as fs from "fs/promises";
import { Client } from "pg";
import { getClient } from "../migration/helpers";

async function runMigrationAndSeed(client: Client): Promise<void> {
  const migrationPath = path.resolve(process.cwd(), "db/migration.sql");
  const seedPath = path.resolve(process.cwd(), "db/seed.sql");
  const migration = await fs.readFile(migrationPath, "utf8");
  const seed = await fs.readFile(seedPath, "utf8");
  await client.query(migration);
  await client.query(seed);
}

// ---------------------------------------------------------------------------
// Resolved shape that MarketContextService must return
// ---------------------------------------------------------------------------

interface MarketContext {
  marketCode: string;
  currency: string;
  locale: string;
  taxLabel: string;
  enabledPaymentMethods: string[];
  liteModeDefault: boolean;
}

// ---------------------------------------------------------------------------
// Minimal contract: the service module must export a factory or a class whose
// instance exposes `resolveMarket(marketCode: string): Promise<MarketContext>`.
// The import path matches the module location mandated by the LLD module
// structure (src/market/marketContextService.ts).
// ---------------------------------------------------------------------------

let resolveMarket: (marketCode: string) => Promise<MarketContext>;

beforeAll(async () => {
  // Dynamic import so the test suite can be collected even before the module
  // exists — the actual failure happens inside the test that calls it.
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require("../../src/market/marketContextService");
    const ServiceClass = mod.MarketContextService ?? mod.default;
    if (typeof ServiceClass === "function") {
      const instance = new ServiceClass();
      resolveMarket = instance.resolveMarket.bind(instance);
    } else if (typeof mod.resolveMarket === "function") {
      resolveMarket = mod.resolveMarket;
    } else {
      throw new Error(
        "MarketContextService export not found at src/market/marketContextService"
      );
    }
  } catch (err) {
    // Assign a function that always rejects, so every test that calls it fails
    // with a clear message rather than a cryptic undefined error.
    resolveMarket = async () => {
      throw new Error(
        `MarketContextService not yet implemented: ${(err as Error).message}`
      );
    };
  }
});

// ---------------------------------------------------------------------------
// Database-level fixture: seed a test market directly so NFR-28 (no code
// change for new markets) can be verified independently of the seed file.
// ---------------------------------------------------------------------------

describe("MarketContextService: resolves all required fields from market_config", () => {
  let client: Client;

  beforeAll(async () => {
    client = await getClient();
    await runMigrationAndSeed(client);
  });

  afterAll(async () => {
    await client.end();
  });

  it("resolves currency for market ZA", async () => {
    const ctx = await resolveMarket("ZA");
    expect(ctx.currency).toBe("ZAR");
  });

  it("resolves locale for market ZA", async () => {
    const ctx = await resolveMarket("ZA");
    expect(ctx.locale).toBe("en-ZA");
  });

  it("resolves taxLabel for market ZA", async () => {
    const ctx = await resolveMarket("ZA");
    expect(ctx.taxLabel).toBe("VAT");
  });

  it("resolves liteModeDefault as false for market ZA", async () => {
    const ctx = await resolveMarket("ZA");
    expect(ctx.liteModeDefault).toBe(false);
  });

  it("resolves enabledPaymentMethods and includes CARD_TOKEN for market ZA (card_payment_enabled=true)", async () => {
    const ctx = await resolveMarket("ZA");
    expect(ctx.enabledPaymentMethods).toContain("CARD_TOKEN");
  });

  it("does not include MOBILE_MONEY for market ZA when mobile_money_enabled=false", async () => {
    const ctx = await resolveMarket("ZA");
    expect(ctx.enabledPaymentMethods).not.toContain("MOBILE_MONEY");
  });

  it("includes MOBILE_MONEY for market TZ (mobile_money_enabled=true)", async () => {
    const ctx = await resolveMarket("TZ");
    expect(ctx.enabledPaymentMethods).toContain("MOBILE_MONEY");
  });

  it("includes CARD_TOKEN for market TZ (card_payment_enabled=true)", async () => {
    const ctx = await resolveMarket("TZ");
    expect(ctx.enabledPaymentMethods).toContain("CARD_TOKEN");
  });

  it("resolves liteModeDefault as true for market TZ", async () => {
    const ctx = await resolveMarket("TZ");
    expect(ctx.liteModeDefault).toBe(true);
  });

  it("resolves taxLabel as IVA for market MZ", async () => {
    const ctx = await resolveMarket("MZ");
    expect(ctx.taxLabel).toBe("IVA");
  });

  it("returns the marketCode in the resolved context", async () => {
    const ctx = await resolveMarket("ZA");
    expect(ctx.marketCode).toBe("ZA");
  });
});

describe("MarketContextService: VAL-01 — rejects unknown market codes", () => {
  it("throws or rejects for a market code that does not exist in market_config", async () => {
    await expect(resolveMarket("XX_NONEXISTENT")).rejects.toThrow();
  });

  it("throws or rejects for an empty string market code", async () => {
    await expect(resolveMarket("")).rejects.toThrow();
  });
});

describe("MarketContextService: NFR-28 — new market row picked up without code change", () => {
  let client: Client;

  beforeAll(async () => {
    client = await getClient();
    await runMigrationAndSeed(client);

    // Insert a brand-new market purely via SQL — no code change.
    await client.query(`
      INSERT INTO market_config
        (market_code, market_name, locale_code, currency_code, tax_label,
         mobile_money_enabled, card_payment_enabled, lite_mode_default)
      VALUES ('CD', 'DRC Demo', 'fr-CD', 'CDF', 'TVA', TRUE, FALSE, TRUE)
      ON CONFLICT (market_code) DO NOTHING
    `);
  });

  afterAll(async () => {
    await client.query(
      `DELETE FROM market_config WHERE market_code = 'CD'`
    );
    await client.end();
  });

  it("resolves the newly-inserted CD market without any code change", async () => {
    const ctx = await resolveMarket("CD");
    expect(ctx.currency).toBe("CDF");
    expect(ctx.locale).toBe("fr-CD");
    expect(ctx.taxLabel).toBe("TVA");
    expect(ctx.liteModeDefault).toBe(true);
  });

  it("includes MOBILE_MONEY but not CARD_TOKEN for the CD market (mobile=true, card=false)", async () => {
    const ctx = await resolveMarket("CD");
    expect(ctx.enabledPaymentMethods).toContain("MOBILE_MONEY");
    expect(ctx.enabledPaymentMethods).not.toContain("CARD_TOKEN");
  });
});
