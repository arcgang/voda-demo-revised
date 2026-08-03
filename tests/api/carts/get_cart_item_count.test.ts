/**
 * Acceptance tests: GET /api/carts/:cartId/item-count
 *
 * Acceptance criteria covered (LLD §5.5, §5.6, task scope: cart item count badge):
 *   - Returns { count: N } where N is the total quantity of all line items in
 *     the cart, matching the sum of cart_item.quantity rows for that cart.
 *   - Returns { count: 0 } when the cart exists but has no items.
 *   - Returns HTTP 404 when the cartId does not exist.
 *   - Returns HTTP 400 when the cartId path segment is empty / whitespace-only.
 *   - Returns HTTP 400 for a non-UUID cartId (invalid UUID text).
 *   - Returns HTTP 401 when the X-Session-Id header is absent (unauthenticated).
 *   - Returns HTTP 403 when the X-Session-Id header does not match the cart owner (unauthorised).
 *   - Returns HTTP 500 with standard error envelope on unhandled database failure.
 *   - count is an integer (not a string, not a float).
 *   - Multiple items with quantity > 1 are summed correctly.
 *   - Response uses the standard { errorCode, message } error envelope on error.
 *   - Error responses never leak SQL fragments, stack traces, or internal paths.
 */

import * as http from "http";
import * as path from "path";
import * as fs from "fs/promises";
import { Client } from "pg";
import { getClient } from "../../migration/helpers";
import { pool } from "../../../src/db.js";

// ---------------------------------------------------------------------------
// HTTP helper
// ---------------------------------------------------------------------------

interface HttpResponse {
  statusCode: number;
  body: string;
}

function httpGet(
  url: string,
  headers: Record<string, string> = {}
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const options: http.RequestOptions = {
      hostname: parsed.hostname,
      port: parsed.port,
      path: parsed.pathname + parsed.search,
      method: "GET",
      headers,
    };
    const req = http.request(options, (res) => {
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
    req.end();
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
// DB seed helpers
// ---------------------------------------------------------------------------

let seedClient: Client;

// Fixed UUIDs for deterministic fixture isolation
const MARKET_CODE = "ZA";

// Cart with 2 items (qty 1 + qty 2 = total 3)
const SESSION_ID_MULTI = "d1000000-0000-0000-0000-000000000001";
const CART_ID_MULTI = "e1000000-0000-0000-0000-000000000001";

// Cart with 0 items
const SESSION_ID_EMPTY = "d1000000-0000-0000-0000-000000000002";
const CART_ID_EMPTY = "e1000000-0000-0000-0000-000000000002";

// Cart with 1 item (qty 1)
const SESSION_ID_SINGLE = "d1000000-0000-0000-0000-000000000003";
const CART_ID_SINGLE = "e1000000-0000-0000-0000-000000000003";

beforeAll(async () => {
  seedClient = await getClient();

  // ── Session + cart for multi-item scenario ─────────────────────────────
  await seedClient.query(
    `INSERT INTO customer_session
       (session_id, customer_id, is_authenticated, market_code, expires_at)
     VALUES ($1, 'cust_cart_count_001', TRUE, $2, NOW() + INTERVAL '1 year')
     ON CONFLICT (session_id) DO NOTHING`,
    [SESSION_ID_MULTI, MARKET_CODE]
  );
  await seedClient.query(
    `INSERT INTO cart
       (cart_id, session_id, market_code, status, currency_code)
     VALUES ($1, $2, $3, 'ACTIVE', 'ZAR')
     ON CONFLICT (cart_id) DO NOTHING`,
    [CART_ID_MULTI, SESSION_ID_MULTI, MARKET_CODE]
  );
  // Item 1: quantity 1
  await seedClient.query(
    `INSERT INTO cart_item
       (cart_item_id, cart_id, line_type, product_id, display_name, quantity)
     VALUES ('f1000000-0000-0000-0000-000000000001', $1, 'DEVICE',
             'prod_device_iphone15', 'iPhone 15', 1)
     ON CONFLICT (cart_item_id) DO NOTHING`,
    [CART_ID_MULTI]
  );
  // Item 2: quantity 2
  await seedClient.query(
    `INSERT INTO cart_item
       (cart_item_id, cart_id, line_type, product_id, display_name, quantity)
     VALUES ('f1000000-0000-0000-0000-000000000002', $1, 'PLAN',
             'plan_unlimited_20gb', 'Unlimited 20GB', 2)
     ON CONFLICT (cart_item_id) DO NOTHING`,
    [CART_ID_MULTI]
  );

  // ── Session + cart with no items ───────────────────────────────────────
  await seedClient.query(
    `INSERT INTO customer_session
       (session_id, customer_id, is_authenticated, market_code, expires_at)
     VALUES ($1, 'cust_cart_count_002', TRUE, $2, NOW() + INTERVAL '1 year')
     ON CONFLICT (session_id) DO NOTHING`,
    [SESSION_ID_EMPTY, MARKET_CODE]
  );
  await seedClient.query(
    `INSERT INTO cart
       (cart_id, session_id, market_code, status, currency_code)
     VALUES ($1, $2, $3, 'ACTIVE', 'ZAR')
     ON CONFLICT (cart_id) DO NOTHING`,
    [CART_ID_EMPTY, SESSION_ID_EMPTY, MARKET_CODE]
  );

  // ── Session + cart with a single item (qty 1) ──────────────────────────
  await seedClient.query(
    `INSERT INTO customer_session
       (session_id, customer_id, is_authenticated, market_code, expires_at)
     VALUES ($1, 'cust_cart_count_003', TRUE, $2, NOW() + INTERVAL '1 year')
     ON CONFLICT (session_id) DO NOTHING`,
    [SESSION_ID_SINGLE, MARKET_CODE]
  );
  await seedClient.query(
    `INSERT INTO cart
       (cart_id, session_id, market_code, status, currency_code)
     VALUES ($1, $2, $3, 'ACTIVE', 'ZAR')
     ON CONFLICT (cart_id) DO NOTHING`,
    [CART_ID_SINGLE, SESSION_ID_SINGLE, MARKET_CODE]
  );
  await seedClient.query(
    `INSERT INTO cart_item
       (cart_item_id, cart_id, line_type, product_id, display_name, quantity)
     VALUES ('f1000000-0000-0000-0000-000000000003', $1, 'DEVICE',
             'prod_device_samsung_s24', 'Samsung Galaxy S24', 1)
     ON CONFLICT (cart_item_id) DO NOTHING`,
    [CART_ID_SINGLE]
  );
});

afterAll(async () => {
  if (seedClient) {
    await seedClient.end();
  }
});

// ---------------------------------------------------------------------------
// 200 — multi-item cart (qty 1 + qty 2 = total 3)
// ---------------------------------------------------------------------------

describe(`GET /api/carts/:cartId/item-count — 200 for cart '${CART_ID_MULTI}' with items totalling quantity 3`, () => {
  let body: Record<string, unknown>;
  let statusCode: number;

  beforeAll(async () => {
    const res = await httpGet(
      `${baseUrl}/api/carts/${CART_ID_MULTI}/item-count`,
      { "x-session-id": SESSION_ID_MULTI }
    );
    statusCode = res.statusCode;
    body = JSON.parse(res.body) as Record<string, unknown>;
  });

  it("returns HTTP 200", () => {
    expect(statusCode).toBe(200);
  });

  it("returns a body with a 'count' field", () => {
    expect(Object.prototype.hasOwnProperty.call(body, "count")).toBe(true);
  });

  it("count is an integer (not a string)", () => {
    expect(typeof body.count).toBe("number");
    expect(Number.isInteger(body.count)).toBe(true);
  });

  it("count equals 3 (sum of quantities: 1 + 2)", () => {
    expect(body.count).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// 200 — empty cart (no items → count = 0)
// ---------------------------------------------------------------------------

describe(`GET /api/carts/:cartId/item-count — 200 for empty cart '${CART_ID_EMPTY}' with count = 0`, () => {
  let body: Record<string, unknown>;
  let statusCode: number;

  beforeAll(async () => {
    const res = await httpGet(
      `${baseUrl}/api/carts/${CART_ID_EMPTY}/item-count`,
      { "x-session-id": SESSION_ID_EMPTY }
    );
    statusCode = res.statusCode;
    body = JSON.parse(res.body) as Record<string, unknown>;
  });

  it("returns HTTP 200", () => {
    expect(statusCode).toBe(200);
  });

  it("count equals 0 for a cart with no items", () => {
    expect(body.count).toBe(0);
  });

  it("count is an integer, not a string or null", () => {
    expect(typeof body.count).toBe("number");
    expect(Number.isInteger(body.count)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 200 — single-item cart (qty 1)
// ---------------------------------------------------------------------------

describe(`GET /api/carts/:cartId/item-count — 200 for single-item cart '${CART_ID_SINGLE}' with count = 1`, () => {
  let body: Record<string, unknown>;
  let statusCode: number;

  beforeAll(async () => {
    const res = await httpGet(
      `${baseUrl}/api/carts/${CART_ID_SINGLE}/item-count`,
      { "x-session-id": SESSION_ID_SINGLE }
    );
    statusCode = res.statusCode;
    body = JSON.parse(res.body) as Record<string, unknown>;
  });

  it("returns HTTP 200", () => {
    expect(statusCode).toBe(200);
  });

  it("count equals 1 for a cart containing one item with quantity 1", () => {
    expect(body.count).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 404 — unknown cartId (valid UUID format, does not exist)
// ---------------------------------------------------------------------------

describe("GET /api/carts/:cartId/item-count — 404 for unknown cartId", () => {
  it("returns HTTP 404 when cartId '00000000-0000-0000-0000-000000000099' does not exist", async () => {
    const res = await httpGet(
      `${baseUrl}/api/carts/00000000-0000-0000-0000-000000000099/item-count`
    );
    expect(res.statusCode).toBe(404);

    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.errorCode).toBe("CART_NOT_FOUND");
    expect(typeof body.message).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// 400 — non-UUID cartId (invalid UUID text)
// ---------------------------------------------------------------------------

describe("GET /api/carts/:cartId/item-count — 400 for non-UUID cartId", () => {
  it("returns HTTP 400 when cartId 'not-a-uuid' is not a valid UUID", async () => {
    const res = await httpGet(
      `${baseUrl}/api/carts/not-a-uuid/item-count`
    );
    expect(res.statusCode).toBe(400);

    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.errorCode).toBe("INVALID_CART_ID");
    expect(typeof body.message).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// 400 — whitespace-only cartId
// ---------------------------------------------------------------------------

describe("GET /api/carts/:cartId/item-count — 400 for whitespace-only cartId", () => {
  it("returns HTTP 400 when cartId path segment is '%20' (URL-encoded whitespace)", async () => {
    const res = await httpGet(`${baseUrl}/api/carts/%20/item-count`);
    expect(res.statusCode).toBe(400);

    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.errorCode).toBe("INVALID_CART_ID");
    expect(typeof body.message).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// Error envelope — no leaks
// ---------------------------------------------------------------------------

describe("GET /api/carts/:cartId/item-count — error envelope must not leak internals", () => {
  it("400 body for non-UUID cartId 'cart-not-found-abc' does not contain SQL or stack trace", async () => {
    const res = await httpGet(
      `${baseUrl}/api/carts/cart-not-found-abc/item-count`
    );
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.message).not.toMatch(/SELECT|FROM|at Object\.|at async/i);
    expect(body.errorCode).not.toMatch(/SELECT|FROM|at Object\.|at async/i);
  });
});

// ---------------------------------------------------------------------------
// Response field naming — no raw DB column names
// ---------------------------------------------------------------------------

describe("GET /api/carts/:cartId/item-count — 200 response shape", () => {
  it("200 response for cart with items contains only the 'count' field at the top level", async () => {
    const res = await httpGet(
      `${baseUrl}/api/carts/${CART_ID_SINGLE}/item-count`,
      { "x-session-id": SESSION_ID_SINGLE }
    );
    expect(res.statusCode).toBe(200);

    const body = JSON.parse(res.body) as Record<string, unknown>;
    const keys = Object.keys(body);
    expect(keys).toEqual(["count"]);
  });
});

// ---------------------------------------------------------------------------
// 403 — mismatched session (cart exists but belongs to a different session)
// ---------------------------------------------------------------------------

describe("GET /api/carts/:cartId/item-count — 403 for mismatched session", () => {
  it(`returns HTTP 403 when X-Session-Id '${SESSION_ID_EMPTY}' does not own cart '${CART_ID_MULTI}'`, async () => {
    const res = await httpGet(
      `${baseUrl}/api/carts/${CART_ID_MULTI}/item-count`,
      { "x-session-id": SESSION_ID_EMPTY }
    );
    expect(res.statusCode).toBe(403);

    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.errorCode).toBe("FORBIDDEN");
    expect(typeof body.message).toBe("string");
  });

  it("returns HTTP 401 when X-Session-Id header is absent for an existing cart", async () => {
    const res = await httpGet(
      `${baseUrl}/api/carts/${CART_ID_MULTI}/item-count`
    );
    expect(res.statusCode).toBe(401);

    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.errorCode).toBe("UNAUTHENTICATED");
    expect(typeof body.message).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// 500 — database failure returns standard error envelope
// ---------------------------------------------------------------------------

describe("GET /api/carts/:cartId/item-count — 500 on database failure", () => {
  it(`returns HTTP 500 with standard error envelope when a DB error occurs for cart '${CART_ID_MULTI}'`, async () => {
    // Temporarily break the pool so the handler throws on the first query.
    const originalQuery = pool.query.bind(pool) as typeof pool.query;
    (pool as unknown as { query: unknown }).query = () =>
      Promise.reject(new Error("simulated database failure"));

    let res: HttpResponse;
    try {
      res = await httpGet(
        `${baseUrl}/api/carts/${CART_ID_MULTI}/item-count`,
        { "x-session-id": SESSION_ID_MULTI }
      );
    } finally {
      (pool as unknown as { query: unknown }).query = originalQuery;
    }

    expect(res!.statusCode).toBe(500);

    const body = JSON.parse(res!.body) as Record<string, unknown>;
    expect(body.errorCode).toBe("INTERNAL_ERROR");
    expect(typeof body.message).toBe("string");
    expect(body.message).not.toMatch(/simulated database failure/i);
  });
});
