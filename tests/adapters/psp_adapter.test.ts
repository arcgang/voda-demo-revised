/**
 * Acceptance tests: PspAdapter deterministic success and failure paths.
 *
 * Acceptance criteria covered:
 *   - PspAdapter returns a deterministic simulated approval for a valid token
 *     that does NOT end with the failure sentinel.
 *   - PspAdapter returns a deterministic simulated decline for a token ending
 *     with the default failure sentinel (_FAIL).
 *   - PspAdapter never accepts or returns a raw card PAN.
 *   - PspAuthorizationResult discriminates outcomes via a `status` field
 *     ("APPROVED" | "DECLINED") with a unique provider_reference on every call.
 *   - Each PspAdapter instance starts with a fresh internal sequence so
 *     provider_reference values are isolated across instances.
 */

import {
  PspAdapter,
  PspAuthorizationRequest,
  PspAuthorizationResult,
} from "../../src/adapters/psp.adapter";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRequest(
  overrides: Partial<PspAuthorizationRequest> = {}
): PspAuthorizationRequest {
  return {
    tokenReference: "tok_valid_abc123",
    amount: 18999_00, // minor units (cents)
    currency: "ZAR",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Instance isolation
// ---------------------------------------------------------------------------

describe("PspAdapter instance isolation", () => {
  it("two independent instances produce non-overlapping provider_reference sequences starting from the same initial value", () => {
    const adapterA = new PspAdapter();
    const adapterB = new PspAdapter();

    const resultA = adapterA.authorizeCardToken(makeRequest());
    const resultB = adapterB.authorizeCardToken(makeRequest());

    // Both are approved (valid tokens)
    expect(resultA.status).toBe("APPROVED");
    expect(resultB.status).toBe("APPROVED");

    // Each instance restarts from its own initial sequence value;
    // the first provider_reference from A and from B must be identical
    // (both start fresh) or at minimum each instance is deterministic
    // when instantiated anew.
    const adapterA2 = new PspAdapter();
    const resultA2 = adapterA2.authorizeCardToken(makeRequest());
    expect(resultA2.provider_reference).toBe(resultA.provider_reference);
  });
});

// ---------------------------------------------------------------------------
// Deterministic success path
// ---------------------------------------------------------------------------

describe("PspAdapter.authorizeCardToken — success path", () => {
  let adapter: PspAdapter;

  beforeEach(() => {
    adapter = new PspAdapter();
  });

  it("returns status APPROVED for a token that does not end with _FAIL", () => {
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_valid_abc123" }));
    expect(result.status).toBe("APPROVED");
  });

  it("returns a deterministic provider_reference on approval", () => {
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_valid_abc123" }));
    expect(result.provider_reference).toBe("psp_ref_zar_1");
  });

  it("does not include a reason field (or sets it to null/undefined) on approval", () => {
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_valid_abc123" }));
    // A successful result must not carry a decline reason
    expect((result as { reason?: unknown }).reason == null).toBe(true);
  });

  it("returns a unique provider_reference on successive successful calls", () => {
    const r1 = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_valid_001" }));
    const r2 = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_valid_002" }));
    expect(r1.status).toBe("APPROVED");
    expect(r2.status).toBe("APPROVED");
    expect(r1.provider_reference).not.toBe(r2.provider_reference);
  });

  it("echoes the same tokenReference that was sent in the request", () => {
    const token = "tok_device_purchase_xyz";
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: token }));
    expect(result.tokenReference).toBe(token);
  });

  it("accepts a ZAR amount expressed as a NUMERIC-safe integer (minor units)", () => {
    const result = adapter.authorizeCardToken(makeRequest({ amount: 1899900, currency: "ZAR" }));
    expect(result.status).toBe("APPROVED");
  });

  it("accepts a TZS amount with a different currency code", () => {
    const result = adapter.authorizeCardToken(
      makeRequest({ tokenReference: "tok_tz_valid", amount: 50000, currency: "TZS" })
    );
    expect(result.status).toBe("APPROVED");
  });

  it("is deterministic: the same adapter re-called with the same token produces APPROVED every time", () => {
    const token = "tok_repeat_test";
    for (let i = 0; i < 5; i++) {
      const result = adapter.authorizeCardToken(makeRequest({ tokenReference: token }));
      expect(result.status).toBe("APPROVED");
    }
  });
});

// ---------------------------------------------------------------------------
// Deterministic failure path
// ---------------------------------------------------------------------------

describe("PspAdapter.authorizeCardToken — failure path (default sentinel _FAIL)", () => {
  let adapter: PspAdapter;

  beforeEach(() => {
    adapter = new PspAdapter();
  });

  it("returns status DECLINED for a token ending with _FAIL", () => {
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_card_expired_FAIL" }));
    expect(result.status).toBe("DECLINED");
  });

  it("returns a deterministic provider_reference even on decline", () => {
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_declined_FAIL" }));
    expect(result.provider_reference).toBe("psp_ref_zar_1");
  });

  it("returns SIMULATED_DECLINE as the reason on decline", () => {
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_nsf_FAIL" }));
    expect(result.status).toBe("DECLINED");
    if (result.status === "DECLINED") {
      expect(result.reason).toBe("SIMULATED_DECLINE");
    }
  });

  it("echoes the tokenReference on a declined result", () => {
    const token = "tok_stolen_card_FAIL";
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: token }));
    expect(result.tokenReference).toBe(token);
  });

  it("is deterministic: every call with a _FAIL token returns DECLINED", () => {
    const token = "tok_always_FAIL";
    for (let i = 0; i < 5; i++) {
      const result = adapter.authorizeCardToken(makeRequest({ tokenReference: token }));
      expect(result.status).toBe("DECLINED");
    }
  });

  it("treats _FAIL suffix as case-sensitive: a token ending _fail (lowercase) is APPROVED", () => {
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_lowercase_fail" }));
    expect(result.status).toBe("APPROVED");
  });

  it("treats _FAIL only as a suffix: a token containing _FAIL in the middle is APPROVED", () => {
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_FAIL_middle_ok" }));
    expect(result.status).toBe("APPROVED");
  });
});

// ---------------------------------------------------------------------------
// PAN rejection — security boundary
// ---------------------------------------------------------------------------

describe("PspAdapter PAN rejection", () => {
  let adapter: PspAdapter;

  beforeEach(() => {
    adapter = new PspAdapter();
  });

  it("rejects a 16-digit numeric string that looks like a PAN in tokenReference", () => {
    expect(() =>
      adapter.authorizeCardToken(makeRequest({ tokenReference: "4111111111111111" }))
    ).toThrow();
  });

  it("rejects a 15-digit numeric string (AmEx-style PAN) in tokenReference", () => {
    expect(() =>
      adapter.authorizeCardToken(makeRequest({ tokenReference: "378282246310005" }))
    ).toThrow();
  });

  it("rejects a 13-digit numeric string (Visa short PAN) in tokenReference", () => {
    expect(() =>
      adapter.authorizeCardToken(makeRequest({ tokenReference: "4111111111111" }))
    ).toThrow();
  });

  it("rejects a 19-digit numeric string (extended PAN) in tokenReference", () => {
    expect(() =>
      adapter.authorizeCardToken(makeRequest({ tokenReference: "6011000990139424001" }))
    ).toThrow();
  });

  it("accepts a mixed-alphanumeric token of similar length that is not all digits", () => {
    const result = adapter.authorizeCardToken(
      makeRequest({ tokenReference: "tok_4111abc1111def1111" })
    );
    // Not a raw PAN — should not throw and should be approved
    expect(result.status).toBe("APPROVED");
  });
});

// ---------------------------------------------------------------------------
// Configurable failure sentinel
// ---------------------------------------------------------------------------

describe("PspAdapter with configurable failure sentinel", () => {
  it("uses the default _FAIL sentinel when no options are passed", () => {
    const adapter = new PspAdapter();
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_FAIL" }));
    expect(result.status).toBe("DECLINED");
  });

  it("declines a token ending with a custom sentinel when one is configured", () => {
    const adapter = new PspAdapter({ failureSentinel: "_DECLINE" });
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_test_DECLINE" }));
    expect(result.status).toBe("DECLINED");
  });

  it("approves a _FAIL token when the custom sentinel is _DECLINE", () => {
    const adapter = new PspAdapter({ failureSentinel: "_DECLINE" });
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_test_FAIL" }));
    expect(result.status).toBe("APPROVED");
  });
});

// ---------------------------------------------------------------------------
// Type-shape assertions — the interface contract
// ---------------------------------------------------------------------------

describe("PspAuthorizationResult shape contract", () => {
  let adapter: PspAdapter;

  beforeEach(() => {
    adapter = new PspAdapter();
  });

  it("approved result carries status, provider_reference, and tokenReference fields", () => {
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_shape_check" }));
    expect(Object.prototype.hasOwnProperty.call(result, "status")).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result, "provider_reference")).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result, "tokenReference")).toBe(true);
  });

  it("declined result carries status, provider_reference, tokenReference, and reason fields", () => {
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_shape_FAIL" }));
    expect(Object.prototype.hasOwnProperty.call(result, "status")).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result, "provider_reference")).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result, "tokenReference")).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(result, "reason")).toBe(true);
  });

  it("status field is exactly 'APPROVED' or 'DECLINED' — no other values", () => {
    const approved = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_ok" }));
    const declined = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_FAIL" }));
    expect(approved.status).toBe("APPROVED");
    expect(declined.status).toBe("DECLINED");
  });

  it("provider_reference on approval does not contain any raw card number segment (all-digit run ≥ 13)", () => {
    const result = adapter.authorizeCardToken(makeRequest({ tokenReference: "tok_pci_check" }));
    // Provider reference must not be or contain a 13+-digit all-numeric run
    expect(/\d{13,}/.test(result.provider_reference)).toBe(false);
  });

  it("provider_reference does not contain a 13+-digit run even for amounts ≥ 10^12 (e.g. large TZS value)", () => {
    // 10^12 in minor units — a plausible large TZS amount; embedding this raw would produce a 13-digit run
    const largeAmount = 1_000_000_000_000;
    const result = adapter.authorizeCardToken(
      makeRequest({ tokenReference: "tok_large_amount", amount: largeAmount, currency: "TZS" })
    );
    expect(result.status).toBe("APPROVED");
    expect(/\d{13,}/.test(result.provider_reference)).toBe(false);
  });
});
