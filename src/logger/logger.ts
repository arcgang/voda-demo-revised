import { randomUUID } from "crypto";
import { getCorrelationContext } from "./correlationContext";

export type LogLevel = "info" | "warn" | "error" | "debug";

export interface LogRecord {
  timestamp: string;
  level: LogLevel;
  correlationId: string;
  orderRef: string | null;
  journeyId: string | null;
  service: string;
  message: string;
  payload?: unknown;
}

const PII_KEYS = new Set([
  "idDocumentNumber",
  "cardPan",
  "cvv",
  "password",
  "pin",
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

// Recurse into nested plain objects so PII nested under any key is redacted.
// Arrays and non-object values are passed through without recursion.
function redactPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (PII_KEYS.has(key)) {
      result[key] = "[REDACTED]";
    } else if (isPlainObject(value)) {
      result[key] = redactPayload(value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

const PROCESS_CORRELATION_ID = randomUUID();

export interface LoggerOptions {
  service: string;
}

export interface Logger {
  info(message: string, payload?: Record<string, unknown>): void;
  warn(message: string, payload?: Record<string, unknown>): void;
  error(message: string, payload?: Record<string, unknown>): void;
  debug(message: string, payload?: Record<string, unknown>): void;
}

export function createLogger(options: LoggerOptions): Logger {
  const { service } = options;

  function emit(level: LogLevel, message: string, payload?: Record<string, unknown>): void {
    const ctx = getCorrelationContext();

    const record: LogRecord = {
      timestamp: new Date().toISOString(),
      level,
      correlationId: ctx?.correlationId ?? PROCESS_CORRELATION_ID,
      orderRef: ctx?.orderRef ?? null,
      journeyId: ctx?.journeyId ?? null,
      service,
      message,
    };

    if (payload !== undefined) {
      record.payload = redactPayload(payload);
    }

    process.stdout.write(JSON.stringify(record) + "\n");
  }

  return {
    info:  (msg, payload?) => emit("info",  msg, payload),
    warn:  (msg, payload?) => emit("warn",  msg, payload),
    error: (msg, payload?) => emit("error", msg, payload),
    debug: (msg, payload?) => emit("debug", msg, payload),
  };
}
