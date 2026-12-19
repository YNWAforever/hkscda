import { describe, expect, test } from "bun:test";

import { allowedQuickNavRecordKinds } from "./quickNavRecords";

describe("QuickNav record search role scope", () => {
  test("admin can search every supported record family", () => {
    expect(allowedQuickNavRecordKinds("admin")).toEqual([
      "adoption_case",
      "animal",
      "content",
      "supporter",
      "volunteer",
    ]);
  });

  test("staff searches operations records but not supporters", () => {
    expect(allowedQuickNavRecordKinds("staff")).toEqual([
      "adoption_case",
      "animal",
      "content",
      "volunteer",
    ]);
  });

  test("treasurer searches only supporter records", () => {
    expect(allowedQuickNavRecordKinds("treasurer")).toEqual(["supporter"]);
  });
});
