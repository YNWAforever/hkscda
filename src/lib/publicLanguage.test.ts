import { describe, expect, test } from "bun:test";

import { publicDocumentLanguageTag, setPublicDocumentLanguage } from "./publicLanguage";

describe("public document language", () => {
  test("maps each public language to the lang attribute the site already uses", () => {
    expect(publicDocumentLanguageTag("zh-HK")).toBe("zh-Hant");
    expect(publicDocumentLanguageTag("en")).toBe("en");
  });

  test("sets the language and restores the previous value", () => {
    const root = { lang: "zh-Hant" };
    const restore = setPublicDocumentLanguage(root, "en");
    expect(root.lang).toBe("en");
    restore();
    expect(root.lang).toBe("zh-Hant");
  });

  test("switching back before restoring still restores the original value", () => {
    const root = { lang: "zh-Hant" };
    const restoreEnglish = setPublicDocumentLanguage(root, "en");
    const restoreChinese = setPublicDocumentLanguage(root, "zh-HK");
    expect(root.lang).toBe("zh-Hant");
    restoreChinese();
    expect(root.lang).toBe("en");
    restoreEnglish();
    expect(root.lang).toBe("zh-Hant");
  });
});
