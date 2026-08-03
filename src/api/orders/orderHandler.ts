import type { IncomingMessage, ServerResponse } from "http";
import { pool } from "../../db";

// States that indicate eSIM has been issued (ESIM_ISSUED or any later terminal).
const ESIM_ISSUED_STATES = new Set(["ESIM_ISSUED", "ACTIVE", "COMPLETED"]);

interface LineItem {
  displayName: string;
  lineType: string;
  quantity: number;
  onceOffAmount: string;
  recurringAmount: string;
}

interface EsimInstructions {
  qrPayload: string;
  reference: string;
  activationUrl: string | null;
}

interface ConfirmationSummary {
  orderReference: string | null;
  orderDate: string;
  customerName: string | null;
  totalOnceOff: string;
  monthlyCharge: string;
  lineItems: LineItem[];
}

interface OrderConfirmationResponse {
  orderStatus: string;
  paymentStatus: string;
  verificationStatus: string | null;
  activationStatus: string | null;
  confirmationSummary: ConfirmationSummary;
  esimInstructions: EsimInstructions | null;
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown
): void {
  const json = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(json),
  });
  res.end(json);
}

// Sum NUMERIC(12,2) string values using integer minor-unit arithmetic to avoid
// floating-point precision loss.
function sumDecimalStrings(values: string[]): string {
  const totalCents = values.reduce((sum, v) => {
    const [whole = "0", frac = ""] = v.split(".");
    return sum + parseInt(whole, 10) * 100 + parseInt(frac.padEnd(2, "0").slice(0, 2), 10);
  }, 0);
  return `${Math.floor(totalCents / 100)}.${String(totalCents % 100).padStart(2, "0")}`;
}

export async function handleGetOrder(
  req: IncomingMessage,
  res: ServerResponse,
  orderId: string
): Promise<void> {
  if (orderId.trim().length === 0) {
    sendJson(res, 400, {
      errorCode: "INVALID_ORDER_ID",
      message: "orderId path parameter must not be empty.",
    });
    return;
  }

  // VAL-11: resource-scoped authorisation — caller must supply the session that
  // owns the order; guest browsing is only permitted for catalog and product
  // detail endpoints per LLD §4.3.
  const sessionId = req.headers["x-session-id"];
  if (typeof sessionId !== "string" || sessionId.trim().length === 0) {
    sendJson(res, 401, {
      errorCode: "UNAUTHENTICATED",
      message: "A valid x-session-id header is required.",
    });
    return;
  }

  let client;
  try {
    client = await pool.connect();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Connection failed.";
    console.error("[orderHandler] pool.connect error:", message, err);
    sendJson(res, 500, {
      errorCode: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred. Please try again later.",
    });
    return;
  }

  try {
    // Lateral subquery ensures deterministic selection of the most-recent
    // activation_status row (guarding against multiple rows per order).
    const orderResult = await client.query<{
      order_id: string;
      session_id: string;
      external_order_reference: string | null;
      order_status: string;
      payment_status: string;
      verification_status: string | null;
      activation_status: string | null;
      total_amount: string;
      currency_code: string;
      customer_id: string | null;
      created_at: Date;
      activation_state: string | null;
      esim_reference: string | null;
      esim_qr_payload: string | null;
      milestone_payload_json: unknown;
    }>(
      `SELECT
         so.order_id,
         so.session_id,
         so.external_order_reference,
         so.order_status,
         so.payment_status,
         so.verification_status,
         so.activation_status,
         so.total_amount,
         so.currency_code,
         so.customer_id,
         so.created_at,
         act.activation_state,
         act.esim_reference,
         act.esim_qr_payload,
         act.milestone_payload_json
       FROM shop_order so
       LEFT JOIN LATERAL (
         SELECT activation_state, esim_reference, esim_qr_payload,
                milestone_payload_json
         FROM activation_status
         WHERE order_id = so.order_id
         ORDER BY updated_at DESC, activation_status_id DESC
         LIMIT 1
       ) act ON TRUE
       WHERE so.order_id = $1`,
      [orderId]
    );

    if (orderResult.rows.length === 0) {
      sendJson(res, 404, {
        errorCode: "ORDER_NOT_FOUND",
        message: "The requested order does not exist.",
      });
      return;
    }

    const order = orderResult.rows[0];

    // Resource-scoped ownership check: the supplied session must own this order.
    if (order.session_id !== sessionId.trim()) {
      sendJson(res, 403, {
        errorCode: "FORBIDDEN",
        message: "You are not authorised to access this order.",
      });
      return;
    }

    // Fetch order items; capped at 100 rows, deterministic order by amount DESC
    // then stable tiebreaker on order_item_id ASC.
    const itemsResult = await client.query<{
      line_type: string;
      display_name: string;
      quantity: number;
      once_off_amount: string;
      recurring_amount: string;
    }>(
      `SELECT
         line_type,
         display_name,
         quantity,
         once_off_amount,
         recurring_amount
       FROM order_item
       WHERE order_id = $1
       ORDER BY once_off_amount DESC, recurring_amount DESC, order_item_id ASC
       LIMIT 100`,
      [orderId]
    );

    const lineItems: LineItem[] = itemsResult.rows.map((row) => ({
      displayName: row.display_name,
      lineType: row.line_type,
      quantity: Number(row.quantity),
      onceOffAmount: row.once_off_amount,
      recurringAmount: row.recurring_amount,
    }));

    // Compute totals via integer minor-unit arithmetic to preserve NUMERIC precision.
    const totalOnceOff = sumDecimalStrings(
      itemsResult.rows.map((r) => r.once_off_amount)
    );
    const monthlyCharge = sumDecimalStrings(
      itemsResult.rows.map((r) => r.recurring_amount)
    );

    const confirmationSummary: ConfirmationSummary = {
      orderReference: order.external_order_reference,
      orderDate: order.created_at.toISOString(),
      customerName: null,
      totalOnceOff,
      monthlyCharge,
      lineItems,
    };

    let esimInstructions: EsimInstructions | null = null;
    if (
      order.activation_state !== null &&
      ESIM_ISSUED_STATES.has(order.activation_state) &&
      order.esim_qr_payload !== null &&
      order.esim_reference !== null
    ) {
      esimInstructions = {
        qrPayload: order.esim_qr_payload,
        reference: order.esim_reference,
        activationUrl: null,
      };
    }

    // activationStatus is sourced exclusively from shop_order.activation_status,
    // which is the denormalised order-level status kept in sync by the order service.
    // activation_state from the activation_status join is used only for eSIM gating.
    const responseBody: OrderConfirmationResponse = {
      orderStatus: order.order_status,
      paymentStatus: order.payment_status,
      verificationStatus: order.verification_status,
      activationStatus: order.activation_status,
      confirmationSummary,
      esimInstructions,
    };

    sendJson(res, 200, responseBody);
  } catch (err: unknown) {
    // PostgreSQL error code 22P02: invalid_text_representation (e.g. non-UUID passed
    // as a UUID column filter) — treat as not found rather than a server error.
    if (
      err instanceof Error &&
      "code" in err &&
      (err as { code: string }).code === "22P02"
    ) {
      sendJson(res, 404, {
        errorCode: "ORDER_NOT_FOUND",
        message: "The requested order does not exist.",
      });
      return;
    }
    const message =
      err instanceof Error ? err.message : "Unexpected server error.";
    console.error("[orderHandler] error:", message, err);
    sendJson(res, 500, {
      errorCode: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred. Please try again later.",
    });
  } finally {
    client.release();
  }
}
