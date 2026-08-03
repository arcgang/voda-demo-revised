import * as http from "http";
import { URL } from "url";
import { getPool } from "../db";
import { MarketContextService } from "./marketContextService";

const marketContextService = new MarketContextService();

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

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

export async function handleCatalogRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  marketCode: string
): Promise<void> {
  const reqUrl = new URL(req.url ?? "/", `http://localhost`);
  const category = reqUrl.searchParams.get("category") ?? null;

  let marketContext: Awaited<
    ReturnType<MarketContextService["resolveMarket"]>
  >;
  try {
    marketContext = await marketContextService.resolveMarket(marketCode);
  } catch (err) {
    sendJson(res, 404, {
      errorCode: "MARKET_NOT_FOUND",
      message: `Market '${marketCode}' is not configured.`,
    });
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
      ORDER BY product_id
    `;
    params = [marketCode, marketContext.currency, productType];
  } else {
    query = `
      SELECT product_id, product_type, name, price_once_off, $2::varchar AS currency_code
      FROM product_cache
      WHERE market_code = $1
      ORDER BY product_id
    `;
    params = [marketCode, marketContext.currency];
  }

  const result = await pool.query<ProductCacheRow>(query, params);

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
