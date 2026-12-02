import type { PartnerLogo } from "../../../lib/site/partnerLogos/types";

/** The partner-logos table stores 0..999; the screen offers the same bound for a new row. */
export const PARTNER_LOGO_NEXT_ORDER_MAX = 999;

/** One logo row while it is being edited, including a file that has not been uploaded yet. */
export type PartnerLogoDraft = {
  id?: string;
  name: string;
  imagePath: string;
  width: number;
  height: number;
  sortOrder: number;
  isActive: boolean;
  file: File | null;
};

/** The form for an existing logo, or a blank one for the next position in the list. */
export function partnerLogoDraftFor(logo: PartnerLogo | null, nextOrder: number): PartnerLogoDraft {
  return logo
    ? {
        id: logo.id,
        name: logo.name,
        imagePath: logo.imagePath,
        width: logo.width,
        height: logo.height,
        sortOrder: logo.sortOrder,
        isActive: logo.isActive,
        file: null,
      }
    : {
        name: "",
        imagePath: "",
        width: 106,
        height: 106,
        sortOrder: nextOrder,
        isActive: true,
        file: null,
      };
}

/** Whether a new-logo form already holds something the staff member typed or picked. */
export function hasNewPartnerLogoInput(draft: PartnerLogoDraft): boolean {
  return draft.id === undefined && (draft.name.trim() !== "" || draft.file !== null);
}

/**
 * What the header "Add logo" button does. It only opens a blank form; when a filled *new* form is
 * already open it returns that same draft, so a second click never discards the name, the picked
 * file or its preview (the file input keeps showing the picked file, and the form still saves).
 * Editing an existing logo, or an empty form, is replaced by a blank one as before.
 */
export function draftAfterAddClicked(
  draft: PartnerLogoDraft | null,
  nextOrder: number,
): PartnerLogoDraft {
  if (draft && hasNewPartnerLogoInput(draft)) return draft;
  return partnerLogoDraftFor(null, nextOrder);
}

/**
 * A hide/show button in the list is a save of its own. When the row being edited is toggled, the
 * open form takes the new state so a later "Save" (which writes `isActive`) cannot make a hidden
 * logo visible again just because the form was opened while it was shown.
 */
export function draftAfterToggle(
  draft: PartnerLogoDraft | null,
  toggled: { id: string; active: boolean },
): PartnerLogoDraft | null {
  if (!draft || draft.id !== toggled.id) return draft;
  return { ...draft, isActive: toggled.active };
}
