"use strict";

const http = require("http");
const { Pool } = require("pg");

const DB_URL =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  "postgresql://postgres:postgres@localhost:5432/voda_demo_test";

const PORT = parseInt(process.env.API_PORT || "3001", 10);

const pool = new Pool({ connectionString: DB_URL });

const ALLOWED_IMPLICATIONS = new Set([
  "kyc_required",
  "esim_only",
  "delivery_required",
]);

function sendJson(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(json);
}

async function handleCatalog(req, res, marketCode, searchParams) {
  const category = (searchParams.get("category") || "").toLowerCase();

  const marketCheck = await pool.query(
    "SELECT market_code FROM market_config WHERE market_code = $1",
    [marketCode]
  );
  if (marketCheck.rowCount === 0) {
    return sendJson(res, 404, { error: "Market not found" });
  }

  const params = [marketCode];
  let categoryClause = "";
  if (category) {
    params.push(category);
    categoryClause = `AND LOWER(product_type) = $${params.length}`;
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
      price: {
        onceOff: parseFloat(row.price_once_off),
        recurring: parseFloat(row.price_recurring),
      },
      activationImplications,
      compatiblePlanIds,
      availableInMarket: true,
    };
  });

  sendJson(res, 200, { products });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const match = url.pathname.match(/^\/api\/markets\/([^/]+)\/catalog$/);

  if (req.method === "GET" && match) {
    const marketCode = match[1].toUpperCase();
    try {
      await handleCatalog(req, res, marketCode, url.searchParams);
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
