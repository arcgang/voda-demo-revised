/**
 * Acceptance tests: GET /api/products/:productId/bundle-options
 *
 * Acceptance criteria covered (LLD §5, task scope):
 *   - 200: device row resolved from product_cache (product_type = 'DEVICE')
 *     and market_code, returns correct device, plans, addons, activationFee,
 *     and market blocks with the exact field names and primitive types from
 *     the spec.
 *   - device.color comes from metadata_json; when absent it is null.
 *   - device.imageUrl comes from metadata_json; when absent it is null.
 *   - plans: all PLAN rows for the market, each with id, name, description,
 *     priceMonthly.
 *   - addons: rows with product_type IN ('BUNDLES','ACCESSORY') and
 *     price_recurring > 0 for the market, each with id, name, description,
 *     priceMonthly, defaultChecked.
 *   - market block: currencyCode, taxLabel, taxRate (15% = 0.15 for ZA/ZAR).
 *   - 404 when productId is not found in product_cache.
 *   - 404 when productId exists but product_type is not DEVICE.
 *   - 400 when market_code query parameter refers to an unknown market.
 *   - market_code can alternatively be resolved from session context (header
 *     x-market-code) when the query parameter is absent.
 *   - Response never exposes raw DB column names (product_id, price_once_off,
 *     market_code, metadata_json, etc.).
 *   - Error responses use the standard error envelope {errorCode, message}.
 */

import * as http from "http";
import * as path from "path";
import * as fs from "fs/promises";
import { Client } from "pg";
import { getClient } from "../../migration/helpers";

// ---------------------------------------------------------------------------
// HTTP helper
// ---------------------------------------------------------------------------

interface HttpResponse {
  statusCode: number;
  body: string;
}

function httpGet(url: string, headers?: Record<string, string>): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers: headers ?? {} }, (res) => {
      let body = "";
      res.on("data", (chunk: Buffer) => { body += chunk.toString(); });
      res.on("end", () => { resolve({ statusCode: res.statusCode ?? 0, body }); });
    });
    req.on("error", reject);
    req.setTimeout(10000, () => { req.destroy(new Error("Request timeout")); });
  });
}

// ---------------------------------------------------------------------------
// Server bootstrap
// ---------------------------------------------------------------------------

let server: http.Server;
let baseUrl: string;

beforeAll(async () => {
  const client = await getClient();
  try {
    const migrationSql = await fs.readFile(
      path.resolve(process.cwd(), "db/migration.sql"),
      "utf8"
    );
    const seedSql = await fs.readFile(
      path.resolve(process.cwd(), "db/seed.sql"),
      "utf8"
    );
    await client.query(migrationSql);
    await client.query(seedSql);
  } finally {
    await client.end();
  }

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const appModule = require("../../../src/server");
  const app = appModule.app ?? appModule.default;
  if (!app) {
    throw new Error(
      "App not exported from src/server. Expected `export { app }` or a default export."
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
// Seed helpers for isolated test records
// ---------------------------------------------------------------------------

let seedClient: Client;

beforeAll(async () => {
  seedClient = await getClient();

  // Seed a DEVICE product that has both color and imageUrl in metadata_json
  await seedClient.query(`
    INSERT INTO product_cache
      (product_id, market_code, product_type, name,
       price_once_off, price_recurring, availability_status, metadata_json)
    VALUES
      ('test_device_bundle_za', 'ZA', 'DEVICE', 'Test Device Pro',
       24999.00, 0.00, 'AVAILABLE',
       '{"color":"Midnight Black","imageUrl":"/images/test-device.png","badges":["5G"]}'::jsonb)
    ON CONFLICT (product_id) DO NOTHING
  `);

  // Seed a non-DEVICE product (PLAN) — used to assert 404 on wrong type
  await seedClient.query(`
    INSERT INTO product_cache
      (product_id, market_code, product_type, name,
       price_once_off, price_recurring, availability_status, metadata_json)
    VALUES
      ('test_plan_not_device', 'ZA', 'PLAN', 'Test Plan Only',
       0.00, 499.00, 'AVAILABLE', '{}'::jsonb)
    ON CONFLICT (product_id) DO NOTHING
  `);

  // Seed a BUNDLES addon with price_recurring > 0 (should appear in addons)
  await seedClient.query(`
    INSERT INTO product_cache
      (product_id, market_code, product_type, name,
       price_once_off, price_recurring, availability_status, metadata_json)
    VALUES
      ('test_bundle_recurring_za', 'ZA', 'BUNDLES', 'Test Recurring Bundle',
       0.00, 99.00, 'AVAILABLE',
       '{"description":"Extra 5GB roaming data monthly"}'::jsonb)
    ON CONFLICT (product_id) DO NOTHING
  `);

  // Seed an ACCESSORY with price_recurring > 0 (should appear in addons)
  await seedClient.query(`
    INSERT INTO product_cache
      (product_id, market_code, product_type, name,
       price_once_off, price_recurring, availability_status, metadata_json)
    VALUES
      ('test_accessory_recurring_za', 'ZA', 'ACCESSORY', 'Test Recurring Accessory',
       0.00, 49.00, 'AVAILABLE',
       '{"description":"Monthly device insurance"}'::jsonb)
    ON CONFLICT (product_id) DO NOTHING
  `);

  // Seed a BUNDLES row with price_recurring = 0 (must NOT appear in addons)
  await seedClient.query(`
    INSERT INTO product_cache
      (product_id, market_code, product_type, name,
       price_once_off, price_recurring, availability_status, metadata_json)
    VALUES
      ('test_bundle_zero_recurring_za', 'ZA', 'BUNDLES', 'Once-Off Bundle',
       199.00, 0.00, 'AVAILABLE', '{}'::jsonb)
    ON CONFLICT (product_id) DO NOTHING
  `);

  // Seed a DEVICE with no color or imageUrl in metadata_json
  await seedClient.query(`
    INSERT INTO product_cache
      (product_id, market_code, product_type, name,
       price_once_off, price_recurring, availability_status, metadata_json)
    VALUES
      ('test_device_no_metadata_za', 'ZA', 'DEVICE', 'Basic Device',
       9999.00, 0.00, 'AVAILABLE', '{}'::jsonb)
    ON CONFLICT (product_id) DO NOTHING
  `);

  // Seed a TZ DEVICE (to verify market isolation)
  await seedClient.query(`
    INSERT INTO product_cache
      (product_id, market_code, product_type, name,
       price_once_off, price_recurring, availability_status, metadata_json)
    VALUES
      ('test_device_tz', 'TZ', 'DEVICE', 'TZ Device',
       50000000.00, 0.00, 'AVAILABLE', '{}'::jsonb)
    ON CONFLICT (product_id) DO NOTHING
  `);
});

afterAll(async () => {
  await seedClient.query(`
    DELETE FROM product_cache
    WHERE product_id IN (
      'test_device_bundle_za',
      'test_plan_not_device',
      'test_bundle_recurring_za',
      'test_accessory_recurring_za',
      'test_bundle_zero_recurring_za',
      'test_device_no_metadata_za',
      'test_device_tz'
    )
  `);
  await seedClient.end();
});

// ---------------------------------------------------------------------------
// HTTP 200 — happy path, seeded DEVICE with market_code=ZA
// ---------------------------------------------------------------------------

describe("GET /api/products/:productId/bundle-options — 200 happy path (ZA device)", () => {
  let parsed: Record<string, unknown>;

  beforeAll(async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_device_bundle_za/bundle-options?market_code=ZA`
    );
    expect(res.statusCode).toBe(200);
    parsed = JSON.parse(res.body) as Record<string, unknown>;
  });

  // ── top-level keys ─────────────────────────────────────────────────────────

  it("response contains a device object", () => {
    expect(parsed).toHaveProperty("device");
    expect(typeof parsed.device).toBe("object");
    expect(parsed.device).not.toBeNull();
  });

  it("response contains a plans array", () => {
    expect(parsed).toHaveProperty("plans");
    expect(Array.isArray(parsed.plans)).toBe(true);
  });

  it("response contains an addons array", () => {
    expect(parsed).toHaveProperty("addons");
    expect(Array.isArray(parsed.addons)).toBe(true);
  });

  it("response contains an activationFee number", () => {
    expect(parsed).toHaveProperty("activationFee");
    expect(typeof parsed.activationFee).toBe("number");
  });

  it("response contains a market object", () => {
    expect(parsed).toHaveProperty("market");
    expect(typeof parsed.market).toBe("object");
    expect(parsed.market).not.toBeNull();
  });

  // ── device fields ──────────────────────────────────────────────────────────

  it("device.id is the requested productId", () => {
    const device = parsed.device as Record<string, unknown>;
    expect(device.id).toBe("test_device_bundle_za");
  });

  it("device.name is 'Test Device Pro'", () => {
    const device = parsed.device as Record<string, unknown>;
    expect(device.name).toBe("Test Device Pro");
  });

  it("device.priceOnceOff is 24999", () => {
    const device = parsed.device as Record<string, unknown>;
    expect(device.priceOnceOff).toBe(24999);
  });

  it("device.color is 'Midnight Black' (from metadata_json)", () => {
    const device = parsed.device as Record<string, unknown>;
    expect(device.color).toBe("Midnight Black");
  });

  it("device.imageUrl is '/images/test-device.png' (from metadata_json)", () => {
    const device = parsed.device as Record<string, unknown>;
    expect(device.imageUrl).toBe("/images/test-device.png");
  });

  // ── device field types ─────────────────────────────────────────────────────

  it("device.id is a non-empty string", () => {
    const device = parsed.device as Record<string, unknown>;
    expect(typeof device.id).toBe("string");
    expect((device.id as string).length).toBeGreaterThan(0);
  });

  it("device.name is a non-empty string", () => {
    const device = parsed.device as Record<string, unknown>;
    expect(typeof device.name).toBe("string");
    expect((device.name as string).length).toBeGreaterThan(0);
  });

  it("device.priceOnceOff is a non-negative number", () => {
    const device = parsed.device as Record<string, unknown>;
    expect(typeof device.priceOnceOff).toBe("number");
    expect(device.priceOnceOff as number).toBeGreaterThanOrEqual(0);
  });

  // ── plans ──────────────────────────────────────────────────────────────────

  it("plans array contains at least 3 seeded ZA plans (Red 5GB, Unlimited 20GB, Red Premium)", () => {
    const plans = parsed.plans as unknown[];
    expect(plans.length).toBeGreaterThanOrEqual(3);
  });

  it("each plan has id as a non-empty string", () => {
    const plans = parsed.plans as Record<string, unknown>[];
    for (const plan of plans) {
      expect(typeof plan.id).toBe("string");
      expect((plan.id as string).length).toBeGreaterThan(0);
    }
  });

  it("each plan has name as a non-empty string", () => {
    const plans = parsed.plans as Record<string, unknown>[];
    for (const plan of plans) {
      expect(typeof plan.name).toBe("string");
      expect((plan.name as string).length).toBeGreaterThan(0);
    }
  });

  it("each plan has description as a string", () => {
    const plans = parsed.plans as Record<string, unknown>[];
    for (const plan of plans) {
      expect(typeof plan.description).toBe("string");
    }
  });

  it("each plan has priceMonthly as a non-negative number", () => {
    const plans = parsed.plans as Record<string, unknown>[];
    for (const plan of plans) {
      expect(typeof plan.priceMonthly).toBe("number");
      expect(plan.priceMonthly as number).toBeGreaterThanOrEqual(0);
    }
  });

  it("plans include seeded 'plan_red_5gb' with priceMonthly=299", () => {
    const plans = parsed.plans as Record<string, unknown>[];
    const match = plans.find((p) => p.id === "plan_red_5gb");
    expect(match).toBeDefined();
    expect((match as Record<string, unknown>).priceMonthly).toBe(299);
  });

  it("plans include seeded 'plan_unlimited_20gb' with priceMonthly=799", () => {
    const plans = parsed.plans as Record<string, unknown>[];
    const match = plans.find((p) => p.id === "plan_unlimited_20gb");
    expect(match).toBeDefined();
    expect((match as Record<string, unknown>).priceMonthly).toBe(799);
  });

  it("plans include seeded 'plan_red_premium' with priceMonthly=1299", () => {
    const plans = parsed.plans as Record<string, unknown>[];
    const match = plans.find((p) => p.id === "plan_red_premium");
    expect(match).toBeDefined();
    expect((match as Record<string, unknown>).priceMonthly).toBe(1299);
  });

  it("plans do not include TZ-only products", () => {
    const plans = parsed.plans as Record<string, unknown>[];
    const tzPlan = plans.find((p) => p.id === "plan_basic_tz");
    expect(tzPlan).toBeUndefined();
  });

  // ── addons ─────────────────────────────────────────────────────────────────

  it("each addon has id as a non-empty string", () => {
    const addons = parsed.addons as Record<string, unknown>[];
    for (const addon of addons) {
      expect(typeof addon.id).toBe("string");
      expect((addon.id as string).length).toBeGreaterThan(0);
    }
  });

  it("each addon has name as a non-empty string", () => {
    const addons = parsed.addons as Record<string, unknown>[];
    for (const addon of addons) {
      expect(typeof addon.name).toBe("string");
      expect((addon.name as string).length).toBeGreaterThan(0);
    }
  });

  it("each addon has description as a string", () => {
    const addons = parsed.addons as Record<string, unknown>[];
    for (const addon of addons) {
      expect(typeof addon.description).toBe("string");
    }
  });

  it("each addon has priceMonthly as a positive number", () => {
    const addons = parsed.addons as Record<string, unknown>[];
    for (const addon of addons) {
      expect(typeof addon.priceMonthly).toBe("number");
      expect(addon.priceMonthly as number).toBeGreaterThan(0);
    }
  });

  it("each addon has defaultChecked as a boolean", () => {
    const addons = parsed.addons as Record<string, unknown>[];
    for (const addon of addons) {
      expect(typeof addon.defaultChecked).toBe("boolean");
    }
  });

  it("addons include the seeded BUNDLES product with price_recurring=99", () => {
    const addons = parsed.addons as Record<string, unknown>[];
    const match = addons.find((a) => a.id === "test_bundle_recurring_za");
    expect(match).toBeDefined();
    expect((match as Record<string, unknown>).priceMonthly).toBe(99);
  });

  it("addons include the seeded ACCESSORY product with price_recurring=49", () => {
    const addons = parsed.addons as Record<string, unknown>[];
    const match = addons.find((a) => a.id === "test_accessory_recurring_za");
    expect(match).toBeDefined();
    expect((match as Record<string, unknown>).priceMonthly).toBe(49);
  });

  it("addons do NOT include the once-off BUNDLES product (price_recurring=0)", () => {
    const addons = parsed.addons as Record<string, unknown>[];
    const zeroRecurring = addons.find(
      (a) => a.id === "test_bundle_zero_recurring_za"
    );
    expect(zeroRecurring).toBeUndefined();
  });

  it("addons do NOT include DEVICE products", () => {
    const addons = parsed.addons as Record<string, unknown>[];
    for (const addon of addons) {
      // device rows have product_type DEVICE and price_recurring=0,
      // so they must never appear in addons
      expect(addon.id).not.toBe("test_device_bundle_za");
    }
  });

  it("addons do NOT include PLAN products", () => {
    const addons = parsed.addons as Record<string, unknown>[];
    for (const addon of addons) {
      expect(addon.id).not.toBe("test_plan_not_device");
    }
  });

  // ── market fields ──────────────────────────────────────────────────────────

  it("market.currencyCode is 'ZAR' for market_code=ZA", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(market.currencyCode).toBe("ZAR");
  });

  it("market.taxLabel is 'VAT' for market_code=ZA", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(market.taxLabel).toBe("VAT");
  });

  it("market.taxRate is 0.15 for ZA/ZAR", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(market.taxRate).toBe(0.15);
  });

  it("market.currencyCode is a non-empty string", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(typeof market.currencyCode).toBe("string");
    expect((market.currencyCode as string).length).toBeGreaterThan(0);
  });

  it("market.taxLabel is a non-empty string", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(typeof market.taxLabel).toBe("string");
    expect((market.taxLabel as string).length).toBeGreaterThan(0);
  });

  it("market.taxRate is a number between 0 and 1", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(typeof market.taxRate).toBe("number");
    expect(market.taxRate as number).toBeGreaterThanOrEqual(0);
    expect(market.taxRate as number).toBeLessThanOrEqual(1);
  });

  // ── activationFee ──────────────────────────────────────────────────────────

  it("activationFee is 149 for market_code=ZA", () => {
    expect(parsed.activationFee).toBe(149);
  });
});

// ---------------------------------------------------------------------------
// Absent metadata fields → null (not undefined, not missing)
// ---------------------------------------------------------------------------

describe("GET /api/products/:productId/bundle-options — device with no color/imageUrl in metadata", () => {
  let device: Record<string, unknown>;

  beforeAll(async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_device_no_metadata_za/bundle-options?market_code=ZA`
    );
    expect(res.statusCode).toBe(200);
    const parsed = JSON.parse(res.body) as Record<string, unknown>;
    device = parsed.device as Record<string, unknown>;
  });

  it("device.color is null when absent from metadata_json", () => {
    expect(device.color).toBeNull();
  });

  it("device.imageUrl is null when absent from metadata_json", () => {
    expect(device.imageUrl).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Market isolation — TZ device returns TZ plans, not ZA plans
// ---------------------------------------------------------------------------

describe("GET /api/products/:productId/bundle-options — market isolation (TZ)", () => {
  let parsed: Record<string, unknown>;

  beforeAll(async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_device_tz/bundle-options?market_code=TZ`
    );
    expect(res.statusCode).toBe(200);
    parsed = JSON.parse(res.body) as Record<string, unknown>;
  });

  it("market.currencyCode is 'TZS' for market_code=TZ", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(market.currencyCode).toBe("TZS");
  });

  it("plans include only TZ-scoped plan rows and not ZA plan rows", () => {
    const plans = parsed.plans as Record<string, unknown>[];
    const zaOnlyPlan = plans.find((p) => p.id === "plan_unlimited_20gb");
    expect(zaOnlyPlan).toBeUndefined();
  });

  it("plans include the seeded TZ plan 'plan_basic_tz'", () => {
    const plans = parsed.plans as Record<string, unknown>[];
    const tzPlan = plans.find((p) => p.id === "plan_basic_tz");
    expect(tzPlan).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// market_code resolved from session context (x-market-code header)
// when query param is absent
// ---------------------------------------------------------------------------

describe("GET /api/products/:productId/bundle-options — market_code from session context header", () => {
  it("returns HTTP 200 when market_code is absent from query but present as x-market-code header", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_device_bundle_za/bundle-options`,
      { "x-market-code": "ZA" }
    );
    expect(res.statusCode).toBe(200);
  });

  it("resolves the correct market when using x-market-code header", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_device_bundle_za/bundle-options`,
      { "x-market-code": "ZA" }
    );
    const parsed = JSON.parse(res.body) as Record<string, unknown>;
    const market = parsed.market as Record<string, unknown>;
    expect(market.currencyCode).toBe("ZAR");
  });
});

// ---------------------------------------------------------------------------
// 404 — productId not found
// ---------------------------------------------------------------------------

describe("GET /api/products/:productId/bundle-options — 404 product not found", () => {
  it("returns HTTP 404 when productId does not exist in product_cache", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/product-does-not-exist-xyz/bundle-options?market_code=ZA`
    );
    expect(res.statusCode).toBe(404);
  });

  it("returns standard error envelope with errorCode for unknown productId", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/product-does-not-exist-xyz/bundle-options?market_code=ZA`
    );
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(typeof body.errorCode).toBe("string");
    expect((body.errorCode as string).length).toBeGreaterThan(0);
  });

  it("returns standard error envelope with message for unknown productId", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/product-does-not-exist-xyz/bundle-options?market_code=ZA`
    );
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(typeof body.message).toBe("string");
  });

  it("does not leak a stack trace in the 404 error body", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/product-does-not-exist-xyz/bundle-options?market_code=ZA`
    );
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body).not.toHaveProperty("stack");
  });
});

// ---------------------------------------------------------------------------
// 404 — productId found but product_type is not DEVICE
// ---------------------------------------------------------------------------

describe("GET /api/products/:productId/bundle-options — 404 when product_type != DEVICE", () => {
  it("returns HTTP 404 when productId exists but has product_type PLAN", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_plan_not_device/bundle-options?market_code=ZA`
    );
    expect(res.statusCode).toBe(404);
  });

  it("returns standard error envelope for non-DEVICE product", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_plan_not_device/bundle-options?market_code=ZA`
    );
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(typeof body.errorCode).toBe("string");
    expect(typeof body.message).toBe("string");
  });

  it("does not return 200 for a PLAN product_type", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_plan_not_device/bundle-options?market_code=ZA`
    );
    expect(res.statusCode).not.toBe(200);
  });
});

// ---------------------------------------------------------------------------
// 400 — unknown market_code
// ---------------------------------------------------------------------------

describe("GET /api/products/:productId/bundle-options — 400 unknown market_code", () => {
  it("returns HTTP 400 when market_code is not in market_config", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_device_bundle_za/bundle-options?market_code=XX_UNKNOWN`
    );
    expect(res.statusCode).toBe(400);
  });

  it("returns standard error envelope with errorCode for unknown market_code", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_device_bundle_za/bundle-options?market_code=XX_UNKNOWN`
    );
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(typeof body.errorCode).toBe("string");
    expect((body.errorCode as string).length).toBeGreaterThan(0);
  });

  it("returns standard error envelope with message for unknown market_code", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_device_bundle_za/bundle-options?market_code=XX_UNKNOWN`
    );
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(typeof body.message).toBe("string");
  });

  it("does not leak a stack trace in the 400 error body", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_device_bundle_za/bundle-options?market_code=XX_UNKNOWN`
    );
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body).not.toHaveProperty("stack");
  });
});

// ---------------------------------------------------------------------------
// 400 — market_code absent and no session context header
// ---------------------------------------------------------------------------

describe("GET /api/products/:productId/bundle-options — 400 when no market context resolvable", () => {
  it("returns HTTP 400 when both market_code query param and x-market-code header are absent", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_device_bundle_za/bundle-options`
    );
    expect(res.statusCode).toBe(400);
  });

  it("returns standard error envelope when market_code cannot be resolved", async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_device_bundle_za/bundle-options`
    );
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(typeof body.errorCode).toBe("string");
    expect(typeof body.message).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// Response does NOT expose raw DB column names
// ---------------------------------------------------------------------------

describe("GET /api/products/:productId/bundle-options — no raw DB columns in response", () => {
  let parsed: Record<string, unknown>;

  beforeAll(async () => {
    const res = await httpGet(
      `${baseUrl}/api/products/test_device_bundle_za/bundle-options?market_code=ZA`
    );
    expect(res.statusCode).toBe(200);
    parsed = JSON.parse(res.body) as Record<string, unknown>;
  });

  it("does not expose 'product_id' on device object", () => {
    expect(parsed.device).not.toHaveProperty("product_id");
  });

  it("does not expose 'price_once_off' on device object", () => {
    expect(parsed.device).not.toHaveProperty("price_once_off");
  });

  it("does not expose 'price_recurring' on plan entries", () => {
    const plans = parsed.plans as Record<string, unknown>[];
    if (plans.length > 0) {
      expect(plans[0]).not.toHaveProperty("price_recurring");
    }
  });

  it("does not expose 'metadata_json' on device object", () => {
    expect(parsed.device).not.toHaveProperty("metadata_json");
  });

  it("does not expose 'currency_code' (raw DB column) on market object", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(market).not.toHaveProperty("currency_code");
  });

  it("does not expose 'tax_label' (raw DB column) on market object", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(market).not.toHaveProperty("tax_label");
  });

  it("does not expose 'market_code' as a key in the market block", () => {
    const market = parsed.market as Record<string, unknown>;
    expect(market).not.toHaveProperty("market_code");
  });
});

// ---------------------------------------------------------------------------
// Existing /api/products/:productId route is unaffected (regression guard)
// ---------------------------------------------------------------------------

describe("GET /api/products/:productId — existing endpoint not broken by new route", () => {
  it("returns a non-500 response for the existing product detail endpoint", async () => {
    const res = await httpGet(`${baseUrl}/api/products/iphone-15-pro`);
    // The product store may or may not have this id — what matters is the
    // server does not crash with 500 on the existing route.
    expect(res.statusCode).not.toBe(500);
  });
});
