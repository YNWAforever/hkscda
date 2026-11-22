import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Static rendering never runs effects, so collect them and run them by hand. Bun has no
// DOM here, so `document` is a small stand-in for the one property the hook touches.
type Effect = () => void | (() => void);
type Globals = { document?: unknown };
const globals = globalThis as unknown as Globals;
let effects: Effect[] = [];
let html: { lang: string };

mock.module("react", () => ({
  ...React,
  useEffect: (effect: Effect) => {
    effects.push(effect);
  },
}));

const { useDocumentLanguage } = await import("./useDocumentLanguage");

function mount(language: "zh-HK" | "en") {
  effects = [];
  function Page() {
    useDocumentLanguage(language);
    return <p>page</p>;
  }
  renderToStaticMarkup(<Page />);
  const cleanups = effects.map((effect) => effect());
  return () => cleanups.forEach((cleanup) => (typeof cleanup === "function" ? cleanup() : null));
}

beforeEach(() => {
  html = { lang: "zh-Hant" };
  globals.document = { documentElement: html };
});

afterEach(() => {
  delete globals.document;
});

describe("useDocumentLanguage", () => {
  test("sets <html lang> to en for the English journey and restores it on unmount", () => {
    const unmount = mount("en");
    expect(html.lang).toBe("en");
    unmount();
    expect(html.lang).toBe("zh-Hant");
  });

  test("keeps the site's zh-Hant tag for Chinese pages", () => {
    const unmount = mount("zh-HK");
    expect(html.lang).toBe("zh-Hant");
    unmount();
    expect(html.lang).toBe("zh-Hant");
  });
});
