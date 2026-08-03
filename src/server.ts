import * as http from "http";
import { handleCatalogRequest } from "./market/marketRouter";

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

// Pattern: /api/markets/:marketCode/catalog
const CATALOG_ROUTE = /^\/api\/markets\/([^/]+)\/catalog(\?.*)?$/;

export const app = http.createServer(
  (req: http.IncomingMessage, res: http.ServerResponse) => {
    const urlPath = req.url?.split("?")[0] ?? "/";

    if (req.method === "GET") {
      const catalogMatch = CATALOG_ROUTE.exec(req.url ?? "");
      if (catalogMatch) {
        const marketCode = decodeURIComponent(catalogMatch[1]);
        handleCatalogRequest(req, res, marketCode).catch((err: unknown) => {
          const message =
            err instanceof Error ? err.message : "Internal server error";
          sendJson(res, 500, {
            errorCode: "INTERNAL_ERROR",
            message,
          });
        });
        return;
      }
    }

    sendJson(res, 404, {
      errorCode: "NOT_FOUND",
      message: `No route for ${req.method} ${urlPath}`,
    });
  }
);
