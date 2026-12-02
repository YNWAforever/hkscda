import { fetchAdminJson } from "../../../lib/admin/http";
import type { AdminLanguage } from "../../../lib/admin/language";
import { AdminApiError, adminErrorMessage } from "../../../lib/admin/session";
import type {
  PaginatedPaymentPublicConfig,
  PaymentPublicConfigPublishResult,
} from "../../../lib/paymentPublicConfig/repository.server";
import type {
  PaymentPublicConfig,
  PaymentPublicConfigMethod,
  PaymentPublicConfigState,
} from "../../../lib/paymentPublicConfig/types";

export type PaymentMethodFilters = {
  method?: PaymentPublicConfigMethod | "all";
  state?: PaymentPublicConfigState | "all";
  page?: number;
  pageSize?: number;
};

export type PaymentMethodMutationOperation =
  | "save"
  | "submit"
  | "withdraw"
  | "return-to-draft"
  | "publish";
export type AdminJsonRequest = <T>(path: string, init?: RequestInit) => Promise<T>;

export type PaymentMethodPublishAttempt = {
  idempotencyKey: string;
  payload: { expectedVersion: number; idempotencyKey: string };
};

/**
 * Why a submit, withdraw or publish failed. The text is written when the screen renders (see
 * `paymentMethodSaveFailureText`), so it follows the admin's language. `cause` is the error the
 * server or the browser gave, kept only when it has a message to show.
 */
export type PaymentMethodMutationError<T> =
  | { kind: "conflict"; preservedDraft: T }
  | { kind: "error"; cause?: unknown };

export function buildPaymentMethodSearchParams(input: PaymentMethodFilters = {}) {
  const params = new URLSearchParams();
  if (input.method && input.method !== "all") params.set("method", input.method);
  if (input.state && input.state !== "all") params.set("state", input.state);
  params.set("page", String(boundInteger(input.page ?? 1, 1, Number.MAX_SAFE_INTEGER)));
  params.set("pageSize", String(boundInteger(input.pageSize ?? 25, 1, 50)));
  return params;
}

export async function fetchPaymentMethodConfigs(
  filters: PaymentMethodFilters = {},
  request: AdminJsonRequest = fetchAdminJson,
) {
  return request<PaginatedPaymentPublicConfig>(
    `/api/admin/payment-methods?${buildPaymentMethodSearchParams(filters)}`,
  );
}

export async function mutatePaymentMethodConfig(
  id: string,
  operation: PaymentMethodMutationOperation,
  payload: unknown,
  request: AdminJsonRequest = fetchAdminJson,
) {
  const encodedId = encodeURIComponent(id);
  const route =
    operation === "save"
      ? `/api/admin/payment-methods/${encodedId}`
      : `/api/admin/payment-methods/${encodedId}/${operation}`;

  return request<PaymentPublicConfig | PaymentPublicConfigPublishResult>(route, {
    method: operation === "save" ? "PATCH" : "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function createPaymentMethodConfig(
  input: {
    method: PaymentPublicConfigMethod;
    isPubliclyVisible: boolean;
    displayLabelZh: string;
    displayLabelEn: string;
    sortOrder: number;
    details: Record<string, string>;
  },
  request: AdminJsonRequest = fetchAdminJson,
) {
  return request<PaymentPublicConfig>("/api/admin/payment-methods", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
}

export function resolveMutationError<T>(
  error: unknown,
  localDraft: T,
): PaymentMethodMutationError<T> {
  const isConflict =
    error instanceof AdminApiError
      ? error.status === 409 && error.code === "conflict"
      : hasStructuredConflict(error);

  if (isConflict) return { kind: "conflict", preservedDraft: localDraft };

  return { kind: "error", cause: error instanceof Error && error.message ? error : undefined };
}

export type PaymentMethodSaveErrorCode = "conflict" | "save_failed";

/**
 * Why a submit, withdraw or publish failed, as the screen keeps it: a code for the text to show
 * when there is no better one, and the `cause` (the caught error) whose own message is shown first.
 * The text of the codes is in `paymentMethodsCopy.errors`.
 */
export type PaymentMethodSaveFailure = { code: PaymentMethodSaveErrorCode; cause?: unknown };

/** The failure to keep for a caught error: a version conflict, or the error with a message to show. */
export function paymentMethodSaveFailure(error: unknown): PaymentMethodSaveFailure {
  const resolved = resolveMutationError(error, null);
  return resolved.kind === "conflict"
    ? { code: "conflict" }
    : { code: "save_failed", cause: resolved.cause };
}

/**
 * The message for a failure in `language`: the cause's own message (a session error is translated),
 * else the code's text from `errors`, which is `paymentMethodsCopy.errors` for the language.
 */
export function paymentMethodSaveFailureText(
  failure: PaymentMethodSaveFailure,
  errors: Record<PaymentMethodSaveErrorCode, string>,
  language: AdminLanguage,
): string {
  return adminErrorMessage(failure.cause, language) ?? errors[failure.code];
}

export function createPaymentMethodPublishAttempt(
  expectedVersion: number,
  createIdempotencyKey: () => string = () => crypto.randomUUID(),
): PaymentMethodPublishAttempt {
  const idempotencyKey = createIdempotencyKey();
  return { idempotencyKey, payload: { expectedVersion, idempotencyKey } };
}

/**
 * Whether `adminUserId` prepared this revision: submitted it or edited its content. Such an actor
 * may not publish it; publish_payment_public_config refuses them with 42501 (BUG-38).
 */
export function preparedByActor(
  config: Pick<PaymentPublicConfig, "submittedBy" | "editedBy">,
  adminUserId: string,
) {
  if (config.submittedBy && config.submittedBy === adminUserId) return true;
  return config.editedBy.includes(adminUserId);
}

export function canPublish(input: {
  config: Pick<PaymentPublicConfig, "state" | "submittedBy" | "editedBy">;
  currentActorAdminUserId: string;
  currentActorRole: "staff" | "treasurer" | "admin";
}) {
  if (input.config.state !== "in_review") return false;
  if (input.currentActorRole !== "treasurer" && input.currentActorRole !== "admin") return false;
  if (preparedByActor(input.config, input.currentActorAdminUserId)) return false;
  return true;
}

function boundInteger(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function hasStructuredConflict(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { status?: unknown; error?: { code?: unknown } };
  return candidate.status === 409 && candidate.error?.code === "conflict";
}

/** The longest display name the API accepts for a setting (`paymentPublicConfigDraftInputSchema`). */
export const PAYMENT_METHOD_LABEL_MAX = 80;
/** The largest sort order the admin screens use; the API only requires an integer of 0 or more. */
export const PAYMENT_METHOD_SORT_ORDER_MAX = 999;

/**
 * fps and payme are the methods whose public instruction the donate page renders from `details`
 * (`resolvePaymentInstructions`, and `loadPublicPaymentMethods` refuses a published row without
 * them). The editor requires the same two fields for these methods so a publish cannot silently
 * disable the method on the public page.
 */
export function needsPaymentInstructionDetails(method: PaymentPublicConfigMethod) {
  return method === "fps" || method === "payme";
}

/** The fields of the create/edit draft form, as the screen keeps them before a save. */
export type PaymentMethodDraftForm = {
  mode: "create" | "edit";
  id?: string;
  /** The row version an edit is based on; the save then fails on someone else's change. */
  expectedVersion?: number;
  method: PaymentPublicConfigMethod;
  isPubliclyVisible: boolean;
  displayLabelZh: string;
  displayLabelEn: string;
  sortOrder: number;
  payableTo: string;
  identifier: string;
  /**
   * Details already stored on the row. The form only edits the two instruction fields, so keeping
   * the rest means a save never drops a key the editor does not show.
   */
  details: Record<string, string>;
};

export type PaymentMethodField =
  | "displayLabelZh"
  | "displayLabelEn"
  | "payableTo"
  | "identifier"
  | "sortOrder";
export type PaymentMethodFieldError = "required" | "too_long" | "sort_order";
export type PaymentMethodFieldErrors = Partial<Record<PaymentMethodField, PaymentMethodFieldError>>;

/** A blank draft for the newest position in the list. */
export function emptyPaymentMethodDraftForm(nextSortOrder = 0): PaymentMethodDraftForm {
  return {
    mode: "create",
    method: "fps",
    isPubliclyVisible: true,
    displayLabelZh: "",
    displayLabelEn: "",
    sortOrder: nextSortOrder,
    payableTo: "",
    identifier: "",
    details: {},
  };
}

/** The edit form for a draft: what the row already stores, and the version the save is based on. */
export function paymentMethodDraftFormForConfig(
  config: PaymentPublicConfig,
): PaymentMethodDraftForm {
  return {
    mode: "edit",
    id: config.id,
    expectedVersion: config.version,
    method: config.method,
    isPubliclyVisible: config.isPubliclyVisible,
    displayLabelZh: config.displayLabelZh,
    displayLabelEn: config.displayLabelEn,
    sortOrder: config.sortOrder,
    payableTo: config.details.payableTo ?? "",
    identifier: config.details.identifier ?? "",
    details: { ...config.details },
  };
}

/** The position after the last setting, within the range the admin screen accepts. */
export function nextPaymentMethodSortOrder(configs: Pick<PaymentPublicConfig, "sortOrder">[]) {
  const highest = configs.reduce((current, config) => Math.max(current, config.sortOrder), -1);
  return Math.min(PAYMENT_METHOD_SORT_ORDER_MAX, Math.max(0, highest + 1));
}

/**
 * What must be fixed before a create or save is sent. `null` means the form can be submitted; the
 * same rules are enforced by the API schema, this only keeps the round trip out of the way.
 */
export function validatePaymentMethodForm(
  form: PaymentMethodDraftForm,
): PaymentMethodFieldErrors | null {
  const errors: PaymentMethodFieldErrors = {};
  if (!form.displayLabelZh.trim()) errors.displayLabelZh = "required";
  else if (form.displayLabelZh.trim().length > PAYMENT_METHOD_LABEL_MAX)
    errors.displayLabelZh = "too_long";
  if (!form.displayLabelEn.trim()) errors.displayLabelEn = "required";
  else if (form.displayLabelEn.trim().length > PAYMENT_METHOD_LABEL_MAX)
    errors.displayLabelEn = "too_long";
  if (!Number.isInteger(form.sortOrder) || form.sortOrder < 0) errors.sortOrder = "sort_order";
  if (needsPaymentInstructionDetails(form.method)) {
    if (!form.payableTo.trim()) errors.payableTo = "required";
    if (!form.identifier.trim()) errors.identifier = "required";
  }
  return Object.keys(errors).length > 0 ? errors : null;
}

/**
 * The API body for a create (`POST`) or save (`PATCH`, which adds `expectedVersion`). Both labels
 * and the two instruction fields are trimmed; an empty instruction field is removed rather than
 * stored as an empty string, and every other stored detail key is kept.
 */
export function paymentMethodDraftInput(form: PaymentMethodDraftForm) {
  const details: Record<string, string> = { ...form.details };
  assignDetail(details, "payableTo", form.payableTo);
  assignDetail(details, "identifier", form.identifier);
  return {
    method: form.method,
    isPubliclyVisible: form.isPubliclyVisible,
    displayLabelZh: form.displayLabelZh.trim(),
    displayLabelEn: form.displayLabelEn.trim(),
    sortOrder: form.sortOrder,
    details,
  };
}

function assignDetail(details: Record<string, string>, key: string, raw: string) {
  const value = raw.trim();
  if (value) details[key] = value;
  else delete details[key];
}
