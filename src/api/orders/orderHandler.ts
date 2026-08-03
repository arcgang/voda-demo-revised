import type { IncomingMessage, ServerResponse } from "http";
import { pool } from "../../db";

// States that indicate eSIM has been issued (ESIM_ISSUED or any later terminal).
const ESIM_ISSUED_STATES = new Set(["ESIM_ISSUED", "ACTIVE", "COMPLETED"]);

interface LineItem {
  displayName: string;
  lineType: string;
  quantity: number;
  onceOffAmount: number;
  recurringAmount: number;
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
  totalOnceOff: number;
  monthlyCharge: number;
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

export async function handleGetOrder(
  req: IncomingMessage,
  res: ServerResponse,
  orderId: string
): Promise<void> {
  if (!orderId || orderId.trim().length === 0) {
    sendJson(res, 400, {
      errorCode: "INVALID_ORDER_ID",
      message: "orderId path parameter must not be empty.",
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
    // Single query: join shop_order → order_item + left-join activation_status
    const orderResult = await client.query<{
      order_id: string;
      external_order_reference: string | null;
      order_status: string;
      payment_status: string;
      verification_status: string | null;
      activation_status: string | null;
      total_amount: string;
      currency_code: string;
      created_at: Date;
      customer_id: string | null;
      // order_item columns (aggregated)
      items: Array<{
        line_type: string;
        display_name: string;
        quantity: number;
        once_off_amount: string;
        recurring_amount: string;
      }> | null;
      // activation_status columns
      activation_state: string | null;
      esim_reference: string | null;
      esim_qr_payload: string | null;
    }>(
      `SELECT
         so.order_id,
         so.external_order_reference,
         so.order_status,
         so.payment_status,
         so.verification_status,
         so.activation_status,
         so.total_amount,
         so.currency_code,
         so.created_at,
         so.customer_id,
         act.activation_state,
         act.esim_reference,
         act.esim_qr_payload
       FROM shop_order so
       LEFT JOIN activation_status act ON act.order_id = so.order_id
       WHERE so.order_id = $1
       LIMIT 1`,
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

    // Fetch order items in a single batched query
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
       ORDER BY once_off_amount DESC, recurring_amount DESC`,
      [orderId]
    );

    const lineItems: LineItem[] = itemsResult.rows.map((row) => ({
      displayName: row.display_name,
      lineType: row.line_type,
      quantity: Number(row.quantity),
      onceOffAmount: Number(row.once_off_amount),
      recurringAmount: Number(row.recurring_amount),
    }));

    const totalOnceOff = lineItems.reduce((sum, l) => sum + l.onceOffAmount, 0);
    const monthlyCharge = lineItems.reduce(
      (sum, l) => sum + l.recurringAmount,
      0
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

    const responseBody: OrderConfirmationResponse = {
      orderStatus: order.order_status,
      paymentStatus: order.payment_status,
      verificationStatus: order.verification_status,
      activationStatus: order.activation_state ?? order.activation_status,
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
