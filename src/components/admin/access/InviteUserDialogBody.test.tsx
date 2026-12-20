import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { Dialog } from "../../ui/dialog";
import { expectNoChineseText, renderAdminInChinese, renderAdminInEnglish } from "../i18n/testing";
import { accessCopy } from "./copy";
import { InviteUserDialogBody } from "./InviteUserDialogBody";

function body(role: "staff" | "treasurer" | "admin" = "staff") {
  return (
    <Dialog>
      <InviteUserDialogBody
        email=""
        role={role}
        pending={false}
        onEmailChange={() => {}}
        onRoleChange={() => {}}
        onSubmit={() => {}}
      />
    </Dialog>
  );
}

describe("invite dialog", () => {
  test("labels the email field with a visible label tied to the input", () => {
    const markup = renderAdminInEnglish(body());
    const input = markup.match(/<input[^>]*type="email"[^>]*>/)?.[0] ?? "";
    const id = input.match(/id="([^"]+)"/)?.[1];
    expect(id).toBeTruthy();
    expect(markup).toMatch(new RegExp(`<label[^>]*for="${id}"[^>]*>Email</label>`));
  });

  test("gives the close button a name in the admin's language", () => {
    expect(renderAdminInEnglish(body())).toMatch(/<button[^>]*aria-label="Close"/);
    expect(renderAdminInChinese(body())).toMatch(/<button[^>]*aria-label="關閉"/);
  });

  test("says the system sends the invite, without naming a vendor", () => {
    const english = renderAdminInEnglish(body());
    expect(english).toContain("The system will send an admin invitation to this email.");
    expect(renderAdminInChinese(body())).toContain("系統會向此電郵發送管理後台邀請。");
    for (const half of [accessCopy.zh, accessCopy.en]) {
      expect(half.inviteDescription).not.toContain("Supabase");
    }
  });

  test("describes what each role can do beside the role menu", () => {
    const english = renderAdminInEnglish(body());
    expectNoChineseText(english);
    for (const role of ["staff", "treasurer", "admin"] as const) {
      expect(english).toContain(
        `<dt class="font-semibold text-[var(--color-panel)]">${accessCopy.en.roles[role]}</dt>`,
      );
      expect(english).toContain(accessCopy.en.roleDescriptions[role]);
      expect(renderAdminInChinese(body())).toContain(accessCopy.zh.roleDescriptions[role]);
    }
    // The role menu is named by its visible label and described by the role list.
    const trigger = english.match(/<button[^>]*role="combobox"[^>]*>/)?.[0] ?? "";
    const describedBy = trigger.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(describedBy).toBeTruthy();
    expect(english).toContain(`<dl id="${describedBy}"`);
    expect(trigger).toMatch(/aria-labelledby="[^"]+"/);
  });

  test("the role descriptions follow the role matrix wording", () => {
    // Treasurers cannot open animals or content; staff cannot open supporters or access.
    expect(accessCopy.en.roleDescriptions.treasurer).toContain("Cannot manage animals");
    expect(accessCopy.en.roleDescriptions.staff).toContain("Cannot open supporter records");
    expect(accessCopy.en.roleDescriptions.admin).toContain("access management");
    // The finance role keeps its glossary name, 司庫 / Treasurer.
    expect(accessCopy.zh.roles.treasurer).toBe("司庫");
    expect(accessCopy.en.roles.treasurer).toBe("Treasurer");
  });

  test("the page hides the primitive's English-only close button", () => {
    const source = readFileSync(new URL("./AccessManagement.tsx", import.meta.url), "utf8");
    expect(source).toContain('<DialogContent className="[&>button:last-child]:hidden">');
  });

  test("shows a preview of the pages the selected role can open", () => {
    const treasurer = renderAdminInEnglish(body("treasurer"));
    expectNoChineseText(treasurer);
    expect(treasurer).toContain("Preview pages this role can open: Treasurer");
    const start = treasurer.indexOf('data-role-preview="treasurer"');
    const preview = treasurer.slice(start);
    expect(preview).toContain("Supporters");
    expect(preview).toContain("Payments");
    expect(preview).not.toContain("Applications");
    expect(preview).toContain("Every role can also use Task overview.");
  });
});
