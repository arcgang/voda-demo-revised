/**
 * Acceptance tests: ConsentService.recordConsent and POST /api/consent
 *
 * These tests verify the two acceptance criteria for this task:
 *   AC-1: Consent submissions create rows in consent_record with session_id,
 *         customer_id (where known), purpose_code, granted,
 *         source_channel = 'WEB', and a recorded_at timestamp.
 *   AC-2: Every consent_record write also produces a CONSENT_CAPTURED
 *         audit_event row with event_type = 'CONSENT_CAPTURED',
 *         event_category = 'COMPLIANCE', actor_type = 'CUSTOMER', and
 *         payload_json containing at minimum purpose_code and granted.
 *
 * The tests are intentionally integration-level: they call the real
 * ConsentService against a live database and then inspect the persisted rows.
 * They will FAIL until ConsentService and POST /api/consent are implemented.
 */

import * as path from "path";
import * as fs from "fs/promises";
import { Client } from "pg";
import { getClient } from "../migration/helpers";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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
      // not found — try next
    }
  }
  throw new Error(
    `No migration SQL file found. Expected one of: ${candidates.join(", ")}`
  );
}

/** Insert a minimal market_config row (idempotent). */
async function ensureMarket(client: Client, marketCode: string): Promise<void> {
  await client.query(
    `INSERT INTO market_config
       (market_code, market_name, locale_code, currency_code, tax_label)
     VALUES ($1, $2, 'en-ZA', 'ZAR', 'VAT')
     ON CONFLICT (market_code) DO NOTHING`,
    [marketCode, `Test Market ${marketCode}`]
  );
}

/** Insert a customer_session row and return its UUID. */
async function createSession(
  client: Client,
  marketCode: string,
  customerId?: string
): Promise<string> {
  const result = await client.query<{ session_id: string }>(
    `INSERT INTO customer_session
       (session_id, customer_id, is_authenticated, market_code, expires_at)
     VALUES (gen_random_uuid(), $1, $2, $3, NOW() + INTERVAL '1 hour')
     RETURNING session_id`,
    [customerId ?? null, customerId != null, marketCode]
  );
  return result.rows[0].session_id;
}

// ---------------------------------------------------------------------------
// Import the module under test.
// ConsentService is expected at src/consent/consentService.ts and must export:
//
//   interface ConsentEntry {
//     purposeCode: string;
//     granted: boolean;
//   }
//
//   class ConsentService {
//     async recordConsent(
//       sessionId: string,
//       purposes: ConsentEntry[],
//       customerId?: string
//     ): Promise<void>
//   }
//
// The import will throw MODULE_NOT_FOUND until the file is created, which
// causes every test in this suite to fail (the intended red state).
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { ConsentService } = require("../../src/consent/consentService");

// ---------------------------------------------------------------------------
// Suite 1: ConsentService.recordConsent — consent_record rows
// ---------------------------------------------------------------------------

describe("ConsentService.recordConsent — consent_record persistence", () => {
  let client: Client;
  let sessionId: string;
  const MARKET = "CS1";

  beforeAll(async () => {
    client = await getClient();
    const sql = await findMigrationSql();
    await client.query(sql);
    await ensureMarket(client, MARKET);
    sessionId = await createSession(client, MARKET);
  });

  afterAll(async () => {
    await client.end();
  });

  it("inserts one consent_record row per purpose entry", async () => {
    const service = new ConsentService();
    await service.recordConsent(sessionId, [
      { purposeCode: "MARKETING", granted: false },
      { purposeCode: "PERSONALIZATION", granted: true },
    ]);

    const result = await client.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM consent_record WHERE session_id = $1`,
      [sessionId]
    );
    expect(result.rows[0].count).toBe("2");
  });

  it("stores the exact session_id on the consent_record row", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "MARKETING", granted: true },
    ]);

    const result = await client.query<{ session_id: string }>(
      `SELECT session_id FROM consent_record
       WHERE session_id = $1 AND purpose_code = 'MARKETING'`,
      [sid]
    );
    expect(result.rows.length).toBe(1);
    expect(result.rows[0].session_id).toBe(sid);
  });

  it("stores customer_id when provided", async () => {
    const service = new ConsentService();
    const customerId = "cust_consent_test_001";
    const sid = await createSession(client, MARKET, customerId);
    await service.recordConsent(
      sid,
      [{ purposeCode: "PERSONALIZATION", granted: false }],
      customerId
    );

    const result = await client.query<{ customer_id: string }>(
      `SELECT customer_id FROM consent_record
       WHERE session_id = $1 AND purpose_code = 'PERSONALIZATION'`,
      [sid]
    );
    expect(result.rows.length).toBe(1);
    expect(result.rows[0].customer_id).toBe(customerId);
  });

  it("stores null customer_id when not provided", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "MARKETING", granted: false },
    ]);

    const result = await client.query<{ customer_id: string | null }>(
      `SELECT customer_id FROM consent_record
       WHERE session_id = $1 AND purpose_code = 'MARKETING'`,
      [sid]
    );
    expect(result.rows.length).toBe(1);
    expect(result.rows[0].customer_id).toBeNull();
  });

  it("stores the exact purpose_code on each row", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "MARKETING", granted: true },
      { purposeCode: "PERSONALIZATION", granted: false },
    ]);

    const result = await client.query<{ purpose_code: string }>(
      `SELECT purpose_code FROM consent_record
       WHERE session_id = $1
       ORDER BY purpose_code`,
      [sid]
    );
    expect(result.rows.map((r) => r.purpose_code)).toEqual([
      "MARKETING",
      "PERSONALIZATION",
    ]);
  });

  it("stores the exact granted boolean for each purpose", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "MARKETING", granted: false },
      { purposeCode: "PERSONALIZATION", granted: true },
    ]);

    const result = await client.query<{
      purpose_code: string;
      granted: boolean;
    }>(
      `SELECT purpose_code, granted FROM consent_record
       WHERE session_id = $1
       ORDER BY purpose_code`,
      [sid]
    );
    const marketingRow = result.rows.find((r) => r.purpose_code === "MARKETING");
    if (!marketingRow) throw new Error("MARKETING row not found");
    expect(marketingRow.granted).toBe(false);
    const personalizationRow = result.rows.find((r) => r.purpose_code === "PERSONALIZATION");
    if (!personalizationRow) throw new Error("PERSONALIZATION row not found");
    expect(personalizationRow.granted).toBe(true);
  });

  it("stores source_channel = 'WEB' on every row", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "MARKETING", granted: true },
    ]);

    const result = await client.query<{ source_channel: string }>(
      `SELECT source_channel FROM consent_record WHERE session_id = $1`,
      [sid]
    );
    expect(result.rows.length).toBe(1);
    expect(result.rows[0].source_channel).toBe("WEB");
  });

  it("stores a non-null recorded_at timestamp on every row", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "MARKETING", granted: false },
    ]);

    const result = await client.query<{ recorded_at: Date | null }>(
      `SELECT recorded_at FROM consent_record WHERE session_id = $1`,
      [sid]
    );
    expect(result.rows.length).toBe(1);
    expect(result.rows[0].recorded_at).not.toBeNull();
  });

  it("assigns a distinct UUID consent_record_id to each row", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "MARKETING", granted: true },
      { purposeCode: "PERSONALIZATION", granted: true },
    ]);

    const result = await client.query<{ consent_record_id: string }>(
      `SELECT consent_record_id FROM consent_record
       WHERE session_id = $1
       ORDER BY purpose_code`,
      [sid]
    );
    expect(result.rows.length).toBe(2);
    const ids = result.rows.map((r) => r.consent_record_id);
    expect(ids[0]).not.toBe(ids[1]);
    // Both must be valid UUID format
    const uuidRe =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    expect(ids[0]).toMatch(uuidRe);
    expect(ids[1]).toMatch(uuidRe);
  });
});

// ---------------------------------------------------------------------------
// Suite 2: ConsentService.recordConsent — audit_event rows (AC-2)
// ---------------------------------------------------------------------------

describe("ConsentService.recordConsent — audit_event (CONSENT_CAPTURED)", () => {
  let client: Client;
  const MARKET = "CS2";

  beforeAll(async () => {
    client = await getClient();
    const sql = await findMigrationSql();
    await client.query(sql);
    await ensureMarket(client, MARKET);
  });

  afterAll(async () => {
    await client.end();
  });

  it("inserts one audit_event row per purpose entry", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "MARKETING", granted: false },
      { purposeCode: "PERSONALIZATION", granted: true },
    ]);

    const result = await client.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM audit_event
       WHERE session_id = $1 AND event_type = 'CONSENT_CAPTURED'`,
      [sid]
    );
    expect(result.rows[0].count).toBe("2");
  });

  it("stores event_type = 'CONSENT_CAPTURED' on every audit row", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "MARKETING", granted: true },
    ]);

    const result = await client.query<{ event_type: string }>(
      `SELECT event_type FROM audit_event
       WHERE session_id = $1 AND event_type = 'CONSENT_CAPTURED'`,
      [sid]
    );
    expect(result.rows.length).toBe(1);
    expect(result.rows[0].event_type).toBe("CONSENT_CAPTURED");
  });

  it("stores event_category = 'COMPLIANCE' on every audit row", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "MARKETING", granted: true },
    ]);

    const result = await client.query<{ event_category: string }>(
      `SELECT event_category FROM audit_event
       WHERE session_id = $1 AND event_type = 'CONSENT_CAPTURED'`,
      [sid]
    );
    expect(result.rows.length).toBe(1);
    expect(result.rows[0].event_category).toBe("COMPLIANCE");
  });

  it("stores actor_type = 'CUSTOMER' on every audit row", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "PERSONALIZATION", granted: false },
    ]);

    const result = await client.query<{ actor_type: string }>(
      `SELECT actor_type FROM audit_event
       WHERE session_id = $1 AND event_type = 'CONSENT_CAPTURED'`,
      [sid]
    );
    expect(result.rows.length).toBe(1);
    expect(result.rows[0].actor_type).toBe("CUSTOMER");
  });

  it("stores purpose_code in payload_json for each audit row", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "MARKETING", granted: false },
    ]);

    const result = await client.query<{ payload_json: Record<string, unknown> }>(
      `SELECT payload_json FROM audit_event
       WHERE session_id = $1 AND event_type = 'CONSENT_CAPTURED'`,
      [sid]
    );
    expect(result.rows.length).toBe(1);
    expect(result.rows[0].payload_json["purpose_code"]).toBe("MARKETING");
  });

  it("stores granted in payload_json for each audit row", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "PERSONALIZATION", granted: true },
    ]);

    const result = await client.query<{ payload_json: Record<string, unknown> }>(
      `SELECT payload_json FROM audit_event
       WHERE session_id = $1 AND event_type = 'CONSENT_CAPTURED'`,
      [sid]
    );
    expect(result.rows.length).toBe(1);
    expect(result.rows[0].payload_json["granted"]).toBe(true);
  });

  it("payload_json purpose_code matches the specific purpose for each row", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "MARKETING", granted: false },
      { purposeCode: "PERSONALIZATION", granted: true },
    ]);

    const result = await client.query<{
      payload_json: Record<string, unknown>;
    }>(
      `SELECT payload_json FROM audit_event
       WHERE session_id = $1 AND event_type = 'CONSENT_CAPTURED'
       ORDER BY payload_json->>'purpose_code'`,
      [sid]
    );
    expect(result.rows.length).toBe(2);
    expect(result.rows[0].payload_json["purpose_code"]).toBe("MARKETING");
    expect(result.rows[0].payload_json["granted"]).toBe(false);
    expect(result.rows[1].payload_json["purpose_code"]).toBe("PERSONALIZATION");
    expect(result.rows[1].payload_json["granted"]).toBe(true);
  });

  it("stores the session_id on every audit_event row", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "MARKETING", granted: true },
    ]);

    const result = await client.query<{ session_id: string }>(
      `SELECT session_id FROM audit_event
       WHERE session_id = $1 AND event_type = 'CONSENT_CAPTURED'`,
      [sid]
    );
    expect(result.rows.length).toBe(1);
    expect(result.rows[0].session_id).toBe(sid);
  });
});

// ---------------------------------------------------------------------------
// Suite 3: Transactional coupling — both rows commit or neither does
// ---------------------------------------------------------------------------

describe("ConsentService.recordConsent — transactional coupling", () => {
  let client: Client;
  const MARKET = "CS3";

  beforeAll(async () => {
    client = await getClient();
    const sql = await findMigrationSql();
    await client.query(sql);
    await ensureMarket(client, MARKET);
  });

  afterAll(async () => {
    await client.end();
  });

  it("both consent_record and audit_event rows appear after a successful call", async () => {
    const service = new ConsentService();
    const sid = await createSession(client, MARKET);
    await service.recordConsent(sid, [
      { purposeCode: "MARKETING", granted: true },
    ]);

    const consentCount = await client.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM consent_record WHERE session_id = $1`,
      [sid]
    );
    const auditCount = await client.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM audit_event
       WHERE session_id = $1 AND event_type = 'CONSENT_CAPTURED'`,
      [sid]
    );
    expect(consentCount.rows[0].count).toBe("1");
    expect(auditCount.rows[0].count).toBe("1");
  });

  it("leaves zero consent_record rows and zero audit_event rows when session_id does not exist", async () => {
    const service = new ConsentService();
    const nonExistentSessionId = "00000000-0000-0000-0000-000000000000";

    await expect(
      service.recordConsent(nonExistentSessionId, [
        { purposeCode: "MARKETING", granted: false },
      ])
    ).rejects.toThrow();

    const consentCount = await client.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM consent_record
       WHERE session_id = $1`,
      [nonExistentSessionId]
    );
    const auditCount = await client.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM audit_event
       WHERE session_id = $1`,
      [nonExistentSessionId]
    );
    expect(consentCount.rows[0].count).toBe("0");
    expect(auditCount.rows[0].count).toBe("0");
  });
});

// ---------------------------------------------------------------------------
// Suite 4: POST /api/consent HTTP endpoint
// ---------------------------------------------------------------------------

describe("POST /api/consent — HTTP endpoint", () => {
  let client: Client;
  // The server module is expected at src/server.ts and must listen on
  // process.env.PORT or a default port.  The import will fail until the
  // module exists, keeping all tests in this suite in the red state.
  let app: import("http").Server;
  let baseUrl: string;

  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const http = require("http") as typeof import("http");

  const MARKET = "CS4";

  async function post(
    path: string,
    body: unknown
  ): Promise<{ status: number; body: unknown }> {
    return new Promise((resolve, reject) => {
      const data = JSON.stringify(body);
      const url = new URL(path, baseUrl);
      const req = http.request(
        {
          hostname: url.hostname,
          port: url.port,
          path: url.pathname,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(data),
          },
        },
        (res) => {
          let raw = "";
          res.on("data", (chunk: string) => (raw += chunk));
          res.on("end", () => {
            let parsed: unknown;
            try {
              parsed = JSON.parse(raw);
            } catch {
              parsed = raw;
            }
            resolve({ status: res.statusCode ?? 0, body: parsed });
          });
        }
      );
      req.on("error", reject);
      req.write(data);
      req.end();
    });
  }

  beforeAll(async () => {
    client = await getClient();
    const sql = await findMigrationSql();
    await client.query(sql);
    await ensureMarket(client, MARKET);

    // Start the application server.  The server module must export a
    // `createApp` function or a `startServer` function that returns an
    // http.Server or a listening Express app.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const serverModule = require("../../src/server");
    if (typeof serverModule.startServer === "function") {
      app = await serverModule.startServer();
    } else if (typeof serverModule.createApp === "function") {
      app = serverModule.createApp().listen(0);
      await new Promise<void>((resolve) => app.once("listening", resolve));
    } else {
      app = serverModule.default ?? serverModule.app;
    }

    const address = app.address() as { port: number };
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await client.end();
    await new Promise<void>((resolve, reject) =>
      app.close((err) => (err ? reject(err) : resolve()))
    );
  });

  it("returns HTTP 200 for a valid request with two purposes", async () => {
    const sid = await createSession(client, MARKET);
    const { status } = await post("/api/consent", {
      sessionId: sid,
      purposes: [
        { purposeCode: "MARKETING", granted: false },
        { purposeCode: "PERSONALIZATION", granted: true },
      ],
    });
    expect(status).toBe(200);
  });

  it("persists one consent_record row per purpose via the HTTP endpoint", async () => {
    const sid = await createSession(client, MARKET);
    await post("/api/consent", {
      sessionId: sid,
      purposes: [
        { purposeCode: "MARKETING", granted: false },
        { purposeCode: "PERSONALIZATION", granted: true },
      ],
    });

    const result = await client.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM consent_record WHERE session_id = $1`,
      [sid]
    );
    expect(result.rows[0].count).toBe("2");
  });

  it("persists one audit_event row per purpose via the HTTP endpoint", async () => {
    const sid = await createSession(client, MARKET);
    await post("/api/consent", {
      sessionId: sid,
      purposes: [
        { purposeCode: "MARKETING", granted: true },
        { purposeCode: "PERSONALIZATION", granted: false },
      ],
    });

    const result = await client.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM audit_event
       WHERE session_id = $1 AND event_type = 'CONSENT_CAPTURED'`,
      [sid]
    );
    expect(result.rows[0].count).toBe("2");
  });

  it("stores source_channel = 'WEB' on rows created via the HTTP endpoint", async () => {
    const sid = await createSession(client, MARKET);
    await post("/api/consent", {
      sessionId: sid,
      purposes: [{ purposeCode: "MARKETING", granted: false }],
    });

    const result = await client.query<{ source_channel: string }>(
      `SELECT source_channel FROM consent_record WHERE session_id = $1`,
      [sid]
    );
    expect(result.rows.length).toBe(1);
    expect(result.rows[0].source_channel).toBe("WEB");
  });

  it("returns HTTP 400 when sessionId is missing", async () => {
    const { status } = await post("/api/consent", {
      purposes: [{ purposeCode: "MARKETING", granted: false }],
    });
    expect(status).toBe(400);
  });

  it("returns HTTP 400 when purposes array is missing", async () => {
    const sid = "00000000-0000-0000-0000-111111111111";
    const { status } = await post("/api/consent", { sessionId: sid });
    expect(status).toBe(400);
  });

  it("returns HTTP 400 when purposes array is empty", async () => {
    const sid = "00000000-0000-0000-0000-222222222222";
    const { status } = await post("/api/consent", {
      sessionId: sid,
      purposes: [],
    });
    expect(status).toBe(400);
  });

  it("stores the optional customerId on consent_record rows when provided", async () => {
    const customerId = "cust_http_test_001";
    const sid = await createSession(client, MARKET, customerId);
    await post("/api/consent", {
      sessionId: sid,
      customerId,
      purposes: [{ purposeCode: "MARKETING", granted: true }],
    });

    const result = await client.query<{ customer_id: string }>(
      `SELECT customer_id FROM consent_record WHERE session_id = $1`,
      [sid]
    );
    expect(result.rows.length).toBe(1);
    expect(result.rows[0].customer_id).toBe(customerId);
  });

  it("returns an error body conforming to the documented error envelope on 400", async () => {
    const { status, body } = await post("/api/consent", {
      purposes: [{ purposeCode: "MARKETING", granted: false }],
    });
    expect(status).toBe(400);
    const b = body as Record<string, unknown>;
    expect(typeof b["errorCode"]).toBe("string");
    expect(typeof b["message"]).toBe("string");
  });

  it("returns HTTP 500 with the documented error envelope and no SQL fragment when the database rejects the write", async () => {
    // A well-formed UUID that is not present in customer_session causes the
    // consent_record FK constraint to fire, making ConsentService throw.
    const nonExistentSessionId = "ffffffff-ffff-ffff-ffff-ffffffffffff";
    const { status, body } = await post("/api/consent", {
      sessionId: nonExistentSessionId,
      purposes: [{ purposeCode: "MARKETING", granted: false }],
    });
    expect(status).toBe(500);
    const b = body as Record<string, unknown>;
    expect(typeof b["errorCode"]).toBe("string");
    expect(b["errorCode"]).toBe("INTERNAL_ERROR");
    expect(typeof b["message"]).toBe("string");
    // The response must not expose raw SQL text to the client.
    const msg = b["message"] as string;
    expect(msg).not.toMatch(/violates foreign key constraint/i);
    expect(msg).not.toMatch(/consent_record/i);
    expect(msg).not.toMatch(/customer_session/i);
  });

  it("returns HTTP 404 for an unknown path", async () => {
    const { status } = await post("/api/unknown", {});
    expect(status).toBe(404);
  });
});
