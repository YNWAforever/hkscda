import { describe, expect, test } from "bun:test";

import {
  consentUpdateSchema,
  exportSearchSchema,
  manualDonationSchema,
  supporterInputSchema,
  supporterSearchSchema,
  supporterUpdateSchema,
} from "./schemas";

describe("crm schemas", () => {
  test("normalizes supporter search params", () => {
    const parsed = supporterSearchSchema.parse({
      q: "  Ada  ",
      page: "2",
      pageSize: "50",
      role: "donor",
      receiptNeeded: "true",
      includeDeleted: "false",
    });

    expect(parsed).toEqual({
      q: "Ada",
      page: 2,
      pageSize: 50,
      role: "donor",
      tag: undefined,
      consentChannel: undefined,
      consentStatus: undefined,
      receiptNeeded: true,
      purpose: undefined,
      includeDeleted: false,
      owner: undefined,
    });
  });

  test("normalizes empty boolean params as omitted", () => {
    const parsed = supporterSearchSchema.parse({
      receiptNeeded: "",
      includeDeleted: "",
    });

    expect(parsed.receiptNeeded).toBeUndefined();
    expect(parsed.includeDeleted).toBe(false);
  });

  test("accepts an allowlisted owner filter and strips the user when not selecting one", () => {
    const ownerUser = "11111111-2222-4333-8444-555555555555";
    const assigned = supporterSearchSchema.parse({ owner: "user", ownerUser });
    expect(assigned.owner).toBe("user");
    expect(assigned.ownerUser).toBe(ownerUser);
    const unassigned = supporterSearchSchema.parse({
      owner: "unassigned",
      ownerUser,
    });
    expect(unassigned.owner).toBe("unassigned");
    expect("ownerUser" in unassigned).toBe(false);
    expect(supporterSearchSchema.safeParse({ owner: "user" }).success).toBe(false);
    expect(supporterSearchSchema.safeParse({ owner: "everyone" }).success).toBe(false);
    expect(exportSearchSchema.parse({ owner: "user", ownerUser }).ownerUser).toBe(ownerUser);
  });

  test("rejects unsupported manual donation method", () => {
    expect(() =>
      manualDonationSchema.parse({
        requestId: "22222222-3333-4444-8555-666666666666",
        supporter: { name: "Ada", email: "ada@example.com", language: "zh-HK" },
        amountCents: 10000,
        currency: "HKD",
        purpose: "medical",
        method: "stripe",
        paymentStatus: "succeeded",
        bankReference: "FPS-123",
        receiptRequested: true,
        consents: { email: true, whatsapp: false },
      }),
    ).toThrow();
  });

  test("requires bank reference when manual donation is immediately succeeded", () => {
    expect(() =>
      manualDonationSchema.parse({
        requestId: "22222222-3333-4444-8555-666666666666",
        supporter: { name: "Ada", email: "ada@example.com", language: "zh-HK" },
        amountCents: 10000,
        currency: "HKD",
        purpose: "general",
        method: "manual",
        paymentStatus: "succeeded",
        receiptRequested: true,
        consents: { email: true, whatsapp: true },
      }),
    ).toThrow("bankReference");
  });

  test("BUG-51: bounds the manual donation bank reference to 120 characters, as reconcile does", () => {
    const gift = (bankReference: string) => ({
      requestId: "22222222-3333-4444-8555-666666666666",
      supporterId: "8ddfd279-4ba7-4c2b-9e3c-1dbf17bb5ead",
      amountCents: 10000,
      currency: "HKD",
      purpose: "general",
      method: "fps",
      paymentStatus: "succeeded",
      bankReference,
      receiptRequested: false,
      consents: { email: false, whatsapp: false },
    });
    expect(manualDonationSchema.parse(gift(`  ${"R".repeat(120)}  `)).bankReference).toBe(
      "R".repeat(120),
    );
    expect(() => manualDonationSchema.parse(gift("R".repeat(121)))).toThrow();
  });

  test("requires exactly one manual donation supporter identity", () => {
    expect(() =>
      manualDonationSchema.parse({
        requestId: "22222222-3333-4444-8555-666666666666",
        supporterId: "8ddfd279-4ba7-4c2b-9e3c-1dbf17bb5ead",
        supporter: { name: "Ada", email: "ada@example.com", language: "zh-HK" },
        amountCents: 10000,
        currency: "HKD",
        purpose: "general",
        method: "manual",
        paymentStatus: "pending",
        receiptRequested: true,
      }),
    ).toThrow("Exactly one");

    expect(() =>
      manualDonationSchema.parse({
        requestId: "22222222-3333-4444-8555-666666666666",
        amountCents: 10000,
        currency: "HKD",
        purpose: "general",
        method: "manual",
        paymentStatus: "pending",
        receiptRequested: true,
      }),
    ).toThrow("Exactly one");
  });

  test("normalizes supporter updates", () => {
    const parsed = supporterUpdateSchema.parse({
      expectedVersion: 4,
      name: "  Ada Wong  ",
      phone: "  9123 4567 ",
      language: "en",
      tags: [" major donor ", "", "medical"],
      roles: [" donor ", "volunteer", "donor"],
      deleted: false,
    });

    expect(parsed).toEqual({
      expectedVersion: 4,
      name: "Ada Wong",
      phone: "9123 4567",
      language: "en",
      tags: ["major donor", "medical"],
      roles: ["donor", "volunteer"],
      deleted: false,
    });
  });

  test("requires a safe expected version for supporter edits", () => {
    expect(supporterUpdateSchema.safeParse({ name: "Ada" }).success).toBe(false);
    expect(supporterUpdateSchema.safeParse({ name: "Ada", expectedVersion: 0 }).success).toBe(
      false,
    );
    expect(
      supporterUpdateSchema.safeParse({ name: "Ada", expectedVersion: Number.MAX_SAFE_INTEGER + 1 })
        .success,
    ).toBe(false);
  });

  test("normalizes explicit empty supporter update phone to null", () => {
    expect(supporterUpdateSchema.parse({ expectedVersion: 4, phone: "" })).toEqual({
      expectedVersion: 4,
      phone: null,
    });
    expect(supporterUpdateSchema.parse({ expectedVersion: 4, phone: null })).toEqual({
      expectedVersion: 4,
      phone: null,
    });
  });

  test("dedupes supporter input tags", () => {
    const parsed = supporterInputSchema.parse({
      name: "Ada",
      email: "ADA@example.com",
      language: "zh-HK",
      tags: [" medical ", "medical", "", " donor "],
      roles: [" volunteer ", "donor", "volunteer"],
    });

    expect(parsed.email).toBe("ada@example.com");
    expect(parsed.tags).toEqual(["medical", "donor"]);
    expect(parsed.roles).toEqual(["volunteer", "donor"]);
  });

  test("defaults manually created supporters to donor when no role is provided", () => {
    const parsed = supporterInputSchema.parse({
      name: "Ada",
      email: "ada@example.com",
      language: "zh-HK",
    });

    expect(parsed.roles).toEqual(["donor"]);
  });

  test("accepts partial channel consent updates", () => {
    const parsed = consentUpdateSchema.parse({
      source: "phone_call",
      email: true,
      whatsapp: false,
      timestamp: "2026-06-24T09:00:00.000Z",
    });

    expect(parsed.source).toBe("phone_call");
    expect(parsed.email).toBe(true);
    expect(parsed.whatsapp).toBe(false);
  });

  test("normalizes export filters with default scope", () => {
    const parsed = exportSearchSchema.parse({
      q: " receipt ",
      purpose: "sponsor",
    });

    expect(parsed.q).toBe("receipt");
    expect(parsed.purpose).toBe("sponsor");
    expect(parsed.includeDeleted).toBe(false);
  });

  describe("BUG-12: supporter phone and tags are bounded", () => {
    const longPhone = "9".repeat(41);
    const longTag = "t".repeat(41);
    const manyTags = Array.from({ length: 51 }, (_, i) => `tag-${i}`);
    const base = { name: "Ada", email: "ada@example.com", language: "en" };

    test("BUG-12: the update schema rejects a phone over 40 characters", () => {
      expect(
        supporterUpdateSchema.safeParse({ expectedVersion: 1, phone: longPhone }).success,
      ).toBe(false);
    });

    test("BUG-12: the update schema rejects a tag over 40 characters", () => {
      expect(supporterUpdateSchema.safeParse({ expectedVersion: 1, tags: [longTag] }).success).toBe(
        false,
      );
    });

    test("BUG-12: the update schema rejects more than 50 tags", () => {
      expect(supporterUpdateSchema.safeParse({ expectedVersion: 1, tags: manyTags }).success).toBe(
        false,
      );
    });

    test("BUG-12: the create schema rejects an oversized phone, tag or tag list", () => {
      expect(supporterInputSchema.safeParse({ ...base, phone: longPhone }).success).toBe(false);
      expect(supporterInputSchema.safeParse({ ...base, tags: [longTag] }).success).toBe(false);
      expect(supporterInputSchema.safeParse({ ...base, tags: manyTags }).success).toBe(false);
    });
  });
});
