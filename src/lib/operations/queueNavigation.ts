const queueSearchKeys = new Map([
  ["/admin/applications", "adoption-cases"],
  ["/admin/volunteers/tasks", "volunteer-tasks"],
  ["/admin/content", "admin-content"],
]);

export function clearDashboardQueueSearch(destination: string) {
  const url = new URL(destination, window.location.origin);
  if (url.origin !== window.location.origin || url.searchParams.has("quality")) return;
  const key = queueSearchKeys.get(url.pathname);
  if (!key) return;
  try {
    window.sessionStorage.removeItem(`hkscda.admin.list.query.${key}`);
  } catch {
    return;
  }
}
