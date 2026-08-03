/**
 * Acceptance tests: GET /api/orders/:orderId
 *
 * Acceptance criteria covered (LLD §5.12, task scope FR-019, FR-020, BR-08):
 *   - Returns orderStatus, paymentStatus, verificationStatus, activationStatus,
 *     confirmationSummary, and esimInstructions for a seeded order.
 *   - confirmationSummary contains orderReference, orderDate, customerName,
 *     totalOnceOff, monthlyCharge, and lineItems array.
 *   - Each lineItem has displayName, lineType, quantity, onceOffAmount,
 *     recurringAmount.
 *   - esimInstructions is null when activation_state is not 'ESIM_ISSUED' or later.
 *   - esimInstructions is non-null and contains qrPayload, reference, activationUrl
 *     when activation_state = 'ESIM_ISSUED'.
 *   - Returns HTTP 401 when x-session-id header is absent.
 *   - Returns HTTP 403 when x-session-id does not match the order's session.
 *   - Returns HTTP 404 when the orderId does not exist.
 *   - Returns HTTP 400 when orderId is an empty path segment.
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

function httpGet(
  url: string,
  headers?: Record<string, string>
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers: headers ?? {} }, (res) => {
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
// Seed helpers for isolated order fixtures
// ---------------------------------------------------------------------------

let seedClient: Client;

// UUIDs for the demo order fixture (no activation row seeded initially)
const DEMO_MARKET = "ZA";
const DEMO_SESSION_ID = "a0000000-0000-0000-0000-000000000001";
const DEMO_CART_ID = "b0000000-0000-0000-0000-000000000001";
const DEMO_ORDER_ID = "c0000000-0000-0000-0000-000000000001";
const DEMO_CUSTOMER_ID = "cust_order_test_001";
const DEMO_EXTERNAL_REF = "ORD-3001";

// Second order: activation row with ESIM_ISSUED state
const ESIM_SESSION_ID = "a0000000-0000-0000-0000-000000000002";
const ESIM_CART_ID = "b0000000-0000-0000-0000-000000000002";
const ESIM_ORDER_ID = "c0000000-0000-0000-0000-000000000002";

// Third order: activation row with pre-issuance state (e.g. PENDING)
const PENDING_SESSION_ID = "a0000000-0000-0000-0000-000000000003";
const PENDING_CART_ID = "b0000000-0000-0000-0000-000000000003";
const PENDING_ORDER_ID = "c0000000-0000-0000-0000-000000000003";

beforeAll(async () => {
  seedClient = await getClient();

  // Shared session for demo order (no activation_status row)
  await seedClient.query(
    `INSERT INTO customer_session
       (session_id, customer_id, is_authenticated, market_code, expires_at)
     VALUES ($1, $2, TRUE, $3, NOW() + INTERVAL '1 year')
     ON CONFLICT (session_id) DO NOTHING`,
    [DEMO_SESSION_ID, DEMO_CUSTOMER_ID, DEMO_MARKET]
  );

  // Cart for demo order
  await seedClient.query(
    `INSERT INTO cart
       (cart_id, session_id, market_code, status, currency_code,
        once_off_subtotal, recurring_subtotal, tax_amount, credit_amount, payable_now)
     VALUES ($1, $2, $3, 'CHECKED_OUT', 'ZAR', 18999.00, 799.00, 2478.13, 0.00, 21477.13)
     ON CONFLICT (cart_id) DO NOTHING`,
    [DEMO_CART_ID, DEMO_SESSION_ID, DEMO_MARKET]
  );

  // Demo order (external_order_reference = ORD-3001; no activation row)
  await seedClient.query(
    `INSERT INTO shop_order
       (order_id, cart_id, session_id, customer_id, market_code,
        external_order_reference, order_status, payment_status,
        verification_status, activation_status, total_amount, currency_code)
     VALUES ($1, $2, $3, $4, $5, $6,
             'PAYMENT_CONFIRMED', 'SUCCESS',
             'PENDING_REVIEW', NULL,
             21477.13, 'ZAR')
     ON CONFLICT (order_id) DO NOTHING`,
    [
      DEMO_ORDER_ID,
      DEMO_CART_ID,
      DEMO_SESSION_ID,
      DEMO_CUSTOMER_ID,
      DEMO_MARKET,
      DEMO_EXTERNAL_REF,
    ]
  );

  // Order items for demo order
  await seedClient.query(
    `INSERT INTO order_item
       (order_item_id, order_id, line_type, product_id, display_name,
        quantity, once_off_amount, recurring_amount)
     VALUES
       (gen_random_uuid(), $1, 'DEVICE', 'prod_device_iphone15', 'iPhone 15',
        1, 18999.00, 0.00),
       (gen_random_uuid(), $1, 'PLAN', 'plan_unlimited_20gb', 'Unlimited 20GB',
        1, 0.00, 799.00)
     ON CONFLICT DO NOTHING`,
    [DEMO_ORDER_ID]
  );

  // ── eSIM order: activation_state = ESIM_ISSUED ─────────────────────────
  await seedClient.query(
    `INSERT INTO customer_session
       (session_id, customer_id, is_authenticated, market_code, expires_at)
     VALUES ($1, 'cust_esim_test_002', TRUE, $2, NOW() + INTERVAL '1 year')
     ON CONFLICT (session_id) DO NOTHING`,
    [ESIM_SESSION_ID, DEMO_MARKET]
  );

  await seedClient.query(
    `INSERT INTO cart
       (cart_id, session_id, market_code, status, currency_code,
        once_off_subtotal, recurring_subtotal, tax_amount, credit_amount, payable_now)
     VALUES ($1, $2, $3, 'CHECKED_OUT', 'ZAR', 0.00, 0.00, 0.00, 0.00, 0.00)
     ON CONFLICT (cart_id) DO NOTHING`,
    [ESIM_CART_ID, ESIM_SESSION_ID, DEMO_MARKET]
  );

  await seedClient.query(
    `INSERT INTO shop_order
       (order_id, cart_id, session_id, customer_id, market_code,
        external_order_reference, order_status, payment_status,
        verification_status, activation_status, total_amount, currency_code)
     VALUES ($1, $2, $3, 'cust_esim_test_002', $4, 'ORD-3002',
             'COMPLETED', 'SUCCESS', 'COMPLETED', 'ESIM_ISSUED',
             0.00, 'ZAR')
     ON CONFLICT (order_id) DO NOTHING`,
    [ESIM_ORDER_ID, ESIM_CART_ID, ESIM_SESSION_ID, DEMO_MARKET]
  );

  await seedClient.query(
    `INSERT INTO order_item
       (order_item_id, order_id, line_type, product_id, display_name,
        quantity, once_off_amount, recurring_amount)
     VALUES (gen_random_uuid(), $1, 'ESIM', 'esim_za', 'eSIM', 1, 0.00, 0.00)
     ON CONFLICT DO NOTHING`,
    [ESIM_ORDER_ID]
  );

  await seedClient.query(
    `INSERT INTO activation_status
       (activation_status_id, order_id, activation_state,
        esim_reference, esim_qr_payload, milestone_payload_json)
     VALUES (gen_random_uuid(), $1, 'ESIM_ISSUED',
             'esim_ref_7001', 'LPA:1$smdp.example.com$ESIM_ACTIVATION_CODE_7001',
             '[{"milestone":"ESIM_ISSUED","status":"SUCCESS"}]'::jsonb)
     ON CONFLICT DO NOTHING`,
    [ESIM_ORDER_ID]
  );

  // ── Pending activation order (pre-ESIM_ISSUED state) ──────────────────
  await seedClient.query(
    `INSERT INTO customer_session
       (session_id, customer_id, is_authenticated, market_code, expires_at)
     VALUES ($1, 'cust_pending_003', TRUE, $2, NOW() + INTERVAL '1 year')
     ON CONFLICT (session_id) DO NOTHING`,
    [PENDING_SESSION_ID, DEMO_MARKET]
  );

  await seedClient.query(
    `INSERT INTO cart
       (cart_id, session_id, market_code, status, currency_code,
        once_off_subtotal, recurring_subtotal, tax_amount, credit_amount, payable_now)
     VALUES ($1, $2, $3, 'CHECKED_OUT', 'ZAR', 0.00, 0.00, 0.00, 0.00, 0.00)
     ON CONFLICT (cart_id) DO NOTHING`,
    [PENDING_CART_ID, PENDING_SESSION_ID, DEMO_MARKET]
  );

  await seedClient.query(
    `INSERT INTO shop_order
       (order_id, cart_id, session_id, customer_id, market_code,
        external_order_reference, order_status, payment_status,
        verification_status, activation_status, total_amount, currency_code)
     VALUES ($1, $2, $3, 'cust_pending_003', $4, 'ORD-3003',
             'PAYMENT_CONFIRMED', 'SUCCESS', 'COMPLETED', 'READY_FOR_ACTIVATION',
             0.00, 'ZAR')
     ON CONFLICT (order_id) DO NOTHING`,
    [PENDING_ORDER_ID, PENDING_CART_ID, PENDING_SESSION_ID, DEMO_MARKET]
  );

  await seedClient.query(
    `INSERT INTO activation_status
       (activation_status_id, order_id, activation_state,
        esim_reference, esim_qr_payload, milestone_payload_json)
     VALUES (gen_random_uuid(), $1, 'READY_FOR_ACTIVATION',
             NULL, NULL, '[]'::jsonb)
     ON CONFLICT DO NOTHING`,
    [PENDING_ORDER_ID]
  );
});

afterAll(async () => {
  if (seedClient) {
    await seedClient.end();
  }
});

// ---------------------------------------------------------------------------
// 401 — missing x-session-id header
// ---------------------------------------------------------------------------

describe("GET /api/orders/:orderId — 401 when x-session-id is absent", () => {
  it("returns HTTP 401 with UNAUTHENTICATED errorCode when no x-session-id header is sent", async () => {
    const res = await httpGet(`${baseUrl}/api/orders/${DEMO_ORDER_ID}`);
    expect(res.statusCode).toBe(401);

    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.errorCode).toBe("UNAUTHENTICATED");
    expect(typeof body.message).toBe("string");
  });

  it("returns HTTP 401 when x-session-id header is an empty string", async () => {
    const res = await httpGet(`${baseUrl}/api/orders/${DEMO_ORDER_ID}`, {
      "x-session-id": "   ",
    });
    expect(res.statusCode).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// 403 — x-session-id does not own the order
// ---------------------------------------------------------------------------

describe("GET /api/orders/:orderId — 403 when session does not own the order", () => {
  it("returns HTTP 403 with FORBIDDEN errorCode when x-session-id is a different session", async () => {
    const res = await httpGet(`${baseUrl}/api/orders/${DEMO_ORDER_ID}`, {
      "x-session-id": ESIM_SESSION_ID,
    });
    expect(res.statusCode).toBe(403);

    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.errorCode).toBe("FORBIDDEN");
    expect(typeof body.message).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// 404 — unknown orderId
// ---------------------------------------------------------------------------

describe("GET /api/orders/:orderId — 404 for unknown order", () => {
  it("returns HTTP 404 when orderId 'ord-does-not-exist-xyz' is not found", async () => {
    const res = await httpGet(
      `${baseUrl}/api/orders/ord-does-not-exist-xyz`,
      { "x-session-id": DEMO_SESSION_ID }
    );
    expect(res.statusCode).toBe(404);

    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(typeof body.errorCode).toBe("string");
    expect((body.errorCode as string).length).toBeGreaterThan(0);
    expect(typeof body.message).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// 400 — whitespace-only orderId (URL-encoded space %20)
// ---------------------------------------------------------------------------

describe("GET /api/orders/:orderId — 400 for whitespace-only orderId", () => {
  it("returns HTTP 400 when orderId path segment is '%20' (URL-encoded whitespace)", async () => {
    const res = await httpGet(`${baseUrl}/api/orders/%20`);
    expect(res.statusCode).toBe(400);

    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.errorCode).toBe("INVALID_ORDER_ID");
    expect(typeof body.message).toBe("string");
  });
});

// ---------------------------------------------------------------------------
// 200 — demo order (ORD-3001, no eSIM activation row)
// ---------------------------------------------------------------------------

describe(`GET /api/orders/:orderId — 200 for demo order ${DEMO_ORDER_ID}`, () => {
  let body: Record<string, unknown>;

  beforeAll(async () => {
    const res = await httpGet(`${baseUrl}/api/orders/${DEMO_ORDER_ID}`, {
      "x-session-id": DEMO_SESSION_ID,
    });
    expect(res.statusCode).toBe(200);
    body = JSON.parse(res.body) as Record<string, unknown>;
  });

  // ── top-level status fields ───────────────────────────────────────────────

  it("returns orderStatus = 'PAYMENT_CONFIRMED'", () => {
    expect(body.orderStatus).toBe("PAYMENT_CONFIRMED");
  });

  it("returns paymentStatus = 'SUCCESS'", () => {
    expect(body.paymentStatus).toBe("SUCCESS");
  });

  it("returns verificationStatus = 'PENDING_REVIEW'", () => {
    expect(body.verificationStatus).toBe("PENDING_REVIEW");
  });

  it("returns activationStatus = null when no activation_status row exists", () => {
    expect(body.activationStatus).toBeNull();
  });

  // ── esimInstructions null guard ───────────────────────────────────────────

  it("returns esimInstructions = null when no activation_status row exists", () => {
    expect(body.esimInstructions).toBeNull();
  });

  // ── confirmationSummary shape ─────────────────────────────────────────────

  it("returns a confirmationSummary object", () => {
    expect(body.confirmationSummary).toBeDefined();
    expect(typeof body.confirmationSummary).toBe("object");
    expect(body.confirmationSummary).not.toBeNull();
  });

  it("confirmationSummary.orderReference equals external_order_reference 'ORD-3001'", () => {
    const summary = body.confirmationSummary as Record<string, unknown>;
    expect(summary.orderReference).toBe(DEMO_EXTERNAL_REF);
  });

  it("confirmationSummary.orderDate is an ISO-8601 timestamp string", () => {
    const summary = body.confirmationSummary as Record<string, unknown>;
    expect(typeof summary.orderDate).toBe("string");
    expect(summary.orderDate as string).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("confirmationSummary.customerName is null (no customer name column in schema)", () => {
    const summary = body.confirmationSummary as Record<string, unknown>;
    expect(summary.customerName).toBeNull();
  });

  it("confirmationSummary.totalOnceOff is the numeric value 18999.00", () => {
    const summary = body.confirmationSummary as Record<string, unknown>;
    expect(Number(summary.totalOnceOff)).toBe(18999.0);
  });

  it("confirmationSummary.monthlyCharge is the numeric value 799.00", () => {
    const summary = body.confirmationSummary as Record<string, unknown>;
    expect(Number(summary.monthlyCharge)).toBe(799.0);
  });

  // ── lineItems ─────────────────────────────────────────────────────────────

  it("confirmationSummary.lineItems is an array", () => {
    const summary = body.confirmationSummary as Record<string, unknown>;
    expect(Array.isArray(summary.lineItems)).toBe(true);
  });

  it("confirmationSummary.lineItems has exactly 2 items for the demo order", () => {
    const summary = body.confirmationSummary as Record<string, unknown>;
    expect((summary.lineItems as unknown[]).length).toBe(2);
  });

  it("each lineItem has displayName, lineType, quantity, onceOffAmount, recurringAmount", () => {
    const summary = body.confirmationSummary as Record<string, unknown>;
    const items = summary.lineItems as Record<string, unknown>[];
    for (const item of items) {
      expect(typeof item.displayName).toBe("string");
      expect(typeof item.lineType).toBe("string");
      expect(typeof item.quantity).toBe("number");
      // Monetary amounts are returned as NUMERIC-safe decimal strings to avoid
      // floating-point precision loss.
      expect(typeof item.onceOffAmount).toBe("string");
      expect(typeof item.recurringAmount).toBe("string");
    }
  });

  it("the DEVICE line item has displayName 'iPhone 15', quantity 1, onceOffAmount 18999", () => {
    const summary = body.confirmationSummary as Record<string, unknown>;
    const items = summary.lineItems as Record<string, unknown>[];
    const device = items.find((i) => i.lineType === "DEVICE");
    expect(device).toBeDefined();
    expect(device!.displayName).toBe("iPhone 15");
    expect(device!.quantity).toBe(1);
    expect(Number(device!.onceOffAmount)).toBe(18999.0);
  });

  it("the PLAN line item has displayName 'Unlimited 20GB', quantity 1, recurringAmount 799", () => {
    const summary = body.confirmationSummary as Record<string, unknown>;
    const items = summary.lineItems as Record<string, unknown>[];
    const plan = items.find((i) => i.lineType === "PLAN");
    expect(plan).toBeDefined();
    expect(plan!.displayName).toBe("Unlimited 20GB");
    expect(plan!.quantity).toBe(1);
    expect(Number(plan!.recurringAmount)).toBe(799.0);
  });
});

// ---------------------------------------------------------------------------
// esimInstructions — null when activation_state is 'READY_FOR_ACTIVATION'
// ---------------------------------------------------------------------------

describe(`GET /api/orders/:orderId — esimInstructions is null before ESIM_ISSUED`, () => {
  it(`returns esimInstructions = null when activation_state = 'READY_FOR_ACTIVATION'`, async () => {
    const res = await httpGet(`${baseUrl}/api/orders/${PENDING_ORDER_ID}`, {
      "x-session-id": PENDING_SESSION_ID,
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.esimInstructions).toBeNull();
  });

  it(`returns activationStatus = 'READY_FOR_ACTIVATION' for pending activation order`, async () => {
    const res = await httpGet(`${baseUrl}/api/orders/${PENDING_ORDER_ID}`, {
      "x-session-id": PENDING_SESSION_ID,
    });
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.activationStatus).toBe("READY_FOR_ACTIVATION");
  });
});

// ---------------------------------------------------------------------------
// esimInstructions — non-null when activation_state = 'ESIM_ISSUED'
// ---------------------------------------------------------------------------

describe(`GET /api/orders/:orderId — esimInstructions populated when activation_state = 'ESIM_ISSUED'`, () => {
  let body: Record<string, unknown>;

  beforeAll(async () => {
    const res = await httpGet(`${baseUrl}/api/orders/${ESIM_ORDER_ID}`, {
      "x-session-id": ESIM_SESSION_ID,
    });
    expect(res.statusCode).toBe(200);
    body = JSON.parse(res.body) as Record<string, unknown>;
  });

  it("returns esimInstructions as a non-null object", () => {
    expect(body.esimInstructions).not.toBeNull();
    expect(typeof body.esimInstructions).toBe("object");
  });

  it("esimInstructions.qrPayload is the seeded LPA string", () => {
    const esim = body.esimInstructions as Record<string, unknown>;
    expect(esim.qrPayload).toBe(
      "LPA:1$smdp.example.com$ESIM_ACTIVATION_CODE_7001"
    );
  });

  it("esimInstructions.reference is 'esim_ref_7001'", () => {
    const esim = body.esimInstructions as Record<string, unknown>;
    expect(esim.reference).toBe("esim_ref_7001");
  });

  it("esimInstructions.activationUrl is null (no activation URL configured)", () => {
    const esim = body.esimInstructions as Record<string, unknown>;
    expect(esim.activationUrl).toBeNull();
  });

  it("returns orderStatus = 'COMPLETED' for the eSIM order", () => {
    expect(body.orderStatus).toBe("COMPLETED");
  });

  it("returns paymentStatus = 'SUCCESS' for the eSIM order", () => {
    expect(body.paymentStatus).toBe("SUCCESS");
  });

  it("returns verificationStatus = 'COMPLETED' for the eSIM order", () => {
    expect(body.verificationStatus).toBe("COMPLETED");
  });

  it("returns activationStatus = 'ESIM_ISSUED' for the eSIM order", () => {
    expect(body.activationStatus).toBe("ESIM_ISSUED");
  });
});

// ---------------------------------------------------------------------------
// esimInstructions — non-null when activation_state = 'ACTIVE'
// ---------------------------------------------------------------------------

describe(`GET /api/orders/:orderId — esimInstructions populated when activation_state = 'ACTIVE'`, () => {
  const ACTIVE_SESSION_ID = "a0000000-0000-0000-0000-000000000004";
  const ACTIVE_CART_ID = "b0000000-0000-0000-0000-000000000004";
  const ACTIVE_ORDER_ID = "c0000000-0000-0000-0000-000000000004";

  beforeAll(async () => {
    await seedClient.query(
      `INSERT INTO customer_session
         (session_id, customer_id, is_authenticated, market_code, expires_at)
       VALUES ($1, 'cust_active_004', TRUE, 'ZA', NOW() + INTERVAL '1 year')
       ON CONFLICT (session_id) DO NOTHING`,
      [ACTIVE_SESSION_ID]
    );

    await seedClient.query(
      `INSERT INTO cart
         (cart_id, session_id, market_code, status, currency_code,
          once_off_subtotal, recurring_subtotal, tax_amount, credit_amount, payable_now)
       VALUES ($1, $2, 'ZA', 'CHECKED_OUT', 'ZAR', 0.00, 0.00, 0.00, 0.00, 0.00)
       ON CONFLICT (cart_id) DO NOTHING`,
      [ACTIVE_CART_ID, ACTIVE_SESSION_ID]
    );

    await seedClient.query(
      `INSERT INTO shop_order
         (order_id, cart_id, session_id, customer_id, market_code,
          external_order_reference, order_status, payment_status,
          verification_status, activation_status, total_amount, currency_code)
       VALUES ($1, $2, $3, 'cust_active_004', 'ZA', 'ORD-4004',
               'COMPLETED', 'SUCCESS', 'COMPLETED', 'ACTIVE',
               0.00, 'ZAR')
       ON CONFLICT (order_id) DO NOTHING`,
      [ACTIVE_ORDER_ID, ACTIVE_CART_ID, ACTIVE_SESSION_ID]
    );

    await seedClient.query(
      `INSERT INTO activation_status
         (activation_status_id, order_id, activation_state,
          esim_reference, esim_qr_payload, milestone_payload_json)
       VALUES (gen_random_uuid(), $1, 'ACTIVE',
               'esim_ref_active_004', 'LPA:1$smdp.example.com$ACTIVE_CODE_004',
               '[{"milestone":"ACTIVE","status":"SUCCESS"}]'::jsonb)
       ON CONFLICT DO NOTHING`,
      [ACTIVE_ORDER_ID]
    );
  });

  it("returns esimInstructions as a non-null object when activation_state = 'ACTIVE'", async () => {
    const res = await httpGet(`${baseUrl}/api/orders/${ACTIVE_ORDER_ID}`, {
      "x-session-id": ACTIVE_SESSION_ID,
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.esimInstructions).not.toBeNull();
    expect(typeof body.esimInstructions).toBe("object");
  });

  it("esimInstructions.qrPayload is 'LPA:1$smdp.example.com$ACTIVE_CODE_004' when activation_state = 'ACTIVE'", async () => {
    const res = await httpGet(`${baseUrl}/api/orders/${ACTIVE_ORDER_ID}`, {
      "x-session-id": ACTIVE_SESSION_ID,
    });
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const esim = body.esimInstructions as Record<string, unknown>;
    expect(esim.qrPayload).toBe("LPA:1$smdp.example.com$ACTIVE_CODE_004");
  });

  it("esimInstructions.reference is 'esim_ref_active_004' when activation_state = 'ACTIVE'", async () => {
    const res = await httpGet(`${baseUrl}/api/orders/${ACTIVE_ORDER_ID}`, {
      "x-session-id": ACTIVE_SESSION_ID,
    });
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const esim = body.esimInstructions as Record<string, unknown>;
    expect(esim.reference).toBe("esim_ref_active_004");
  });
});

// ---------------------------------------------------------------------------
// esimInstructions — non-null when activation_state = 'COMPLETED'
// ---------------------------------------------------------------------------

describe(`GET /api/orders/:orderId — esimInstructions populated when activation_state = 'COMPLETED'`, () => {
  const COMPLETED_SESSION_ID = "a0000000-0000-0000-0000-000000000005";
  const COMPLETED_CART_ID = "b0000000-0000-0000-0000-000000000005";
  const COMPLETED_ORDER_ID = "c0000000-0000-0000-0000-000000000005";

  beforeAll(async () => {
    await seedClient.query(
      `INSERT INTO customer_session
         (session_id, customer_id, is_authenticated, market_code, expires_at)
       VALUES ($1, 'cust_completed_005', TRUE, 'ZA', NOW() + INTERVAL '1 year')
       ON CONFLICT (session_id) DO NOTHING`,
      [COMPLETED_SESSION_ID]
    );

    await seedClient.query(
      `INSERT INTO cart
         (cart_id, session_id, market_code, status, currency_code,
          once_off_subtotal, recurring_subtotal, tax_amount, credit_amount, payable_now)
       VALUES ($1, $2, 'ZA', 'CHECKED_OUT', 'ZAR', 0.00, 0.00, 0.00, 0.00, 0.00)
       ON CONFLICT (cart_id) DO NOTHING`,
      [COMPLETED_CART_ID, COMPLETED_SESSION_ID]
    );

    await seedClient.query(
      `INSERT INTO shop_order
         (order_id, cart_id, session_id, customer_id, market_code,
          external_order_reference, order_status, payment_status,
          verification_status, activation_status, total_amount, currency_code)
       VALUES ($1, $2, $3, 'cust_completed_005', 'ZA', 'ORD-5005',
               'COMPLETED', 'SUCCESS', 'COMPLETED', 'COMPLETED',
               0.00, 'ZAR')
       ON CONFLICT (order_id) DO NOTHING`,
      [COMPLETED_ORDER_ID, COMPLETED_CART_ID, COMPLETED_SESSION_ID]
    );

    await seedClient.query(
      `INSERT INTO activation_status
         (activation_status_id, order_id, activation_state,
          esim_reference, esim_qr_payload, milestone_payload_json)
       VALUES (gen_random_uuid(), $1, 'COMPLETED',
               'esim_ref_completed_005', 'LPA:1$smdp.example.com$COMPLETED_CODE_005',
               '[{"milestone":"COMPLETED","status":"SUCCESS"}]'::jsonb)
       ON CONFLICT DO NOTHING`,
      [COMPLETED_ORDER_ID]
    );
  });

  it("returns esimInstructions as a non-null object when activation_state = 'COMPLETED'", async () => {
    const res = await httpGet(`${baseUrl}/api/orders/${COMPLETED_ORDER_ID}`, {
      "x-session-id": COMPLETED_SESSION_ID,
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.esimInstructions).not.toBeNull();
    expect(typeof body.esimInstructions).toBe("object");
  });

  it("esimInstructions.qrPayload is 'LPA:1$smdp.example.com$COMPLETED_CODE_005' when activation_state = 'COMPLETED'", async () => {
    const res = await httpGet(`${baseUrl}/api/orders/${COMPLETED_ORDER_ID}`, {
      "x-session-id": COMPLETED_SESSION_ID,
    });
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const esim = body.esimInstructions as Record<string, unknown>;
    expect(esim.qrPayload).toBe("LPA:1$smdp.example.com$COMPLETED_CODE_005");
  });

  it("esimInstructions.reference is 'esim_ref_completed_005' when activation_state = 'COMPLETED'", async () => {
    const res = await httpGet(`${baseUrl}/api/orders/${COMPLETED_ORDER_ID}`, {
      "x-session-id": COMPLETED_SESSION_ID,
    });
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const esim = body.esimInstructions as Record<string, unknown>;
    expect(esim.reference).toBe("esim_ref_completed_005");
  });
});

// ---------------------------------------------------------------------------
// Error envelope shape
// ---------------------------------------------------------------------------

describe("GET /api/orders/:orderId — error envelope contract", () => {
  it("404 response uses the standard {errorCode, message} envelope for 'nonexistent-order-id-abc'", async () => {
    const res = await httpGet(
      `${baseUrl}/api/orders/nonexistent-order-id-abc`,
      { "x-session-id": DEMO_SESSION_ID }
    );
    expect(res.statusCode).toBe(404);

    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(typeof body.errorCode).toBe("string");
    expect(typeof body.message).toBe("string");
    // Must NOT leak stack traces or SQL fragments
    expect(res.body).not.toMatch(/at Object\.|at async|\.sql|SELECT|FROM/i);
  });
});

// ---------------------------------------------------------------------------
// Query-string stripping: orderId must not include ?key=value
// ---------------------------------------------------------------------------

describe("GET /api/orders/:orderId — query-string stripping", () => {
  it("returns 200 for a valid orderId with an appended query string '?foo=bar'", async () => {
    const res = await httpGet(
      `${baseUrl}/api/orders/${DEMO_ORDER_ID}?foo=bar`,
      { "x-session-id": DEMO_SESSION_ID }
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body.orderStatus).toBe("PAYMENT_CONFIRMED");
  });
});

// ---------------------------------------------------------------------------
// Response must not expose raw DB column names
// ---------------------------------------------------------------------------

describe("GET /api/orders/:orderId — response field naming", () => {
  it("does not expose raw DB column names (order_id, cart_id, session_id, etc.)", async () => {
    const res = await httpGet(`${baseUrl}/api/orders/${DEMO_ORDER_ID}`, {
      "x-session-id": DEMO_SESSION_ID,
    });
    expect(res.statusCode).toBe(200);

    const rawKeys = Object.keys(
      JSON.parse(res.body) as Record<string, unknown>
    );
    for (const key of rawKeys) {
      expect(key).not.toMatch(/^[a-z]+_[a-z]+/);
    }
  });
});
