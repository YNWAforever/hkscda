import { describe, expect, test } from "bun:test";
import { escapeLikePattern, quotedContainsOperand } from "./postgrestLike";

// PostgREST's quoted-value parser: a backslash escapes the next character and is dropped.
function postgrestUnquote(operand: string): string {
  expect(operand.startsWith('"') && operand.endsWith('"')).toBe(true);
  let out = "";
  const body = operand.slice(1, -1);
  for (let i = 0; i < body.length; i += 1) {
    if (body[i] === "\\") i += 1;
    else expect(body[i]).not.toBe('"');
    out += body[i];
  }
  return out;
}

// Postgres ILIKE with the default `\` escape, for checking what a pattern really matches.
function likeToRegExp(pattern: string): RegExp {
  let source = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i];
    if (char === "\\") {
      i += 1;
      source += (pattern[i] ?? "").replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
    } else if (char === "%") source += "[\\s\\S]*";
    else if (char === "_") source += "[\\s\\S]";
    else source += char.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  }
  return new RegExp(`^${source}$`, "i");
}

const matches = (term: string, value: string) =>
  likeToRegExp(postgrestUnquote(quotedContainsOperand(term))).test(value);

describe("quotedContainsOperand", () => {
  test("reaches Postgres as a contains pattern with literal wildcards", () => {
    expect(postgrestUnquote(quotedContainsOperand("50%_off"))).toBe("%50\\%\\_off%");
  });

  test("a % or _ in the term matches only itself", () => {
    expect(matches("50%", "save 50% now")).toBe(true);
    expect(matches("50%", "500 dollars")).toBe(false);
    expect(matches("a_b", "a_b")).toBe(true);
    expect(matches("a_b", "axb")).toBe(false);
  });

  test("a backslash or double quote in the term matches itself", () => {
    expect(matches("a\\b", "x a\\b y")).toBe(true);
    expect(matches("a\\b", "ab")).toBe(false);
    expect(matches('say "hi"', 'they say "hi"')).toBe(true);
  });

  test(".or() grammar characters stay inside the quoted operand", () => {
    expect(matches("Lee, Chan (HK).", "Mr Lee, Chan (HK). x")).toBe(true);
  });
});

describe("escapeLikePattern", () => {
  test("escapes LIKE wildcards and the escape character", () => {
    expect(escapeLikePattern("a\\b%c_d")).toBe("a\\\\b\\%c\\_d");
  });
});
