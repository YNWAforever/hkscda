/**
 * Where each publish check's fix lives in the editor (audit #10). The server names the failing
 * field with an English message; the panel writes a localized instruction and links to the place
 * staff have to change.
 */
export const PUBLISH_ISSUE_ANCHORS = {
  title: "#content-panel-basic",
  slug: "#content-panel-basic",
  summary: "#content-panel-basic",
  coverMediaId: "#content-panel-media",
  storyProfile: "#content-panel-storyWall",
  animalType: "#content-panel-storyWall",
  publicStatus: "#content-panel-storyWall",
  rescueRegion: "#content-panel-storyWall",
  publicMapLabel: "#content-panel-storyWall",
  publicLat: "#content-panel-storyWall",
  publicLng: "#content-panel-storyWall",
} as const;

export type PublishIssueField = keyof typeof PUBLISH_ISSUE_ANCHORS;

export function isKnownPublishIssueField(field: string): field is PublishIssueField {
  return Object.hasOwn(PUBLISH_ISSUE_ANCHORS, field);
}

/** The in-page target for a check's field, or undefined for a field this editor does not know. */
export function publishIssueAnchor(field: string): string | undefined {
  return isKnownPublishIssueField(field) ? PUBLISH_ISSUE_ANCHORS[field] : undefined;
}
