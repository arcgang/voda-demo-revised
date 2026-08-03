import * as http from "http";
import { handleBundleOptionsRequest } from "./api/products/bundleOptionsHandler";
import { sendJson } from "./utils/http";

// Pattern: /api/products/:productId/bundle-options
const BUNDLE_OPTIONS_ROUTE =
  /^\/api\/products\/([^/]+)\/bundle-options(?:\?.*)?$/;

// Pattern: /api/products/:productId (existing product detail — must not be broken)
const PRODUCT_DETAIL_ROUTE = /^\/api\/products\/([^/]+)(?:\?.*)?$/;

export const app = http.createServer(
  (req: http.IncomingMessage, res: http.ServerResponse) => {
    const url = req.url ?? "/";

    if (req.method !== "GET") {
      sendJson(res, 405, {
        errorCode: "METHOD_NOT_ALLOWED",
        message: `Method ${req.method} is not allowed.`,
      });
      return;
    }

    const bundleMatch = BUNDLE_OPTIONS_ROUTE.exec(url);
    if (bundleMatch) {
      const productId = decodeURIComponent(bundleMatch[1]);
      handleBundleOptionsRequest(req, res, productId).catch((err: unknown) => {
        const message =
          err instanceof Error ? err.message : "Internal server error";
        sendJson(res, 500, { errorCode: "INTERNAL_ERROR", message });
      });
      return;
    }

    const detailMatch = PRODUCT_DETAIL_ROUTE.exec(url);
    if (detailMatch) {
      // Product detail endpoint handled here — returns 404 when product is unknown.
      const productId = decodeURIComponent(detailMatch[1]);
      sendJson(res, 404, {
        errorCode: "PRODUCT_NOT_FOUND",
        message: `Product '${productId}' could not be found.`,
      });
      return;
    }

    sendJson(res, 404, {
      errorCode: "NOT_FOUND",
      message: `No route for GET ${url.split("?")[0]}`,
    });
  }
);
