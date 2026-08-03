import { AsyncLocalStorage } from "async_hooks";
import { randomUUID } from "crypto";

export interface CorrelationContext {
  correlationId: string;
  orderRef: string | null;
  journeyId: string | null;
}

const storage = new AsyncLocalStorage<CorrelationContext>();

export function getCorrelationContext(): CorrelationContext | undefined {
  return storage.getStore();
}

export function runWithCorrelationContext<T>(
  ctx: CorrelationContext,
  fn: () => Promise<T>,
): Promise<T> {
  return storage.run(ctx, fn);
}

export interface CorrelationMiddlewareRequest {
  headers: Record<string, string | string[] | undefined>;
  method: string;
  url: string;
}

export interface CorrelationMiddlewareResponse {
  setHeader(name: string, value: string): void;
}

export type CorrelationNextFn = (...args: unknown[]) => unknown;

export interface CorrelationMiddlewareOptions {
  headerName?: string;
}

export function correlationMiddleware(options?: CorrelationMiddlewareOptions) {
  const headerName = (options?.headerName ?? "x-correlation-id").toLowerCase();

  return function (
    req: CorrelationMiddlewareRequest,
    res: CorrelationMiddlewareResponse,
    next: CorrelationNextFn,
  ): void {
    const rawHeader = req.headers[headerName];
    const correlationId =
      (Array.isArray(rawHeader) ? rawHeader[0] : rawHeader) ?? randomUUID();

    res.setHeader("X-Correlation-ID", correlationId);

    const ctx: CorrelationContext = {
      correlationId,
      orderRef: null,
      journeyId: null,
    };

    storage.run(ctx, () => {
      next();
    });
  };
}
