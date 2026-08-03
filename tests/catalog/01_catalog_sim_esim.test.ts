/**
 * Acceptance tests: GET /api/markets/{marketCode}/catalog with category=sim
 * and category=esim returns only the matching products for the requested market,
 * and never returns products whose availableInMarket is false for that market.
 *
 * Acceptance criteria covered:
 *   - The /sim-onboarding route can use GET /api/markets/{marketCode}/catalog
 *     with category=sim or category=esim to populate SIM/eSIM offer selection.
 *   - Only products available in the selected market are returned; unavailable
 *     offers are absent from the response (hidden, not greyed out).
 *
 * These tests hit the live HTTP server started by the test suite.  They are
 * RED today because the API route does not exist yet.
 */

import * as http from "http";
import * as path from "path";
import * as fs from "fs/promises";
import { spawn, ChildProcess } from "child_process";
import { Client } from "pg";
import { getClient } from "../migration/helpers";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const API_BASE_URL =
  process.env.API_BASE_URL || "http://localhost:3001";

async function get(urlPath: string): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, API_BASE_URL);
    http.get(url.toString(), (res) => {
      let raw = "";
      res.on("data", (chunk: string) => { raw += chunk; });
      res.on("end", () => {
        let body: unknown;
        try { body = JSON.parse(raw); } catch { body = raw; }
        resolve({ status: res.statusCode ?? 0, body });
      });
      res.on("error", reject);
    }).on("error", reject);
  });
}

async function getFrom(baseUrl: string, urlPath: string): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlPath, baseUrl);
    http.get(url.toString(), (res) => {
      let raw = "";
      res.on("data", (chunk: string) => { raw += chunk; });
      res.on("end", () => {
        let body: unknown;
        try { body = JSON.parse(raw); } catch { body = raw; }
        resolve({ status: res.statusCode ?? 0, body });
      });
      res.on("error", reject);
    }).on("error", reject);
  });
}

type Product = {
  id: string;
  name: string;
  category: string;
  price: string;
  activationImplications: string[];
  compatiblePlanIds: string[];
  availableInMarket: boolean;
};

type CatalogResponse = {
  products: Product[];
};

function isCatalogResponse(val: unknown): val is CatalogResponse {
  return (
    typeof val === "object" &&
    val !== null &&
    "products" in val &&
    Array.isArray((val as CatalogResponse).products)
  );
}

// ---------------------------------------------------------------------------
// DB bootstrap: run migration + seed before tests so the handler has data.
// ---------------------------------------------------------------------------

async function findSql(candidates: string[]): Promise<string> {
  for (const rel of candidates) {
    const abs = path.resolve(process.cwd(), rel);
    try {
      return await fs.readFile(abs, "utf8");
    } catch {
      // not found — try next
    }
  }
  throw new Error(`No SQL file found among: ${candidates.join(", ")}`);
}

let dbClient: Client;

beforeAll(async () => {
  dbClient = await getClient();

  const migrationSql = await findSql([
    "db/migration.sql",
    "db/migrate.sql",
    "db/migrations/001_init.sql",
    "db/migrations/V1__init.sql",
    "db/schema.sql",
  ]);
  await dbClient.query(migrationSql);

  const seedSql = await findSql([
    "db/seed.sql",
    "db/seeds/markets.sql",
    "db/seeds/seed.sql",
  ]);
  await dbClient.query(seedSql);
}, 30_000);

afterAll(async () => {
  await dbClient.end();
});

// ---------------------------------------------------------------------------
// Suite 1: category=sim
// ---------------------------------------------------------------------------

describe("GET /api/markets/{marketCode}/catalog?category=sim", () => {
  it("returns HTTP 200 for a known market (ZA)", async () => {
    const { status } = await get("/api/markets/ZA/catalog?category=sim");
    expect(status).toBe(200);
  });

  it("returns a response body with exactly 1 ZA SIM product", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=sim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    expect(catalog.products).toHaveLength(1);
  });

  it("returns at least one SIM product for the ZA market", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=sim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    expect(catalog.products.length).toBeGreaterThan(0);
  });

  it("returns only products whose category is 'sim' — no devices, plans, or eSIMs included", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=sim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    const nonSim = catalog.products.filter(
      (p) => p.category.toLowerCase() !== "sim"
    );
    expect(nonSim).toHaveLength(0);
  });

  it("every returned SIM product has the required fields: id, name, category, price, activationImplications, compatiblePlanIds, availableInMarket", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=sim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    for (const p of catalog.products) {
      expect(typeof p.id).toBe("string");
      expect(typeof p.name).toBe("string");
      expect(typeof p.category).toBe("string");
      // sim_standard_za has price_once_off = 0.00 in seed data
      expect(p.price).toBe("0.00");
      expect(Array.isArray(p.activationImplications)).toBe(true);
      expect(Array.isArray(p.compatiblePlanIds)).toBe(true);
      expect(typeof p.availableInMarket).toBe("boolean");
    }
  });

  it("never returns a product whose availableInMarket is false", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=sim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    const unavailable = catalog.products.filter((p) => !p.availableInMarket);
    expect(unavailable).toHaveLength(0);
  });

  it("activationImplications values are restricted to the allowed set", async () => {
    const ALLOWED = new Set(["kyc_required", "esim_only", "delivery_required"]);
    const { body } = await get("/api/markets/ZA/catalog?category=sim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    for (const p of catalog.products) {
      for (const implication of p.activationImplications) {
        expect(ALLOWED.has(implication)).toBe(true);
      }
    }
  });

  it("returns only the seeded SIM product for ZA (sim_standard_za)", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=sim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    const ids = catalog.products.map((p) => p.id);
    expect(ids).toContain("sim_standard_za");
  });

  it("does not return TZ-market SIM products when querying ZA", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=sim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    const ids = catalog.products.map((p) => p.id);
    expect(ids).not.toContain("sim_standard_tz");
  });

  it("returns the TZ-market SIM product when querying TZ", async () => {
    const { body } = await get("/api/markets/TZ/catalog?category=sim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    const ids = catalog.products.map((p) => p.id);
    expect(ids).toContain("sim_standard_tz");
  });

  it("returns HTTP 404 for an unknown market code", async () => {
    const { status } = await get("/api/markets/XX/catalog?category=sim");
    expect(status).toBe(404);
  });

  it("returns HTTP 400 for a structurally invalid market code in the path (e.g. 'ZA!')", async () => {
    const { status } = await get("/api/markets/ZA!/catalog?category=sim");
    expect(status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
// Suite 2: category=esim
// ---------------------------------------------------------------------------

describe("GET /api/markets/{marketCode}/catalog?category=esim", () => {
  it("returns HTTP 200 for a known market (ZA)", async () => {
    const { status } = await get("/api/markets/ZA/catalog?category=esim");
    expect(status).toBe(200);
  });

  it("returns a response body with exactly 1 ZA eSIM product", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=esim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    expect(catalog.products).toHaveLength(1);
  });

  it("returns at least one eSIM product for the ZA market", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=esim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    expect(catalog.products.length).toBeGreaterThan(0);
  });

  it("returns only products whose category is 'esim' — no devices, plans, or SIMs included", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=esim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    const nonEsim = catalog.products.filter(
      (p) => p.category.toLowerCase() !== "esim"
    );
    expect(nonEsim).toHaveLength(0);
  });

  it("every returned eSIM product has the required fields: id, name, category, price, activationImplications, compatiblePlanIds, availableInMarket", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=esim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    for (const p of catalog.products) {
      expect(typeof p.id).toBe("string");
      expect(typeof p.name).toBe("string");
      expect(typeof p.category).toBe("string");
      // esim_za has price_once_off = 0.00 in seed data
      expect(p.price).toBe("0.00");
      expect(Array.isArray(p.activationImplications)).toBe(true);
      expect(Array.isArray(p.compatiblePlanIds)).toBe(true);
      expect(typeof p.availableInMarket).toBe("boolean");
    }
  });

  it("never returns a product whose availableInMarket is false", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=esim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    const unavailable = catalog.products.filter((p) => !p.availableInMarket);
    expect(unavailable).toHaveLength(0);
  });

  it("activationImplications values are restricted to the allowed set", async () => {
    const ALLOWED = new Set(["kyc_required", "esim_only", "delivery_required"]);
    const { body } = await get("/api/markets/ZA/catalog?category=esim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    for (const p of catalog.products) {
      for (const implication of p.activationImplications) {
        expect(ALLOWED.has(implication)).toBe(true);
      }
    }
  });

  it("returns only the seeded eSIM product for ZA (esim_za)", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=esim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    const ids = catalog.products.map((p) => p.id);
    expect(ids).toContain("esim_za");
  });

  it("does not return SIM products when querying category=esim", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=esim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    const ids = catalog.products.map((p) => p.id);
    expect(ids).not.toContain("sim_standard_za");
  });

  it("returns HTTP 404 for an unknown market code", async () => {
    const { status } = await get("/api/markets/XX/catalog?category=esim");
    expect(status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Suite 3: market isolation — unavailable products are absent, not hidden
// ---------------------------------------------------------------------------

describe("GET /api/markets/{marketCode}/catalog — market isolation", () => {
  it("MZ market has no eSIM product in the seed data, so category=esim returns an empty products array", async () => {
    const { body } = await get("/api/markets/MZ/catalog?category=esim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    // MZ seed has no ESIM product — the array must be empty, not contain a hidden entry
    expect(catalog.products).toHaveLength(0);
  });

  it("a product seeded with availability_status='UNAVAILABLE' for a market is absent from the catalog response", async () => {
    // Insert an unavailable eSIM product for ZA (both status and JSON flag set) and confirm it is not returned.
    await dbClient.query(`
      INSERT INTO product_cache
        (product_id, market_code, product_type, name,
         price_once_off, price_recurring, availability_status, metadata_json)
      VALUES
        ('esim_za_unavailable', 'ZA', 'ESIM', 'Unavailable eSIM',
         0.00, 0.00, 'UNAVAILABLE', '{"availableInMarket":false}'::jsonb)
      ON CONFLICT (product_id) DO NOTHING
    `);

    const { body } = await get("/api/markets/ZA/catalog?category=esim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    const ids = catalog.products.map((p) => p.id);
    expect(ids).not.toContain("esim_za_unavailable");
  });

  it("a product with availability_status='AVAILABLE' but availableInMarket:false in metadata is absent from the catalog response", async () => {
    // This test isolates the metadata_json filter: the row passes the availability_status
    // check but must be excluded solely because availableInMarket is false.
    await dbClient.query(`
      INSERT INTO product_cache
        (product_id, market_code, product_type, name,
         price_once_off, price_recurring, availability_status, metadata_json)
      VALUES
        ('esim_za_market_excluded', 'ZA', 'ESIM', 'Market-Excluded eSIM',
         0.00, 0.00, 'AVAILABLE', '{"availableInMarket":false}'::jsonb)
      ON CONFLICT (product_id) DO NOTHING
    `);

    const { body } = await get("/api/markets/ZA/catalog?category=esim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    const ids = catalog.products.map((p) => p.id);
    expect(ids).not.toContain("esim_za_market_excluded");
  });

  it("the ZA catalog category=sim contains exactly the seeded ZA SIM products (no cross-market leakage)", async () => {
    const { body } = await get("/api/markets/ZA/catalog?category=sim");
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    const ids = catalog.products.map((p) => p.id);
    expect(ids).toEqual(["sim_standard_za"]);
  });
});

// ---------------------------------------------------------------------------
// Suite 4: keyset pagination via cursor parameter
// ---------------------------------------------------------------------------

describe("GET /api/markets/{marketCode}/catalog — keyset pagination", () => {
  it("passing cursor=sim_standard_za returns no SIM products (all product_ids are <= the cursor)", async () => {
    // sim_standard_za is the only ZA SIM product; using it as the cursor means
    // product_id > 'sim_standard_za' matches nothing.
    const { status, body } = await get(
      "/api/markets/ZA/catalog?category=sim&cursor=sim_standard_za"
    );
    expect(status).toBe(200);
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    expect(catalog.products).toHaveLength(0);
  });

  it("passing an early cursor returns only products whose id is lexicographically after the cursor", async () => {
    // 'esim_za' < 'sim_standard_za' alphabetically, so cursor='esim_za' should exclude
    // esim_za itself and return any eSIM products with id > 'esim_za' — none in seed data.
    const { status, body } = await get(
      "/api/markets/ZA/catalog?category=esim&cursor=esim_za"
    );
    expect(status).toBe(200);
    expect(isCatalogResponse(body)).toBe(true);
    const catalog = body as CatalogResponse;
    // esim_za is the only ZA eSIM; the cursor excludes it, so result is empty
    expect(catalog.products).toHaveLength(0);
  });

  it("passing cursor='' (empty string) behaves identically to no cursor — returns all products", async () => {
    const withCursor = await get("/api/markets/ZA/catalog?category=esim&cursor=");
    const withoutCursor = await get("/api/markets/ZA/catalog?category=esim");
    expect(withCursor.status).toBe(200);
    expect(withoutCursor.status).toBe(200);
    const c1 = (withCursor.body as CatalogResponse).products.map((p) => p.id);
    const c2 = (withoutCursor.body as CatalogResponse).products.map((p) => p.id);
    expect(c1).toEqual(c2);
  });
});

// ---------------------------------------------------------------------------
// Suite 5: HTTP 500 — database unreachable causes internal server error
// ---------------------------------------------------------------------------

describe("GET /api/markets/{marketCode}/catalog — HTTP 500 on database failure", () => {
  const BROKEN_PORT = 3099;
  const BROKEN_BASE = `http://localhost:${BROKEN_PORT}`;
  let brokenServer: ChildProcess;

  beforeAll(async () => {
    const serverPath = path.resolve(process.cwd(), "src/server.js");
    // Start a second server instance pointing at a non-existent database so
    // every pool.query() call throws, exercising the outer catch → 500 path.
    brokenServer = spawn(process.execPath, [serverPath], {
      stdio: "pipe",
      detached: false,
      env: {
        ...process.env,
        TEST_DATABASE_URL: "postgresql://nobody:wrong@localhost:9999/nonexistent",
        DATABASE_URL: undefined as unknown as string,
        API_PORT: String(BROKEN_PORT),
      },
    });

    // Wait until the server process is listening (it binds the port before
    // touching the DB, so a short fixed delay is sufficient here).
    await new Promise<void>((resolve) => setTimeout(resolve, 800));
  }, 15_000);

  afterAll(() => {
    brokenServer.kill();
  });

  it("returns HTTP 500 with { error: 'Internal server error' } when the database is unreachable", async () => {
    const { status, body } = await getFrom(BROKEN_BASE, "/api/markets/ZA/catalog?category=sim");
    expect(status).toBe(500);
    expect(body).toEqual({ error: "Internal server error" });
  });
});
