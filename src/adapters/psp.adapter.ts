/**
 * PspAdapter — deterministic simulated PSP for demo execution.
 *
 * Security invariant: raw PANs (13-19 digit all-numeric strings) are rejected
 * at the boundary. Only opaque token references are accepted.
 *
 * Outcome routing: a tokenReference whose suffix matches the configured
 * failureSentinel (default "_FAIL", case-sensitive) yields DECLINED; all
 * other valid tokens yield APPROVED.
 */

export interface PspAuthorizationRequest {
  /** Opaque PSP token reference — never a raw PAN. */
  tokenReference: string;
  /** Amount in minor units (e.g. cents). Must be a safe integer. */
  amount: number;
  /** ISO 4217 currency code. */
  currency: string;
}

export type PspAuthorizationResult =
  | {
      status: "APPROVED";
      provider_reference: string;
      tokenReference: string;
    }
  | {
      status: "DECLINED";
      provider_reference: string;
      tokenReference: string;
      reason: string;
    };

export interface PspAdapterOptions {
  /**
   * Token suffix that triggers a simulated decline.
   * Matched as an exact suffix, case-sensitively.
   * Defaults to "_FAIL".
   */
  failureSentinel?: string;
}

/** Regex that matches strings that look like a raw PAN (13–19 consecutive digits). */
const PAN_PATTERN = /^\d{13,19}$/;

export class PspAdapter {
  private readonly failureSentinel: string;
  private sequence: number;

  constructor(options: PspAdapterOptions = {}) {
    this.failureSentinel = options.failureSentinel ?? "_FAIL";
    this.sequence = 0;
  }

  authorizeCardToken(request: PspAuthorizationRequest): PspAuthorizationResult {
    const { tokenReference, amount, currency } = request;

    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new Error(
        "PspAdapter: amount must be a positive safe integer in minor units."
      );
    }

    if (PAN_PATTERN.test(tokenReference)) {
      throw new Error(
        "PspAdapter: raw card numbers are not accepted; supply an opaque token reference."
      );
    }

    const seq = ++this.sequence;
    const provider_reference = `psp_ref_${currency.toLowerCase()}_${seq}`;

    if (tokenReference.endsWith(this.failureSentinel)) {
      return {
        status: "DECLINED",
        provider_reference,
        tokenReference,
        reason: "SIMULATED_DECLINE",
      };
    }

    return {
      status: "APPROVED",
      provider_reference,
      tokenReference,
    };
  }
}
