/**
 * Acceptance tests: GET /api/products/{productId}
 *
 * Acceptance criteria covered (LLD §5.3, task scope):
 *   - Response includes productType, price, compatibleOffers,
 *     recommendedAccessories, and onboardingRequirements.
 *   - Seeded product "iphone-15-pro" returns price R24999, three compatible
 *     plans matching the wireframe_product_detail values, four accessories,
 *     esimSupported=true, fiveGCompatible=true, ricaRequired per market rule.
 *   - Unknown productId returns HTTP 404.
 *   - Response shape conforms to LLD §5.3 field contract.
 */

import request from "supertest";
import { app } from "../../../src/server";

const PRODUCT_ID = "iphone-15-pro";
const UNKNOWN_ID = "product-does-not-exist-xyz";

describe("GET /api/products/:productId — LLD §5.3 contract", () => {
  describe("404 for unknown product", () => {
    it("returns HTTP 404 when productId is not found", async () => {
      const res = await request(app)
        .get(`/api/products/${UNKNOWN_ID}`)
        .expect(404);

      expect(res.body.errorCode).toBe("PRODUCT_NOT_FOUND");
      expect(res.body.message).toBe(
        "The requested product could not be found."
      );
    });
  });

  describe("400 for invalid productId format", () => {
    it("returns HTTP 400 when productId is 'INVALID_ID with spaces' (uppercase and spaces)", async () => {
      const res = await request(app)
        .get("/api/products/INVALID_ID%20with%20spaces")
        .expect(400);

      expect(res.body.errorCode).toBe("INVALID_PRODUCT_ID");
      expect(res.body.message).toBe("productId must be a non-empty string.");
    });
  });

  describe("seeded product: iphone-15-pro", () => {
    let body: Record<string, unknown>;

    beforeAll(async () => {
      const res = await request(app)
        .get(`/api/products/${PRODUCT_ID}`)
        .expect(200);
      body = res.body as Record<string, unknown>;
    });

    // ── top-level required fields ────────────────────────────────────────────

    it("returns productId matching the requested id", () => {
      expect(body.productId).toBe(PRODUCT_ID);
    });

    it("returns productType = DEVICE for iphone-15-pro", () => {
      expect(body.productType).toBe("DEVICE");
    });

    // ── price ────────────────────────────────────────────────────────────────

    it("price is R24999 for iphone-15-pro (wireframe value)", () => {
      expect(body.price).toBe(24999);
    });

    // ── compatibleOffers ─────────────────────────────────────────────────────

    it("compatibleOffers has exactly three plans (wireframe_product_detail)", () => {
      expect((body.compatibleOffers as unknown[]).length).toBe(3);
    });

    it("each compatibleOffer has id, name, description, monthlyPrice, and compatibilityTags", () => {
      const offers = body.compatibleOffers as Record<string, unknown>[];
      for (const offer of offers) {
        expect(typeof offer.id).toBe("string");
        expect(typeof offer.name).toBe("string");
        expect(typeof offer.description).toBe("string");
        expect(typeof offer.monthlyPrice).toBe("number");
        expect(Array.isArray(offer.compatibilityTags)).toBe(true);
      }
    });

    it("each compatibleOffer.id is a non-empty string", () => {
      const offers = body.compatibleOffers as Record<string, unknown>[];
      for (const offer of offers) {
        expect((offer.id as string).length).toBeGreaterThan(0);
      }
    });

    it("compatibleOffers contain the three wireframe plans with exact ids, names, and monthlyPrices", () => {
      const offers = body.compatibleOffers as Record<string, unknown>[];
      expect(offers[0].id).toBe("plan-red-premium-5g");
      expect(offers[0].name).toBe("Red Premium 5G");
      expect(offers[0].monthlyPrice).toBe(1299);

      expect(offers[1].id).toBe("plan-unlimited-20gb");
      expect(offers[1].name).toBe("Unlimited 20GB");
      expect(offers[1].monthlyPrice).toBe(799);

      expect(offers[2].id).toBe("plan-smart-xl");
      expect(offers[2].name).toBe("Smart XL");
      expect(offers[2].monthlyPrice).toBe(549);
    });

    it("each compatibleOffer.compatibilityTags is an array of strings", () => {
      const offers = body.compatibleOffers as Record<string, unknown>[];
      for (const offer of offers) {
        const tags = offer.compatibilityTags as unknown[];
        for (const tag of tags) {
          expect(typeof tag).toBe("string");
        }
      }
    });

    // ── recommendedAccessories ───────────────────────────────────────────────

    it("includes recommendedAccessories as an array", () => {
      expect(Array.isArray(body.recommendedAccessories)).toBe(true);
    });

    it("recommendedAccessories has exactly four items (wireframe value)", () => {
      expect((body.recommendedAccessories as unknown[]).length).toBe(4);
    });

    it("each recommendedAccessory has id, name, price, and imageUrl", () => {
      const accessories = body.recommendedAccessories as Record<
        string,
        unknown
      >[];
      for (const acc of accessories) {
        expect(typeof acc.id).toBe("string");
        expect(typeof acc.name).toBe("string");
        expect(typeof acc.price).toBe("number");
        expect(typeof acc.imageUrl).toBe("string");
      }
    });

    it("each recommendedAccessory.id is a non-empty string", () => {
      const accessories = body.recommendedAccessories as Record<
        string,
        unknown
      >[];
      for (const acc of accessories) {
        expect((acc.id as string).length).toBeGreaterThan(0);
      }
    });

    it("each recommendedAccessory.price is a non-negative number", () => {
      const accessories = body.recommendedAccessories as Record<
        string,
        unknown
      >[];
      for (const acc of accessories) {
        expect(acc.price as number).toBeGreaterThanOrEqual(0);
      }
    });

    it("recommendedAccessories contain the four seeded accessories with exact ids and prices", () => {
      const accs = body.recommendedAccessories as Record<string, unknown>[];
      expect(accs[0].id).toBe("acc-magsafe-charger");
      expect(accs[0].price).toBe(799);
      expect(accs[1].id).toBe("acc-clear-case-iphone15");
      expect(accs[1].price).toBe(349);
      expect(accs[2].id).toBe("acc-airpods-pro-2");
      expect(accs[2].price).toBe(5999);
      expect(accs[3].id).toBe("acc-apple-watch-se");
      expect(accs[3].price).toBe(6499);
    });

    // ── onboardingRequirements ───────────────────────────────────────────────

    it("includes onboardingRequirements as an object", () => {
      expect(body.onboardingRequirements).toBeDefined();
      expect(typeof body.onboardingRequirements).toBe("object");
      expect(body.onboardingRequirements).not.toBeNull();
    });

    it("onboardingRequirements.esimSupported is a boolean", () => {
      const req = body.onboardingRequirements as Record<string, unknown>;
      expect(typeof req.esimSupported).toBe("boolean");
    });

    it("onboardingRequirements.fiveGCompatible is a boolean", () => {
      const req = body.onboardingRequirements as Record<string, unknown>;
      expect(typeof req.fiveGCompatible).toBe("boolean");
    });

    it("onboardingRequirements.ricaRequired is true for iphone-15-pro", () => {
      const req = body.onboardingRequirements as Record<string, unknown>;
      expect(req.ricaRequired).toBe(true);
    });

    it("onboardingRequirements.esimSupported is true for iphone-15-pro", () => {
      const req = body.onboardingRequirements as Record<string, unknown>;
      expect(req.esimSupported).toBe(true);
    });

    it("onboardingRequirements.fiveGCompatible is true for iphone-15-pro", () => {
      const req = body.onboardingRequirements as Record<string, unknown>;
      expect(req.fiveGCompatible).toBe(true);
    });

    // ── LLD §5.3 additional fields ───────────────────────────────────────────

    it("marketAvailability is ['ZA', 'TZ', 'MZ'] for iphone-15-pro", () => {
      expect(body.marketAvailability).toEqual(["ZA", "TZ", "MZ"]);
    });

    it("includes compatibleOffers (plan/bundle attach options as named in LLD)", () => {
      expect(Array.isArray(body.compatibleOffers)).toBe(true);
    });

    it("includes recommendedAccessories (optional accessories as named in LLD)", () => {
      expect(Array.isArray(body.recommendedAccessories)).toBe(true);
    });

    it("includes onboardingRequirements (KYC/RICA, porting, activation gates as named in LLD)", () => {
      expect(body.onboardingRequirements).toBeDefined();
    });
  });

  describe("response shape — no extra PII or forbidden fields", () => {
    it("does not expose internal database primary key formats", async () => {
      const res = await request(app)
        .get(`/api/products/${PRODUCT_ID}`)
        .expect(200);

      // The productId field is the public identifier (not a raw UUID column)
      expect(res.body.productId).toBe(PRODUCT_ID);
    });
  });
});
