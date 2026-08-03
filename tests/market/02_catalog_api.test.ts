/**
 * Acceptance tests: GET /api/markets/{marketCode}/catalog
 *
 * Verifies the response shape defined in LLD section 5.2:
 *   - market block: marketCode, currency, locale, taxLabel, enabledPaymentMethods
 *   - catalog array with at least the seeded ZA products
 *
 * Acceptance criteria covered:
 *   - The GET /api/markets/{marketCode}/catalog endpoint returns a market block
 *     (marketCode, currency, locale, taxLabel, enabledPaymentMethods) alongside
 *     the catalog array as defined in LLD section 5.2.
 *   - The backend MarketContextModule resolves currency, locale, taxLabel,
 *     mobile_money_enabled, card_payment_enabled, and lite_mode_default from
 *     market_config for every catalog request per VAL-01.
 *   - Market configuration is maintainable through the market_config table
 *     without code changes (NFR-28) — a new market row yields a valid catalog
 *     response.
 */

import * as http from "http";
import * as path from "path";
import * as fs from "fs/promises";
import { Client } from "pg";
import { getClient } from "../migration/helpers";

// ---------------------------------------------------------------------------
// HTTP helper — avoids adding a test-only HTTP client dependency.
// ---------------------------------------------------------------------------

interface HttpResponse {
  statusCode: number;
  body: string;
}

function httpGet(url: string): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = "";
      res.on("data", (chunk: Buffer) => {
        body += chunk.toString();
      });
      res.on("end", () => {
        resolve({ statusCode: res.statusCode ?? 0, body });
      });
    });
    req.on("error", reject);
    req.setTimeout(10000, () => {
      req.destroy(new Error("Request timeout"));
    });
  });
}

// ---------------------------------------------------------------------------
// Server bootstrap — imports the Express app and starts it on an ephemeral
// port so tests are self-contained.
// ---------------------------------------------------------------------------

let server: http.Server;
let baseUrl: string;

beforeAll(async () => {
  // Run migration + seed so the DB is ready before the server starts.
  const client = await getClient();
  try {
    const migrationPath = path.resolve(process.cwd(), "db/migration.sql");
    const seedPath = path.resolve(process.cwd(), "db/seed.sql");
    const migration = await fs.readFile(migrationPath, "utf8");
    const seed = await fs.readFile(seedPath, "utf8");
    await client.query(migration);
    await client.query(seed);
  } finally {
    await client.end();
  }

  // Dynamic import — fails with a clear message until the module exists.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const appModule = require("../../src/server");
  const app = appModule.app ?? appModule.default;
  if (!app) {
    throw new Error(
      "Express app not exported from src/server. Expected `export { app }` or a default export."
    );
  }

  await new Promise<void>((resolve, reject) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
    server.on("error", reject);
  });

  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

// ---------------------------------------------------------------------------
// 200 happy-path — market ZA
// ---------------------------------------------------------------------------

describe("GET /api/markets/:marketCode/catalog — 200 happy path (ZA)", () => {
  let parsed: Record<string, unknown>;

  beforeAll(async () => {
    const res = await httpGet(`${baseUrl}/api/markets/ZA/catalog`);
    expect(res.statusCode).toBe(200);
    parsed = JSON.parse(res.body) as Record<string, unknown>;
  });

  it("returns HTTP 200", async () => {
    const res = await httpGet(`${baseUrl}/api/markets/ZA/catalog`);
    expect(res.statusCode).toBe(200);
  });

  it("response body contains a top-level 'market' object", () => {
    expect(parsed).toHaveProperty("market");
    expect(typeof parsed.market).toBe("object");
  });

  it("market.marketCode is 'ZA'", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(market.marketCode).toBe("ZA");
  });

  it("market.currency is 'ZAR'", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(market.currency).toBe("ZAR");
  });

  it("market.locale is 'en-ZA'", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(market.locale).toBe("en-ZA");
  });

  it("market.taxLabel is 'VAT'", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(market.taxLabel).toBe("VAT");
  });

  it("market.enabledPaymentMethods is an array", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(Array.isArray(market.enabledPaymentMethods)).toBe(true);
  });

  it("market.enabledPaymentMethods contains 'CARD_TOKEN' for ZA", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(market.enabledPaymentMethods as string[]).toContain("CARD_TOKEN");
  });

  it("market.enabledPaymentMethods does not contain 'MOBILE_MONEY' for ZA", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(market.enabledPaymentMethods as string[]).not.toContain(
      "MOBILE_MONEY"
    );
  });

  it("response body contains a top-level 'catalog' array", () => {
    expect(parsed).toHaveProperty("catalog");
    expect(Array.isArray(parsed.catalog)).toBe(true);
  });

  it("catalog array is non-empty for ZA (seeded products exist)", () => {
    const catalog = parsed.catalog as unknown[];
    expect(catalog.length).toBeGreaterThan(0);
  });

  it("each catalog item has a productId field", () => {
    const catalog = parsed.catalog as Record<string, unknown>[];
    catalog.forEach((item) => {
      expect(typeof item.productId).toBe("string");
      expect((item.productId as string).length).toBeGreaterThan(0);
    });
  });

  it("each catalog item has a productType field", () => {
    const catalog = parsed.catalog as Record<string, unknown>[];
    catalog.forEach((item) => {
      expect(typeof item.productType).toBe("string");
    });
  });

  it("each catalog item has a name field", () => {
    const catalog = parsed.catalog as Record<string, unknown>[];
    catalog.forEach((item) => {
      expect(typeof item.name).toBe("string");
    });
  });

  it("each catalog item has a price object with onceOff and currency fields", () => {
    const catalog = parsed.catalog as Record<string, unknown>[];
    catalog.forEach((item) => {
      expect(item).toHaveProperty("price");
      const price = item.price as Record<string, unknown>;
      expect(typeof price.onceOff).toBe("number");
      expect(price.currency).toBe("ZAR");
    });
  });

  it("catalog contains the seeded iPhone 15 device for ZA", () => {
    const catalog = parsed.catalog as Record<string, unknown>[];
    const iphone = catalog.find((p) => p.productId === "prod_device_iphone15");
    expect(iphone).toBeDefined();
    expect((iphone as Record<string, unknown>).name).toBe("iPhone 15");
  });

  it("catalog items for ZA do not include products seeded for TZ", () => {
    const catalog = parsed.catalog as Record<string, unknown>[];
    const tzProduct = catalog.find(
      (p) => p.productId === "prod_device_iphone15_tz"
    );
    expect(tzProduct).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 200 happy-path — market TZ (mobile money enabled)
// ---------------------------------------------------------------------------

describe("GET /api/markets/:marketCode/catalog — 200 happy path (TZ)", () => {
  it("returns market.enabledPaymentMethods containing MOBILE_MONEY for TZ", async () => {
    const res = await httpGet(`${baseUrl}/api/markets/TZ/catalog`);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const market = body.market as Record<string, unknown>;
    expect(market.enabledPaymentMethods as string[]).toContain("MOBILE_MONEY");
  });

  it("returns market.currency as TZS for TZ", async () => {
    const res = await httpGet(`${baseUrl}/api/markets/TZ/catalog`);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const market = body.market as Record<string, unknown>;
    expect(market.currency).toBe("TZS");
  });

  it("catalog contains only TZ-scoped products, not ZA products", async () => {
    const res = await httpGet(`${baseUrl}/api/markets/TZ/catalog`);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const catalog = body.catalog as Record<string, unknown>[];
    const zaProduct = catalog.find(
      (p) => p.productId === "prod_device_iphone15"
    );
    expect(zaProduct).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// VAL-01: unknown market code → 404
// ---------------------------------------------------------------------------

describe("GET /api/markets/:marketCode/catalog — VAL-01 unknown market", () => {
  it("returns HTTP 404 for a market code not present in market_config", async () => {
    const res = await httpGet(`${baseUrl}/api/markets/XX_NONEXISTENT/catalog`);
    expect(res.statusCode).toBe(404);
  });

  it("returns an error body with an errorCode field for an unknown market", async () => {
    const res = await httpGet(`${baseUrl}/api/markets/XX_NONEXISTENT/catalog`);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(typeof body.errorCode).toBe("string");
    expect((body.errorCode as string).length).toBeGreaterThan(0);
  });

  it("returns an error body with a message field for an unknown market", async () => {
    const res = await httpGet(`${baseUrl}/api/markets/XX_NONEXISTENT/catalog`);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(typeof body.message).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// NFR-28: new market added via DB row only — no code change required
// ---------------------------------------------------------------------------

describe("GET /api/markets/:marketCode/catalog — NFR-28 data-driven new market", () => {
  let dbClient: Client;

  beforeAll(async () => {
    dbClient = await getClient();
    await dbClient.query(`
      INSERT INTO market_config
        (market_code, market_name, locale_code, currency_code, tax_label,
         mobile_money_enabled, card_payment_enabled, lite_mode_default)
      VALUES ('KE', 'Kenya Demo', 'en-KE', 'KES', 'VAT', TRUE, TRUE, FALSE)
      ON CONFLICT (market_code) DO NOTHING
    `);
    await dbClient.query(`
      INSERT INTO product_cache
        (product_id, market_code, product_type, name, price_once_off,
         price_recurring, availability_status, metadata_json)
      VALUES ('sim_ke_basic', 'KE', 'SIM', 'Kenya SIM', 0.00, 0.00, 'AVAILABLE', '{}'::jsonb)
      ON CONFLICT (product_id) DO NOTHING
    `);
  });

  afterAll(async () => {
    await dbClient.query(
      `DELETE FROM product_cache WHERE market_code = 'KE'`
    );
    await dbClient.query(
      `DELETE FROM market_config WHERE market_code = 'KE'`
    );
    await dbClient.end();
  });

  it("returns HTTP 200 for the newly-inserted KE market without any code change", async () => {
    const res = await httpGet(`${baseUrl}/api/markets/KE/catalog`);
    expect(res.statusCode).toBe(200);
  });

  it("returns market.currency as KES for KE", async () => {
    const res = await httpGet(`${baseUrl}/api/markets/KE/catalog`);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const market = body.market as Record<string, unknown>;
    expect(market.currency).toBe("KES");
  });

  it("returns MOBILE_MONEY in enabledPaymentMethods for KE", async () => {
    const res = await httpGet(`${baseUrl}/api/markets/KE/catalog`);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const market = body.market as Record<string, unknown>;
    expect(market.enabledPaymentMethods as string[]).toContain("MOBILE_MONEY");
  });
});

// ---------------------------------------------------------------------------
// ?category query parameter — catalog is filtered by category
// ---------------------------------------------------------------------------

describe("GET /api/markets/:marketCode/catalog?category=devices", () => {
  it("returns only DEVICE products when category=devices is specified", async () => {
    const res = await httpGet(
      `${baseUrl}/api/markets/ZA/catalog?category=devices`
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const catalog = body.catalog as Record<string, unknown>[];
    // Every returned item must be a DEVICE type.
    catalog.forEach((item) => {
      expect(item.productType).toBe("DEVICE");
    });
  });

  it("returns only PLAN products when category=plans is specified", async () => {
    const res = await httpGet(
      `${baseUrl}/api/markets/ZA/catalog?category=plans`
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const catalog = body.catalog as Record<string, unknown>[];
    catalog.forEach((item) => {
      expect(item.productType).toBe("PLAN");
    });
  });
});

// ---------------------------------------------------------------------------
// Response shape does not leak internal DB fields
// ---------------------------------------------------------------------------

describe("GET /api/markets/:marketCode/catalog — response shape", () => {
  it("does not expose raw DB columns such as price_once_off in catalog items", async () => {
    const res = await httpGet(`${baseUrl}/api/markets/ZA/catalog`);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const catalog = body.catalog as Record<string, unknown>[];
    catalog.forEach((item) => {
      expect(item).not.toHaveProperty("price_once_off");
      expect(item).not.toHaveProperty("price_recurring");
      expect(item).not.toHaveProperty("metadata_json");
    });
  });

  it("does not expose raw DB columns such as locale_code or mobile_money_enabled in market block", async () => {
    const res = await httpGet(`${baseUrl}/api/markets/ZA/catalog`);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const market = body.market as Record<string, unknown>;
    expect(market).not.toHaveProperty("locale_code");
    expect(market).not.toHaveProperty("mobile_money_enabled");
    expect(market).not.toHaveProperty("card_payment_enabled");
  });
});
