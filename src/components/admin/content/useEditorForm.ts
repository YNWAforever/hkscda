import { createContext, useContext, useEffect, useState, type SetStateAction } from "react";

import { sameFormValues } from "./editorState";

export const DirtyPanelContext = createContext<(panel: string, dirty: boolean) => void>(
  () => undefined,
);

/** Keep an active edit based on the values the editor saw when typing began. */
export function useEditorForm<Form extends Record<string, unknown>>(
  panel: string,
  saved: Form,
  /**
   * A field the hook does not hold a baseline for (for example a body that is loaded lazily or
   * refreshed after a save). It participates in the dirty report so the panel banner stays
   * correct even before the hook's own draft exists.
   */
  externalDirty = false,
) {
  const report = useContext(DirtyPanelContext);
  const [draft, setDraft] = useState<{ base: Form; value: Form } | null>(null);
  const draftDirty = draft !== null && !sameFormValues(draft.value, saved);
  const dirty = draftDirty || externalDirty;
  const form = draft && draftDirty ? draft.value : saved;

  useEffect(() => {
    report(panel, dirty);
  }, [panel, dirty, report]);

  useEffect(() => {
    // When the server catches up, future refreshes should flow directly into the form.
    if (draft && !draftDirty) setDraft(null);
  }, [draft, draftDirty]);

  function setForm(change: SetStateAction<Form>) {
    setDraft((current) => {
      const active = current && !sameFormValues(current.value, saved) ? current : null;
      const base = active?.base ?? saved;
      const value = typeof change === "function" ? change(active?.value ?? saved) : change;
      if (sameFormValues(value, saved) || sameFormValues(value, base)) return null;
      return { base, value };
    });
  }

  function update<Key extends keyof Form>(key: Key, value: Form[Key]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  // The callback used by the submit handler captures that submission's form. A late
  // response cannot clear a newer edit, and the confirmed server values can be normalized.
  function markSaved() {
    setDraft((current) => (current?.value === form ? null : current));
  }

  return { form, setForm, update, dirty, markSaved };
}
