import * as http from "http";
import { cartItemCountHandler } from "./api/carts/cartItemCountHandler";

// Route: GET /api/carts/:cartId/item-count
const CART_ITEM_COUNT_RE =
  /^\/api\/carts\/([^/]+)\/item-count$/;

export const app = http.createServer(
  (req: http.IncomingMessage, res: http.ServerResponse) => {
    const rawUrl = req.url ?? "/";
    const url = rawUrl.split("?")[0];
    const method = req.method ?? "GET";

    const cartCountMatch = CART_ITEM_COUNT_RE.exec(url);
    if (method === "GET" && cartCountMatch) {
      const cartId = decodeURIComponent(cartCountMatch[1]);
      cartItemCountHandler(req, res, cartId).catch((err: unknown) => {
        const payload = JSON.stringify({
          errorCode: "INTERNAL_ERROR",
          message: "An unexpected error occurred.",
        });
        if (!res.headersSent) {
          res.writeHead(500, {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(payload),
          });
          res.end(payload);
        }
        // Log without leaking internals to client
        console.error("[cartItemCountHandler]", err instanceof Error ? err.message : err);
      });
      return;
    }

    const notFound = JSON.stringify({
      errorCode: "NOT_FOUND",
      message: "Route not found.",
    });
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(notFound);
  }
);
