import { describe, expect, test } from "bun:test";

import {
  buildPaymentMethodSearchParams,
  canPublish,
  createPaymentMethodPublishAttempt,
  emptyPaymentMethodDraftForm,
  fetchPaymentMethodConfigs,
  mutatePaymentMethodConfig,
  needsPaymentInstructionDetails,
  nextPaymentMethodSortOrder,
  paymentMethodDraftFormForConfig,
  paymentMethodDraftInput,
  resolveMutationError,
  validatePaymentMethodForm,
} from "./paymentMethodsLogic";

import type { PaymentPublicConfig } from "../../../lib/paymentPublicConfig/types";

describe("buildPaymentMethodSearchParams", () => {
  test("omits method/state when 'all', defaults page/pageSize", () => {
    const params = buildPaymentMethodSearchParams({ method: "all", state: "all" });
    expect(params.get("method")).toBeNull();
    expect(params.get("state")).toBeNull();
    expect(params.get("page")).toBe("1");
    expect(params.get("pageSize")).toBe("25");
  });

  test("includes an explicit method and state", () => {
    const params = buildPaymentMethodSearchParams({ method: "fps", state: "in_review" });
    expect(params.get("method")).toBe("fps");
    expect(params.get("state")).toBe("in_review");
  });
});

describe("fetchPaymentMethodConfigs", () => {
  test("requests the payment-methods list endpoint with the built query string", async () => {
    const calls: Array<{ path: string; init?: RequestInit }> = [];
    const response = { items: [], total: 0, page: 1, pageSize: 25 };
    const request = async <T>(path: string, init?: RequestInit) => {
      calls.push({ path, init });
      return response as T;
    };

    await fetchPaymentMethodConfigs({ method: "fps" }, request);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.path).toContain("/api/admin/payment-methods?");
    expect(calls[0]?.path).toContain("method=fps");
  });
});

describe("mutatePaymentMethodConfig", () => {
  test("uses PATCH against the base id route for 'save'", async () => {
    const calls: Array<{ path: string; init?: RequestInit }> = [];
    const request = async <T>(path: string, init?: RequestInit) => {
      calls.push({ path, init });
      return {} as T;
    };

    await mutatePaymentMethodConfig("abc", "save", { expectedVersion: 1 }, request);

    expect(calls).toEqual([
      {
        path: "/api/admin/payment-methods/abc",
        init: {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expectedVersion: 1 }),
        },
      },
    ]);
  });

  test("uses POST against the operation sub-route for 'publish'", async () => {
    const calls: Array<{ path: string; init?: RequestInit }> = [];
    const request = async <T>(path: string, init?: RequestInit) => {
      calls.push({ path, init });
      return {} as T;
    };
    const payload = { expectedVersion: 1, idempotencyKey: "x" };

    await mutatePaymentMethodConfig("abc", "publish", payload, request);

    expect(calls).toEqual([
      {
        path: "/api/admin/payment-methods/abc/publish",
        init: {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      },
    ]);
  });
});

describe("canPublish", () => {
  test("is false for a staff actor even on an in_review row", () => {
    expect(
      canPublish({
        config: { state: "in_review", submittedBy: "other", editedBy: [] },
        currentActorAdminUserId: "me",
        currentActorRole: "staff",
      }),
    ).toBe(false);
  });

  test("is false when the treasurer is the same person who submitted", () => {
    expect(
      canPublish({
        config: { state: "in_review", submittedBy: "me", editedBy: [] },
        currentActorAdminUserId: "me",
        currentActorRole: "treasurer",
      }),
    ).toBe(false);
  });

  test("is true for a different treasurer on an in_review row", () => {
    expect(
      canPublish({
        config: { state: "in_review", submittedBy: "other", editedBy: [] },
        currentActorAdminUserId: "me",
        currentActorRole: "treasurer",
      }),
    ).toBe(true);
  });

  test("is true for a different admin on an in_review row", () => {
    expect(
      canPublish({
        config: { state: "in_review", submittedBy: "other", editedBy: [] },
        currentActorAdminUserId: "me",
        currentActorRole: "admin",
      }),
    ).toBe(true);
  });

  test("BUG-38: is false when the treasurer edited the draft that someone else submitted", () => {
    expect(
      canPublish({
        config: { state: "in_review", submittedBy: "other", editedBy: ["third", "me"] },
        currentActorAdminUserId: "me",
        currentActorRole: "treasurer",
      }),
    ).toBe(false);
  });

  test("BUG-38: is true for a treasurer who neither edited nor submitted the draft", () => {
    expect(
      canPublish({
        config: { state: "in_review", submittedBy: "other", editedBy: ["other", "third"] },
        currentActorAdminUserId: "me",
        currentActorRole: "admin",
      }),
    ).toBe(true);
  });

  test("is false when the row is not in_review", () => {
    expect(
      canPublish({
        config: { state: "draft", submittedBy: null, editedBy: [] },
        currentActorAdminUserId: "me",
        currentActorRole: "admin",
      }),
    ).toBe(false);
  });
});

describe("createPaymentMethodPublishAttempt", () => {
  test("builds a payload carrying the given expectedVersion and a generated idempotency key", () => {
    const attempt = createPaymentMethodPublishAttempt(3, () => "fixed-key");
    expect(attempt.idempotencyKey).toBe("fixed-key");
    expect(attempt.payload).toEqual({ expectedVersion: 3, idempotencyKey: "fixed-key" });
  });
});

describe("resolveMutationError", () => {
  test("maps a structured 409 conflict response to a conflict result preserving the draft", () => {
    const result = resolveMutationError(
      { status: 409, error: { code: "conflict" } },
      { draft: true },
    );
    expect(result.kind).toBe("conflict");
    if (result.kind === "conflict") expect(result.preservedDraft).toEqual({ draft: true });
  });

  test("maps any other error to a generic error result", () => {
    const result = resolveMutationError(new Error("network down"), { draft: true });
    // The error is kept as the cause, so the screen shows the server's own message.
    expect(result.kind).toBe("error");
    if (result.kind === "error") expect((result.cause as Error).message).toBe("network down");
    expect("message" in result).toBe(false);
  });
});

const CONFIG: PaymentPublicConfig = {
  id: "11111111-1111-1111-1111-111111111111",
  method: "fps",
  isPubliclyVisible: true,
  displayLabelZh: "��Ƨ�",
  displayLabelEn: "FPS",
  sortOrder: 2,
  details: { payableTo: "�ܽd���ڤH", identifier: "TEST-FPS", bankName: "�O�d" },
  state: "draft",
  version: 4,
  createdBy: "admin-1",
  updatedBy: "admin-1",
  editedBy: ["admin-1"],
  submittedBy: null,
  submittedAt: null,
  publishedBy: null,
  publishedAt: null,
  archivedBy: null,
  archivedAt: null,
  createdAt: "2026-08-31T00:00:00Z",
  updatedAt: "2026-08-31T00:00:00Z",
};

describe("payment draft form", () => {
  test("a new form starts blank, visible, on the given position", () => {
    const form = emptyPaymentMethodDraftForm(3);
    expect(form).toMatchObject({
      mode: "create",
      method: "fps",
      isPubliclyVisible: true,
      sortOrder: 3,
      displayLabelZh: "",
      displayLabelEn: "",
      payableTo: "",
      identifier: "",
      details: {},
    });
    expect(form.id).toBeUndefined();
  });

  test("the next position follows the last row and stays within the admin range", () => {
    expect(nextPaymentMethodSortOrder([])).toBe(0);
    expect(nextPaymentMethodSortOrder([{ sortOrder: 2 }, { sortOrder: 7 }])).toBe(8);
    expect(nextPaymentMethodSortOrder([{ sortOrder: 999 }])).toBe(999);
  });

  test("only fps and payme carry a public instruction the donate page renders", () => {
    expect(needsPaymentInstructionDetails("fps")).toBe(true);
    expect(needsPaymentInstructionDetails("payme")).toBe(true);
    expect(needsPaymentInstructionDetails("stripe")).toBe(false);
    expect(needsPaymentInstructionDetails("paypal")).toBe(false);
    expect(needsPaymentInstructionDetails("alipayhk")).toBe(false);
  });

  test("the edit form takes the stored values and the version the save is based on", () => {
    const form = paymentMethodDraftFormForConfig(CONFIG);
    expect(form).toMatchObject({
      mode: "edit",
      id: CONFIG.id,
      expectedVersion: 4,
      method: "fps",
      displayLabelZh: "��Ƨ�",
      displayLabelEn: "FPS",
      sortOrder: 2,
      payableTo: "�ܽd���ڤH",
      identifier: "TEST-FPS",
      details: CONFIG.details,
    });
  });

  test("requires both display names and an integer position", () => {
    expect(
      validatePaymentMethodForm({ ...emptyPaymentMethodDraftForm(), method: "stripe" }),
    ).toEqual({ displayLabelZh: "required", displayLabelEn: "required" });
    expect(
      validatePaymentMethodForm({
        ...emptyPaymentMethodDraftForm(),
        method: "stripe",
        displayLabelZh: "x".repeat(81),
        displayLabelEn: "ok",
        sortOrder: -1,
      }),
    ).toEqual({ displayLabelZh: "too_long", sortOrder: "sort_order" });
    expect(
      validatePaymentMethodForm({
        ...emptyPaymentMethodDraftForm(),
        method: "stripe",
        displayLabelZh: "Stripe",
        displayLabelEn: "Stripe",
      }),
    ).toBeNull();
  });

  test("issue 2: fps and payme must have a payee and an identifier before publish", () => {
    const form = {
      ...emptyPaymentMethodDraftForm(),
      displayLabelZh: "��Ƨ�",
      displayLabelEn: "FPS",
    };
    expect(validatePaymentMethodForm(form)).toEqual({
      payableTo: "required",
      identifier: "required",
    });
    expect(validatePaymentMethodForm({ ...form, method: "payme" })).toEqual({
      payableTo: "required",
      identifier: "required",
    });
    expect(validatePaymentMethodForm({ ...form, method: "stripe" })).toBeNull();
  });

  test("the save body trims fields, drops empty instructions and keeps the other stored details", () => {
    const input = paymentMethodDraftInput({
      ...paymentMethodDraftFormForConfig(CONFIG),
      payableTo: "  �s���ڤH  ",
      displayLabelZh: " ��Ƨ� ",
      identifier: "   ",
    });
    expect(input.displayLabelZh).toBe("��Ƨ�");
    expect(input.details).toEqual({ payableTo: "�s���ڤH", bankName: "�O�d" });
    expect(input).toMatchObject({
      method: "fps",
      isPubliclyVisible: true,
      sortOrder: 2,
      displayLabelEn: "FPS",
    });
  });
});
