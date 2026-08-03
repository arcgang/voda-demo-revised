"use strict";

const http = require("http");
const { Pool } = require("pg");

const DB_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
if (!DB_URL) {
  throw new Error(
    "Missing required environment variable: TEST_DATABASE_URL or DATABASE_URL"
  );
}

const PORT = parseInt(process.env.API_PORT || "3001", 10);

const pool = new Pool({ connectionString: DB_URL });

const ALLOWED_IMPLICATIONS = new Set([
  "kyc_required",
  "esim_only",
  "delivery_required",
]);

const ALLOWED_CATEGORIES = new Set(["sim", "esim"]);

const MARKET_CODE_RE = /^[A-Z]{2,3}$/;

function sendJson(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(json);
}

/**
 * Resolves the effective market code for a request via a complete priority chain:
 *   1. ?market= query parameter (highest priority)
 *   2. Authenticated session (session_id cookie → customer_session.market_code)
 *   3. X-Market-Code request header
 *   4. Path segment (base input / lowest priority)
 */
async function resolveMarketCode(req, searchParams, pathMarketCode) {
  const queryMarket = (searchParams.get("market") || "").toUpperCase();
  if (queryMarket) return queryMarket;

  const cookieHeader = req.headers["cookie"] || "";
  const sessionMatch = cookieHeader.match(/(?:^|;\s*)session_id=([^;]+)/);
  if (sessionMatch) {
    const sessionId = decodeURIComponent(sessionMatch[1]);
    try {
      const result = await pool.query(
        "SELECT market_code FROM customer_session WHERE session_id = $1 AND expires_at > NOW()",
        [sessionId]
      );
      if (result.rows.length > 0) return result.rows[0].market_code;
    } catch (sessionErr) {
      // malformed session_id (e.g. non-UUID) causes a PostgreSQL type error — skip and continue
      console.warn("resolveMarketCode: session lookup failed, falling through", sessionErr instanceof Error ? sessionErr.message : sessionErr);
    }
  }

  const headerMarket = (req.headers["x-market-code"] || "").toUpperCase();
  if (headerMarket) return headerMarket;

  return pathMarketCode;
}

async function handleCatalog(req, res, pathMarketCode, searchParams) {
  const marketCode = await resolveMarketCode(req, searchParams, pathMarketCode);

  if (!MARKET_CODE_RE.test(marketCode)) {
    return sendJson(res, 400, {
      error: "Invalid market code format. Expected 2–3 uppercase letters (e.g. ZA, TZ).",
    });
  }

  const category = (searchParams.get("category") || "").toLowerCase();
  if (category && !ALLOWED_CATEGORIES.has(category)) {
    return sendJson(res, 400, {
      error: `Invalid category '${category}'. Allowed values: sim, esim.`,
    });
  }

  const marketCheck = await pool.query(
    "SELECT market_code FROM market_config WHERE market_code = $1",
    [marketCode]
  );
  if (marketCheck.rows.length === 0) {
    return sendJson(res, 404, { error: "Market not found" });
  }

  const cursor = searchParams.get("cursor") || null;
  const params = [marketCode];
  let categoryClause = "";
  if (category) {
    params.push(category);
    categoryClause = `AND LOWER(product_type) = $${params.length}`;
  }
  let cursorClause = "";
  if (cursor) {
    params.push(cursor);
    cursorClause = `AND product_id > $${params.length}`;
  }

  const sql = `
    SELECT product_id, product_type, name,
           price_once_off, price_recurring, metadata_json
    FROM product_cache
    WHERE market_code = $1
      AND availability_status != 'UNAVAILABLE'
      AND (
        metadata_json->>'availableInMarket' IS NULL
        OR metadata_json->>'availableInMarket' != 'false'
      )
      ${categoryClause}
      ${cursorClause}
    ORDER BY product_id
    LIMIT 200
  `;

  const result = await pool.query(sql, params);

  const products = result.rows.map((row) => {
    const meta = row.metadata_json || {};
    const rawImplications = Array.isArray(meta.activationImplications)
      ? meta.activationImplications
      : [];
    const activationImplications = rawImplications.filter((i) =>
      ALLOWED_IMPLICATIONS.has(i)
    );
    const compatiblePlanIds = Array.isArray(meta.compatiblePlanIds)
      ? meta.compatiblePlanIds
      : [];

    return {
      id: row.product_id,
      name: row.name,
      category: row.product_type.toLowerCase(),
      price: row.price_once_off,
      activationImplications,
      compatiblePlanIds,
      availableInMarket: meta.availableInMarket ?? true,
    };
  });

  sendJson(res, 200, { products });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const match = url.pathname.match(/^\/api\/markets\/([^/]+)\/catalog$/);

  if (req.method === "GET" && match) {
    const pathMarketCode = match[1].toUpperCase();
    try {
      await handleCatalog(req, res, pathMarketCode, url.searchParams);
    } catch (err) {
      console.error("Catalog handler error:", err);
      sendJson(res, 500, { error: "Internal server error" });
    }
    return;
  }

  sendJson(res, 404, { error: "Not found" });
});

server.listen(PORT, () => {
  console.log(`Voda demo API server listening on port ${PORT}`);
});
