import * as http from "http";
import { getPool } from "../../db";
import { MarketContextService } from "../../market/marketContextService";
import { resolveMarketCode } from "../../middleware/resolveMarket";
import { sendJson } from "../../utils/http";

const marketContextService = new MarketContextService();

// Demo: fixed activation fee seeded per market.
const ACTIVATION_FEE_BY_MARKET: Record<string, number> = {
  ZA: 149.0,
  TZ: 2000.0,
  MZ: 50.0,
};

// Tax rate derived from market currency — all Vodacom demo markets use 15%.
const TAX_RATE_BY_CURRENCY: Record<string, number> = {
  ZAR: 0.15,
  TZS: 0.15,
  MZN: 0.15,
};

interface DeviceRow {
  product_id: string;
  product_type: string;
  name: string;
  price_once_off: string;
  price_recurring: string;
  metadata_json: Record<string, unknown>;
}

interface PlanRow {
  product_id: string;
  name: string;
  price_recurring: string;
  metadata_json: Record<string, unknown>;
}

interface AddonRow {
  product_id: string;
  name: string;
  price_recurring: string;
  metadata_json: Record<string, unknown>;
}

export async function handleBundleOptionsRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  productId: string
): Promise<void> {
  // Guard against a whitespace-only URL-encoded segment (e.g. %20).
  if (productId.trim().length === 0) {
    sendJson(res, 400, {
      errorCode: "INVALID_PRODUCT_ID",
      message: "productId must not be empty.",
    });
    return;
  }

  // Resolve market_code from query param or x-market-code header.
  const marketCode = resolveMarketCode(req);
  if (!marketCode) {
    sendJson(res, 400, {
      errorCode: "MARKET_CODE_REQUIRED",
      message:
        "A market_code query parameter or x-market-code header is required.",
    });
    return;
  }

  // Validate market exists.
  let marketContext: Awaited<
    ReturnType<MarketContextService["resolveMarket"]>
  >;
  try {
    marketContext = await marketContextService.resolveMarket(marketCode);
  } catch (err) {
    // VAL-01 errors from resolveMarket signal a not-found market — return 400.
    // Any other error (DB connection failure, timeout, etc.) is a server fault.
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.startsWith("VAL-01")) {
      sendJson(res, 400, {
        errorCode: "MARKET_NOT_FOUND",
        message: `Market '${marketCode}' is not recognised.`,
      });
      return;
    }
    throw err;
  }

  const pool = getPool();

  // Fetch the device row.
  const deviceResult = await pool.query<DeviceRow>(
    `SELECT product_id, product_type, name, price_once_off,
            price_recurring, metadata_json
     FROM product_cache
     WHERE product_id = $1 AND market_code = $2
     LIMIT 1`,
    [productId, marketCode]
  );

  if (deviceResult.rows.length === 0) {
    sendJson(res, 404, {
      errorCode: "PRODUCT_NOT_FOUND",
      message: "The requested product could not be found.",
    });
    return;
  }

  const deviceRow = deviceResult.rows[0];

  if (deviceRow.product_type !== "DEVICE") {
    sendJson(res, 404, {
      errorCode: "PRODUCT_NOT_DEVICE",
      message: "Bundle options are only available for device products.",
    });
    return;
  }

  // Fetch all PLAN rows for the market.
  const plansResult = await pool.query<PlanRow>(
    `SELECT product_id, name, price_recurring, metadata_json
     FROM product_cache
     WHERE market_code = $1 AND product_type = 'PLAN'
     ORDER BY price_recurring ASC, product_id ASC
     LIMIT 100`,
    [marketCode]
  );

  // Fetch add-on candidates: BUNDLES or ACCESSORY with price_recurring > 0.
  const addonsResult = await pool.query<AddonRow>(
    `SELECT product_id, name, price_recurring, metadata_json
     FROM product_cache
     WHERE market_code = $1
       AND product_type IN ('BUNDLES', 'ACCESSORY')
       AND price_recurring > 0
     ORDER BY price_recurring ASC, product_id ASC
     LIMIT 100`,
    [marketCode]
  );

  const meta = deviceRow.metadata_json as Record<string, unknown>;
  const color =
    typeof meta.color === "string" ? meta.color : null;
  const imageUrl =
    typeof meta.imageUrl === "string" ? meta.imageUrl : null;

  const device = {
    id: deviceRow.product_id,
    name: deviceRow.name,
    color,
    priceOnceOff: parseFloat(deviceRow.price_once_off),
    imageUrl,
  };

  const plans = plansResult.rows.map((row) => {
    const planMeta = row.metadata_json as Record<string, unknown>;
    return {
      id: row.product_id,
      name: row.name,
      description:
        typeof planMeta.description === "string" ? planMeta.description : "",
      priceMonthly: parseFloat(row.price_recurring),
    };
  });

  const addons = addonsResult.rows.map((row) => {
    const addonMeta = row.metadata_json as Record<string, unknown>;
    return {
      id: row.product_id,
      name: row.name,
      description:
        typeof addonMeta.description === "string" ? addonMeta.description : "",
      priceMonthly: parseFloat(row.price_recurring),
      defaultChecked: false,
    };
  });

  const taxRate = TAX_RATE_BY_CURRENCY[marketContext.currency];
  if (taxRate === undefined) {
    sendJson(res, 500, {
      errorCode: "TAX_RATE_NOT_CONFIGURED",
      message: `No tax rate configured for currency '${marketContext.currency}'.`,
    });
    return;
  }
  const activationFee = ACTIVATION_FEE_BY_MARKET[marketCode] ?? 0;

  sendJson(res, 200, {
    device,
    plans,
    addons,
    activationFee,
    market: {
      currencyCode: marketContext.currency,
      taxLabel: marketContext.taxLabel,
      taxRate,
    },
  });
}
