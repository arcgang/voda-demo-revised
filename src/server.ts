import * as http from "http";
import { ConsentService } from "./consent/consentService";

const consentService = new ConsentService();

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk: Buffer) => (data += chunk.toString()));
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sendError(
  res: http.ServerResponse,
  status: number,
  errorCode: string,
  message: string
): void {
  sendJson(res, status, { errorCode, message });
}

async function handleRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  const { pathname } = new URL(req.url ?? "/", "http://localhost");
  if (req.method === "POST" && pathname === "/api/consent") {
    let raw: string;
    try {
      raw = await readBody(req);
    } catch (err) {
      sendError(res, 400, "INVALID_REQUEST", "Failed to read request body.");
      return;
    }

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      sendError(res, 400, "INVALID_JSON", "Request body must be valid JSON.");
      return;
    }

    if (
      typeof body !== "object" ||
      body === null ||
      typeof (body as Record<string, unknown>)["sessionId"] !== "string"
    ) {
      sendError(res, 400, "MISSING_SESSION_ID", "sessionId is required and must be a string.");
      return;
    }

    const b = body as Record<string, unknown>;
    const sessionId = b["sessionId"] as string;

    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!UUID_RE.test(sessionId)) {
      sendError(res, 400, "INVALID_SESSION_ID", "sessionId must be a valid UUID.");
      return;
    }

    const customerId =
      typeof b["customerId"] === "string" ? b["customerId"] : undefined;

    if (!Array.isArray(b["purposes"]) || (b["purposes"] as unknown[]).length === 0) {
      sendError(res, 400, "MISSING_PURPOSES", "purposes must be a non-empty array.");
      return;
    }

    const purposesRaw = b["purposes"] as unknown[];
    for (const p of purposesRaw) {
      if (
        typeof p !== "object" ||
        p === null ||
        typeof (p as Record<string, unknown>)["purposeCode"] !== "string" ||
        typeof (p as Record<string, unknown>)["granted"] !== "boolean"
      ) {
        sendError(
          res,
          400,
          "INVALID_PURPOSE_ENTRY",
          "Each purpose must have purposeCode (string) and granted (boolean)."
        );
        return;
      }
    }

    const purposes = purposesRaw as Array<{ purposeCode: string; granted: boolean }>;

    try {
      await consentService.recordConsent(sessionId, purposes, customerId);
      sendJson(res, 200, { recorded: purposes.length });
    } catch (err) {
      console.error({ event: "consent_record_error", cause: err });
      sendError(res, 500, "INTERNAL_ERROR", "An unexpected error occurred.");
    }
    return;
  }

  sendError(res, 404, "NOT_FOUND", "The requested resource was not found.");
}

export function createApp(): http.Server {
  return http.createServer((req, res) => {
    handleRequest(req, res).catch((err: unknown) => {
      console.error({ event: "unhandled_request_error", cause: err });
      sendError(res, 500, "INTERNAL_ERROR", "An unexpected error occurred.");
    });
  });
}

async function startServer(): Promise<http.Server> {
  const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
  const server = createApp();
  await new Promise<void>((resolve) => server.listen(port, resolve));
  return server;
}

// Start the server when this module is run directly (not when imported by tests).
if (require.main === module) {
  startServer().then((s) => {
    const addr = s.address() as { port: number };
    console.log(`Server listening on port ${addr.port}`);
  });
}
