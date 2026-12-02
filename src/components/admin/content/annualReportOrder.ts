/**
 * The draft state of each annual report's sort-order field.
 *
 * The row's saved order stays authoritative: this state only holds text while the staff member
 * is editing or while a save is in flight. A successful save drops the draft so a later refetch
 * (including another admin's change) shows the stored value; a failed save keeps only a message
 * over that stored value, never a number. An invalid entry and an unchanged entry are both
 * cleared back to the stored value, and an unchanged entry is never sent (the blur of an
 * untouched field used to PATCH the same number again).
 *
 * Each reply is matched to the value it committed. A reply that arrives after the staff member
 * has typed something newer is ignored, so a slow answer cannot wipe a more recent edit.
 */
export type AnnualReportOrderMessage = "invalid" | "failed";

export type AnnualReportOrderState = {
  drafts: Readonly<Record<string, string>>;
  messages: Readonly<Record<string, AnnualReportOrderMessage>>;
};

export const EMPTY_ANNUAL_REPORT_ORDER_STATE: AnnualReportOrderState = { drafts: {}, messages: {} };

function withoutKey<T>(map: Readonly<Record<string, T>>, key: string): Record<string, T> {
  const next = { ...map };
  delete next[key];
  return next;
}

/** The value the row shows: the draft while it exists, otherwise the stored order. */
export function annualReportOrderValue(
  state: AnnualReportOrderState,
  reportId: string,
  savedOrder: number,
): string {
  return state.drafts[reportId] ?? String(savedOrder);
}

/** The message shown under the row's input, or null. */
export function annualReportOrderMessage(
  state: AnnualReportOrderState,
  reportId: string,
): AnnualReportOrderMessage | null {
  return state.messages[reportId] ?? null;
}

/** A non-negative integer, or null when the text is not one. */
export function parseAnnualReportOrder(value: string): number | null {
  const text = value.trim();
  if (!/^\d+$/.test(text)) return null;
  const order = Number(text);
  return Number.isSafeInteger(order) ? order : null;
}

/** The staff member is typing: keep the text and clear any earlier warning. */
export function annualReportOrderEdited(
  state: AnnualReportOrderState,
  reportId: string,
  value: string,
): AnnualReportOrderState {
  return {
    drafts: { ...state.drafts, [reportId]: value },
    messages: withoutKey(state.messages, reportId),
  };
}

/**
 * Leaving the field. `commit` is the order to PATCH, or null when the entry was invalid (the
 * stored value comes back with the "invalid" message) or unchanged (nothing is sent).
 */
export function annualReportOrderBlurred(
  state: AnnualReportOrderState,
  reportId: string,
  savedOrder: number,
): { state: AnnualReportOrderState; commit: number | null } {
  const order = parseAnnualReportOrder(annualReportOrderValue(state, reportId, savedOrder));
  if (order === null) {
    return {
      state: {
        drafts: withoutKey(state.drafts, reportId),
        messages: { ...state.messages, [reportId]: "invalid" },
      },
      commit: null,
    };
  }
  if (order === savedOrder) {
    return {
      state: {
        drafts: withoutKey(state.drafts, reportId),
        messages: withoutKey(state.messages, reportId),
      },
      commit: null,
    };
  }
  return {
    state: {
      drafts: { ...state.drafts, [reportId]: String(order) },
      messages: withoutKey(state.messages, reportId),
    },
    commit: order,
  };
}

/**
 * The server accepted this order. Its refetch is awaited, so the draft is dropped and the row
 * shows the stored (refreshed) order again. A reply for an older value than the one now typed
 * leaves the field alone.
 */
export function annualReportOrderSucceeded(
  state: AnnualReportOrderState,
  reportId: string,
  committedOrder: number,
): AnnualReportOrderState {
  const draft = state.drafts[reportId];
  if (draft !== undefined && draft !== String(committedOrder)) return state;
  return {
    drafts: withoutKey(state.drafts, reportId),
    messages: withoutKey(state.messages, reportId),
  };
}

/**
 * The server refused this order: show the stored order again and say the save failed. The
 * message does not carry a number, so a refreshed saved order is what the row displays. A reply
 * for an older value than the one now typed is ignored.
 */
export function annualReportOrderFailed(
  state: AnnualReportOrderState,
  reportId: string,
  committedOrder: number,
): AnnualReportOrderState {
  const draft = state.drafts[reportId];
  if (draft !== undefined && draft !== String(committedOrder)) return state;
  return {
    drafts: withoutKey(state.drafts, reportId),
    messages: { ...state.messages, [reportId]: "failed" },
  };
}
