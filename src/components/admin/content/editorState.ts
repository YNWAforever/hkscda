import { ContentAdminError } from "./contentErrors";

export type EditorState = {
  version: number | undefined;
  revisionId: string | undefined;
  dirty: Record<string, boolean>;
  pending: boolean;
  conflict: boolean;
};
export function createEditorState(version?: number, revisionId?: string): EditorState {
  return { version, revisionId, dirty: {}, pending: false, conflict: false };
}
export type EditorEvent =
  | { type: "edit" | "saved"; panel: string }
  | { type: "conflict" }
  | { type: "reload"; version?: number; revisionId?: string };
export function editorTransition(state: EditorState, event: EditorEvent): EditorState {
  if (event.type === "reload") return createEditorState(event.version, event.revisionId);
  if (event.type === "conflict") return { ...state, conflict: true };
  return { ...state, dirty: { ...state.dirty, [event.panel]: event.type === "edit" } };
}
export function canPublish(state: EditorState) {
  return (
    state.version !== undefined &&
    Boolean(state.revisionId) &&
    !state.pending &&
    !state.conflict &&
    !Object.values(state.dirty).some(Boolean)
  );
}

/**
 * Whether two flat form values are still the same. An edit that has been undone is not an
 * unsaved change: the panel only stays dirty while at least one field differs from what was
 * saved (audit #12).
 */
export function sameFormValues(
  left: Readonly<Record<string, unknown>>,
  right: Readonly<Record<string, unknown>>,
): boolean {
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) => Object.hasOwn(right, key) && Object.is(left[key], right[key]));
}

export function canAcceptEditorReload(result: {
  isSuccess: boolean;
  isError: boolean;
  data?: unknown;
}) {
  return result.isSuccess && !result.isError && Boolean(result.data);
}
export function createEditorOperationGate() {
  let pending: Promise<void> | undefined;
  let operation: string | undefined;
  return (key: string, work: () => Promise<unknown>) => {
    if (pending)
      return key === operation ? pending : Promise.reject(new ContentAdminError("operation_busy"));
    operation = key;
    pending = Promise.resolve()
      .then(work)
      .then(() => undefined)
      .finally(() => {
        pending = undefined;
        operation = undefined;
      });
    return pending;
  };
}
