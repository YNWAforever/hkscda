import { isHttpsUrl } from "../../../lib/knowledge/url";

/** Why the editable knowledge composer cannot save its destination yet. */
export type KnowledgeDestinationIssue =
  | "external_url_required"
  | "external_url_invalid"
  | "document_required";

/** The destination the editable knowledge composer is holding. */
export type KnowledgeDraftDestination = {
  destinationMode: "external" | "document";
  externalUrl: string;
  documentAssetId: string;
};

/**
 * What stops the draft's destination from being saved, or null when it is complete.
 *
 * The Save button stays enabled so pressing it can tell staff which field is missing; the editor
 * displays this issue next to that field instead of forwarding the request to the API.
 */
export function knowledgeDestinationIssue(
  draft: KnowledgeDraftDestination,
): KnowledgeDestinationIssue | null {
  if (draft.destinationMode === "document") {
    return draft.documentAssetId.trim() ? null : "document_required";
  }
  const url = draft.externalUrl.trim();
  if (!url) return "external_url_required";
  return isHttpsUrl(url) ? null : "external_url_invalid";
}
