import type { TaskKey } from "./taskCardText";
import type { TaskPreview } from "./taskOverview.server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuid(value: string | null) {
  return value && UUID.test(value) ? value : null;
}

/** Only known routes and validated ids can become links; unknown items use the queue link. */
export function taskPreviewHref(key: TaskKey, preview: TaskPreview): string | null {
  const id = uuid(preview.id);
  switch (key) {
    case "adoption_unassigned":
      return id ? `/admin/applications/${encodeURIComponent(id)}?workflow=case` : null;
    case "followup_overdue": {
      const caseId = uuid(preview.caseId);
      return caseId ? `/admin/applications/${encodeURIComponent(caseId)}?workflow=case` : null;
    }
    case "volunteer_pending":
      return id
        ? `/admin/volunteers/registrations/${encodeURIComponent(id)}?return_from=tasks&pending_scope=all&backlog=volunteer`
        : null;
    case "animal_missing_photo":
      return id ? `/admin/animals/${encodeURIComponent(id)}/edit` : null;
    case "content_drafts":
      return id ? `/admin/content/${encodeURIComponent(id)}?status=draft&backlog=draft` : null;
    case "content_expired":
      return id ? `/admin/content/${encodeURIComponent(id)}?quality=expired&backlog=content` : null;
    default:
      return null;
  }
}
