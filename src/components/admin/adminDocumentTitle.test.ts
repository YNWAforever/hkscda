import { describe, expect, test } from "bun:test";

import { adminDocumentTitle, adminPageTitleLabel } from "./adminDocumentTitle";
import { ADMIN_NAV_ITEMS } from "./adminNav";
import { adminCommonCopy } from "./i18n/adminCommonCopy";

describe("adminDocumentTitle", () => {
  test("names the page, then the admin, in the admin language", () => {
    expect(adminDocumentTitle("動物管理", "zh")).toBe("動物管理 · HKSCDA 管理後台");
    expect(adminDocumentTitle("Animals", "en")).toBe("Animals · HKSCDA admin");
  });

  test("shows the admin's name alone when the page has none", () => {
    for (const label of [null, undefined, "", "   "]) {
      expect(adminDocumentTitle(label, "zh")).toBe("HKSCDA 管理後台");
      expect(adminDocumentTitle(label, "en")).toBe("HKSCDA admin");
    }
  });

  test("never keeps the public site's title", () => {
    for (const language of ["zh", "en"] as const) {
      expect(adminDocumentTitle("x", language)).not.toContain("領養代替購買");
    }
  });
});

describe("adminPageTitleLabel", () => {
  const zh = adminCommonCopy.zh;
  const en = adminCommonCopy.en;

  test("names the task overview with its navigation label", () => {
    expect(adminPageTitleLabel("/admin/tasks", "zh", "tasks")).toBe(zh.layout.taskOverview);
    expect(adminPageTitleLabel("/admin/tasks", "en", "tasks")).toBe("Task overview");
  });

  test("names the dashboard by the section it shows", () => {
    expect(adminPageTitleLabel("/admin", "zh", "cat")).toBe(zh.navItems.cat);
    expect(adminPageTitleLabel("/admin", "en", "dog")).toBe(en.navItems.dog);
    expect(adminPageTitleLabel("/admin", "zh", "payments")).toBe(zh.navItems.payments);
  });

  test("names a record page by its section, never by the record", () => {
    expect(adminPageTitleLabel("/admin/animals/a1/edit", "zh", "cat")).toBe(zh.navItems.cat);
    expect(adminPageTitleLabel("/admin/animals/new", "en", "dog")).toBe(en.navItems.dog);
    expect(adminPageTitleLabel("/admin/applications/c1", "zh", "applications")).toBe(
      zh.navItems.applications,
    );
    expect(adminPageTitleLabel("/admin/applications/c1", "en", "applications")).toBe(
      "Applications",
    );
  });

  test("follows the language toggle for the same page", () => {
    const zhTitle = adminDocumentTitle(adminPageTitleLabel("/admin/faq", "zh", "content"), "zh");
    const enTitle = adminDocumentTitle(adminPageTitleLabel("/admin/faq", "en", "content"), "en");
    expect(zhTitle).toBe(`${zh.navItems.faq} · HKSCDA 管理後台`);
    expect(enTitle).toBe("FAQ · HKSCDA admin");
  });

  test("gives every navigation destination its own navigation label", () => {
    for (const item of ADMIN_NAV_ITEMS) {
      const [path] = item.to.split("?");
      for (const language of ["zh", "en"] as const) {
        expect(adminPageTitleLabel(path, language, item.section), item.id).toBe(
          adminCommonCopy[language].navItems[item.id],
        );
      }
    }
  });
});
