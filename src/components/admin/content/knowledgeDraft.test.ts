import { describe, expect, test } from "bun:test";

import { isHttpsUrl } from "../../../lib/knowledge/url";
import { knowledgeDestinationIssue } from "./knowledgeDraft";

const external = (externalUrl: string) => ({
  destinationMode: "external" as const,
  externalUrl,
  documentAssetId: "",
});
const documentMode = (documentAssetId: string) => ({
  destinationMode: "document" as const,
  externalUrl: "",
  documentAssetId,
});

describe("knowledgeDestinationIssue", () => {
  test("names a missing or malformed external link instead of letting it reach the API", () => {
    expect(knowledgeDestinationIssue(external(""))).toBe("external_url_required");
    expect(knowledgeDestinationIssue(external("   "))).toBe("external_url_required");
    expect(knowledgeDestinationIssue(external("example.test/guide"))).toBe("external_url_invalid");
    expect(knowledgeDestinationIssue(external("http://example.test/guide"))).toBe(
      "external_url_invalid",
    );
    expect(knowledgeDestinationIssue(external("https://"))).toBe("external_url_invalid");
  });

  test("accepts an HTTPS link, trimming the staff member's spacing", () => {
    expect(knowledgeDestinationIssue(external("https://example.test/guide"))).toBeNull();
    expect(knowledgeDestinationIssue(external("  https://example.test/guide  "))).toBeNull();
  });

  test("requires a published PDF in document mode", () => {
    expect(knowledgeDestinationIssue(documentMode(""))).toBe("document_required");
    expect(
      knowledgeDestinationIssue(documentMode("11111111-2222-4333-8444-555555555555")),
    ).toBeNull();
  });

  test("matches the shared server URL rule", () => {
    expect(isHttpsUrl("https://example.test/guide")).toBe(true);
    expect(isHttpsUrl("")).toBe(false);
    expect(isHttpsUrl("not-a-url")).toBe(false);
    expect(isHttpsUrl("http://example.test")).toBe(false);
  });
});
