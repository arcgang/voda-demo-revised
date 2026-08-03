import * as http from "http";
import { URL } from "url";

/**
 * Resolve the active market code from the request using the priority chain:
 *   1. `market_code` query parameter
 *   2. Server-side session lookup (not yet implemented — documented gap)
 *   3. `x-market-code` request header fallback
 *
 * Returns null when no source provides a market code.
 */
export function resolveMarketCode(req: http.IncomingMessage): string | null {
  const rawUrl = req.url ?? "/";
  const reqUrl = new URL(rawUrl, "http://localhost");

  const fromQuery = reqUrl.searchParams.get("market_code");
  if (fromQuery) return fromQuery;

  // Step 2: session-based resolution is not yet implemented.
  // TODO(VODA-SESSION-MARKET): When the session store is wired up, look up
  // req.sessionId → customer_session row → market_code here, before falling
  // through to the header fallback.

  const fromHeader = req.headers["x-market-code"];
  if (typeof fromHeader === "string" && fromHeader.length > 0)
    return fromHeader;

  return null;
}
