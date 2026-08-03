import type { IncomingMessage, ServerResponse } from "http";
import { pool } from "../../db";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sendJson(
  res: ServerResponse,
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

export async function cartItemCountHandler(
  req: IncomingMessage,
  res: ServerResponse,
  cartId: string
): Promise<void> {
  const trimmed = cartId.trim();

  if (trimmed.length === 0) {
    sendJson(res, 400, {
      errorCode: "INVALID_CART_ID",
      message: "cartId must not be empty.",
    });
    return;
  }

  if (!UUID_RE.test(trimmed)) {
    sendJson(res, 400, {
      errorCode: "INVALID_CART_ID",
      message: "cartId must be a valid UUID.",
    });
    return;
  }

  const cartCheck = await pool.query<{ cart_id: string; session_id: string }>(
    "SELECT cart_id, session_id FROM cart WHERE cart_id = $1",
    [trimmed]
  );

  if (cartCheck.rows.length === 0) {
    sendJson(res, 404, {
      errorCode: "CART_NOT_FOUND",
      message: "Cart not found.",
    });
    return;
  }

  const cartSessionId = cartCheck.rows[0].session_id;
  const requestSessionId = req.headers["x-session-id"];
  if (
    typeof requestSessionId !== "string" ||
    requestSessionId.trim() !== cartSessionId
  ) {
    sendJson(res, 403, {
      errorCode: "FORBIDDEN",
      message: "You do not have access to this cart.",
    });
    return;
  }

  const result = await pool.query<{ total: string }>(
    "SELECT COALESCE(SUM(quantity), 0)::bigint AS total FROM cart_item WHERE cart_id = $1",
    [trimmed]
  );

  const count = parseInt(result.rows[0].total, 10);

  sendJson(res, 200, { count });
}
