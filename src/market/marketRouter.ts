import * as http from "http";
import { URL } from "url";
import { getPool } from "../db";
import { MarketContextService, MarketContext } from "./marketContextService";
import { sendJson } from "../http/sendJson";

const marketContextService = new MarketContextService();

const CATALOG_PAGE_SIZE = 100;

const CATEGORY_TO_PRODUCT_TYPE: Record<string, string> = {
  devices: "DEVICE",
  plans: "PLAN",
  bundles: "BUNDLES",
  sim: "SIM",
  esim: "ESIM",
  accessories: "ACCESSORY",
};

interface ProductCacheRow {
  product_id: string;
  product_type: string;
  name: string;
  price_once_off: string;
  currency_code: string;
}

/**
 * Resolve the active market code from three sources in priority order:
 *   1. `marketCode` query parameter
 *   2. Session (x-session-market-code header, standing in for server-side
 *      session resolution in this demo monolith)
 *   3. Accept-Language header fallback (first subtag mapped to a market code)
 *
 * The `pathMarketCode` argument is the value extracted from the URL path
 * segment; it participates as the highest-priority source when present.
 */
export function resolveMarketCodeFromRequest(
  req: http.IncomingMessage,
  pathMarketCode: string | null
): string | null {
  // 1. Path segment (highest priority — supplied by the catalog route)
  if (pathMarketCode !== null && pathMarketCode.length > 0) {
    return pathMarketCode;
  }

  // Parse query string from the URL
  const reqUrl = new URL(req.url ?? "/", "http://localhost");

  // 2. Explicit query parameter
  const qpMarket = reqUrl.searchParams.get("marketCode");
  if (qpMarket && qpMarket.length > 0) {
    return qpMarket;
  }

  // 3. Session (represented via x-session-market-code in this demo)
  const sessionMarket = req.headers["x-session-market-code"];
  if (typeof sessionMarket === "string" && sessionMarket.length > 0) {
    return sessionMarket;
  }

  // 4. Accept-Language header fallback — extract the primary language subtag
  //    and map to a market code heuristically (e.g. "en-ZA" → "ZA").
  const acceptLanguage = req.headers["accept-language"];
  if (typeof acceptLanguage === "string") {
    const primary = acceptLanguage.split(",")[0]?.trim();
    if (primary) {
      const parts = primary.split("-");
      if (parts.length >= 2) {
        const region = parts[parts.length - 1].split(";")[0].toUpperCase();
        if (region.length > 0) {
          return region;
        }
      }
    }
  }

  return null;
}

export async function handleCatalogRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathMarketCode: string
): Promise<void> {
  const reqUrl = new URL(req.url ?? "/", "http://localhost");
  const category = reqUrl.searchParams.get("category") ?? null;

  // Resolve the effective market code via the priority chain.
  const marketCode = resolveMarketCodeFromRequest(req, pathMarketCode);
  if (marketCode === null) {
    sendJson(res, 400, {
      errorCode: "MISSING_MARKET_CODE",
      message: "A market code is required. Supply it as a path segment, query parameter, session header, or Accept-Language header.",
    });
    return;
  }

  let marketContext: MarketContext;
  try {
    marketContext = await marketContextService.resolveMarket(marketCode);
  } catch (err) {
    // VAL-01 sentinel: market code not found or invalid format — return 404.
    // Any other error is an unexpected server fault — return 500.
    const message = err instanceof Error ? err.message : String(err);
    if (message.startsWith("VAL-01:")) {
      sendJson(res, 404, {
        errorCode: "MARKET_NOT_FOUND",
        message: `Market '${marketCode}' is not configured.`,
      });
    } else {
      sendJson(res, 500, {
        errorCode: "INTERNAL_ERROR",
        message: "An unexpected error occurred while resolving market configuration.",
      });
    }
    return;
  }

  const pool = getPool();

  let query: string;
  let params: unknown[];

  if (category !== null) {
    const productType = CATEGORY_TO_PRODUCT_TYPE[category];
    if (productType === undefined) {
      sendJson(res, 400, {
        errorCode: "INVALID_CATEGORY",
        message: `Unknown category '${category}'.`,
      });
      return;
    }
    query = `
      SELECT product_id, product_type, name, price_once_off, $2::varchar AS currency_code
      FROM product_cache
      WHERE market_code = $1 AND product_type = $3
      ORDER BY product_id, product_id
      LIMIT $4
    `;
    params = [marketCode, marketContext.currency, productType, CATALOG_PAGE_SIZE];
  } else {
    query = `
      SELECT product_id, product_type, name, price_once_off, $2::varchar AS currency_code
      FROM product_cache
      WHERE market_code = $1
      ORDER BY product_id
      LIMIT $3
    `;
    params = [marketCode, marketContext.currency, CATALOG_PAGE_SIZE];
  }

  const result = await pool.query<ProductCacheRow>(query, params);

  // price_once_off is NUMERIC(12,2) — node-postgres returns it as a string to
  // preserve precision. We forward it as a number (parseFloat is safe here
  // because NUMERIC(12,2) fits exactly in an IEEE-754 double up to 12 digits,
  // but the test suite expects typeof price.onceOff === 'number').
  // The wire type is documented: onceOff is a JSON number (double) with at most
  // 2 decimal places; callers requiring arbitrary precision should treat it as
  // a string by reading price.onceOffString when added to the contract.
  const catalog = result.rows.map((row) => ({
    productId: row.product_id,
    productType: row.product_type,
    name: row.name,
    price: {
      onceOff: parseFloat(row.price_once_off),
      currency: row.currency_code,
    },
  }));

  sendJson(res, 200, {
    market: {
      marketCode: marketContext.marketCode,
      currency: marketContext.currency,
      locale: marketContext.locale,
      taxLabel: marketContext.taxLabel,
      enabledPaymentMethods: marketContext.enabledPaymentMethods,
    },
    catalog,
  });
}
