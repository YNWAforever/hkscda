import { describe, expect, test } from "bun:test";

import type { PartnerLogo } from "../../../lib/site/partnerLogos/types";
import {
  draftAfterAddClicked,
  draftAfterToggle,
  hasNewPartnerLogoInput,
  partnerLogoDraftFor,
} from "./partnerLogosLogic";

const LOGO: PartnerLogo = {
  id: "11111111-1111-1111-1111-111111111111",
  name: "測試伙伴甲",
  imagePath: "partner-logos/example.png",
  imageUrl: "https://example.test/logo.png",
  width: 106,
  height: 106,
  sortOrder: 0,
  isActive: true,
};

describe("partner logo drafts", () => {
  test("an edit draft takes the stored row, including a hidden state", () => {
    const hidden = { ...LOGO, isActive: false };
    expect(partnerLogoDraftFor(hidden, 0)).toMatchObject({
      id: LOGO.id,
      name: LOGO.name,
      imagePath: LOGO.imagePath,
      width: 106,
      height: 106,
      isActive: false,
      file: null,
    });
  });

  test("a new draft starts at the given position, visible and with no file", () => {
    expect(partnerLogoDraftFor(null, 4)).toMatchObject({
      name: "",
      imagePath: "",
      width: 106,
      height: 106,
      sortOrder: 4,
      isActive: true,
      file: null,
    });
  });

  test("issue 3: hiding the row being edited changes the open form's state too", () => {
    // Opening the form while the logo was visible, then hiding it in the list.
    const draft = partnerLogoDraftFor(LOGO, LOGO.sortOrder);
    const afterToggle = draftAfterToggle(draft, { id: LOGO.id, active: false });
    expect(afterToggle?.isActive).toBe(false);
    // The name the staff member typed before hiding is kept.
    const renamed = { ...draft!, name: "測試伙伴甲新名稱" };
    expect(draftAfterToggle(renamed, { id: LOGO.id, active: false })).toMatchObject({
      name: "測試伙伴甲新名稱",
      isActive: false,
    });
    // What the form would save must therefore keep the logo hidden.
    const saved = draftAfterToggle(draft, { id: LOGO.id, active: false })!;
    expect(saved.isActive).toBe(false);
  });

  test("issue 3: toggling another row leaves the open form alone", () => {
    const draft = partnerLogoDraftFor(LOGO, LOGO.sortOrder);
    const other = "22222222-2222-2222-2222-222222222222";
    expect(draftAfterToggle(draft, { id: other, active: false })).toBe(draft);
    expect(draftAfterToggle(null, { id: LOGO.id, active: false })).toBeNull();
  });

  test("issue 3: showing the hidden row again changes the open form back to visible", () => {
    const draft = partnerLogoDraftFor({ ...LOGO, isActive: false }, LOGO.sortOrder);
    expect(draftAfterToggle(draft, { id: LOGO.id, active: true })?.isActive).toBe(true);
  });
});

describe("the Add logo button", () => {
  test("issue 11: a filled new form is kept, so its name and picked file survive a second click", () => {
    const file = new File(["x"], "partner-test.png", { type: "image/png" });
    const filled = { ...partnerLogoDraftFor(null, 1), name: "伙伴乙", file };
    expect(hasNewPartnerLogoInput(filled)).toBe(true);
    // The same draft object comes back: React does not clear the form or the file input.
    expect(draftAfterAddClicked(filled, 2)).toBe(filled);
  });

  test("issue 11: a file alone is enough to keep the new form", () => {
    const file = new File(["x"], "partner-test.png", { type: "image/png" });
    const picked = { ...partnerLogoDraftFor(null, 1), file };
    expect(draftAfterAddClicked(picked, 2)).toBe(picked);
  });

  test("Add still opens a blank form when none is open, or when Add is pressed again after a discard", () => {
    expect(draftAfterAddClicked(null, 3)).toMatchObject({ name: "", imagePath: "", sortOrder: 3 });
    const discarded = partnerLogoDraftFor(null, 3);
    expect(draftAfterAddClicked(discarded, 7)).toMatchObject({ name: "", sortOrder: 7 });
  });

  test("Add from an edit form still opens the blank new-logo form", () => {
    const editing = { ...partnerLogoDraftFor(LOGO, LOGO.sortOrder), name: "改名中" };
    expect(draftAfterAddClicked(editing, 8)).toMatchObject({
      name: "",
      imagePath: "",
      sortOrder: 8,
      isActive: true,
    });
    expect(draftAfterAddClicked(editing, 8).id).toBeUndefined();
  });

  test("a new form with only whitespace in the name is not filled", () => {
    const blank = { ...partnerLogoDraftFor(null, 0), name: "   " };
    expect(hasNewPartnerLogoInput(blank)).toBe(false);
    expect(draftAfterAddClicked(blank, 2)).not.toBe(blank);
  });
});
