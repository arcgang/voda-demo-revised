import * as http from "http";
import { handleCatalogRequest } from "./market/marketRouter";
import { sendJson } from "./http/sendJson";

// Pattern matches path only — server.ts strips the query string before testing.
const CATALOG_ROUTE = /^\/api\/markets\/([^/]+)\/catalog$/;

export const app = http.createServer(
  (req: http.IncomingMessage, res: http.ServerResponse) => {
    const urlPath = req.url?.split("?")[0] ?? "/";

    if (req.method === "GET") {
      const catalogMatch = CATALOG_ROUTE.exec(urlPath);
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
