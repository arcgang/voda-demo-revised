import * as http from "http";
import { handleGetOrder } from "./api/orders/orderHandler";

// Pattern: /api/orders/<orderId>
const ORDER_RE = /^\/api\/orders\/([^/]+)\/?$/;

const requestHandler: http.RequestListener = (req, res) => {
  const rawUrl = (req.url ?? "/").split("?")[0];
  const method = req.method ?? "GET";

  const orderMatch = ORDER_RE.exec(rawUrl);
  if (orderMatch && method === "GET") {
    const orderId = decodeURIComponent(orderMatch[1]);
    handleGetOrder(req, res, orderId).catch((err: unknown) => {
      console.error("[server] unhandled error in handleGetOrder:", err);
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            errorCode: "INTERNAL_SERVER_ERROR",
            message: "An unexpected error occurred.",
          })
        );
      }
    });
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ errorCode: "NOT_FOUND", message: "Route not found." }));
};

export const app = http.createServer(requestHandler);
