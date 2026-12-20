import type { AdminRole } from "../../../lib/admin/access";
import { useAdminLanguage } from "../adminI18n";
import { useAdminCopy } from "../i18n/copy";
import { accessCopy } from "./copy";
import { compareRoleAccess, roleAccessPreview } from "./roleAccessModel";

function RoleAccessGroups({ role }: { role: AdminRole }) {
  const { copy: commonCopy } = useAdminLanguage();
  const copy = useAdminCopy(accessCopy);
  const groups = roleAccessPreview(role);
  return (
    <ul
      aria-label={copy.pageAccessLabel}
      className="mt-2 space-y-1.5 text-xs text-[var(--color-text-muted)]"
    >
      {groups.map((group) => (
        <li key={group.groupId}>
          <span className="font-semibold text-[var(--color-panel)]">
            {commonCopy.navGroups[group.groupId]}
          </span>
          {": "}
          {group.itemIds.map((itemId) => commonCopy.navItems[itemId]).join(", ")}
        </li>
      ))}
    </ul>
  );
}

export function RoleAccessPreview({
  role,
  showDescription = true,
}: {
  role: AdminRole;
  showDescription?: boolean;
}) {
  const copy = useAdminCopy(accessCopy);
  return (
    <div data-role-preview={role}>
      {showDescription ? (
        <p className="text-sm text-[var(--color-text-muted)]">{copy.roleDescriptions[role]}</p>
      ) : null}
      <RoleAccessGroups role={role} />
      <p className="mt-2 text-xs text-[var(--color-text-muted)]">{copy.pageAccessIncludesToday}</p>
    </div>
  );
}

export function RoleAccessComparison() {
  const copy = useAdminCopy(accessCopy);
  const roles: AdminRole[] = ["staff", "treasurer", "admin"];
  return (
    <section
      aria-labelledby="access-role-comparison-heading"
      className="rounded-lg border border-[var(--color-border)] bg-white p-4"
    >
      <h2
        id="access-role-comparison-heading"
        className="text-base font-semibold text-[var(--color-panel)]"
      >
        {copy.roleComparisonHeading}
      </h2>
      <p className="mt-1 text-sm text-[var(--color-text-muted)]">
        {copy.roleComparisonDescription}
      </p>
      <details className="mt-3">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
          {copy.roleComparisonSummary}
        </summary>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {roles.map((role) => (
            <article
              key={role}
              className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3"
            >
              <h3 className="text-sm font-semibold text-[var(--color-panel)]">
                {copy.roles[role]}
              </h3>
              <RoleAccessPreview role={role} />
            </article>
          ))}
        </div>
      </details>
    </section>
  );
}

export function RoleAccessChangePreview({
  fromRole,
  toRole,
}: {
  fromRole: AdminRole;
  toRole: AdminRole;
}) {
  const { copy: commonCopy } = useAdminLanguage();
  const copy = useAdminCopy(accessCopy);
  const comparison = compareRoleAccess(fromRole, toRole);
  const labels = (ids: string[]) =>
    ids.map((id) => commonCopy.navItems[id as keyof typeof commonCopy.navItems]).filter(Boolean);
  return (
    <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3 text-sm">
      <p className="font-semibold text-[var(--color-panel)]">{copy.roleAccessChangesHeading}</p>
      {comparison.gained.length === 0 && comparison.lost.length === 0 ? (
        <p className="mt-1 text-[var(--color-text-muted)]">{copy.roleNoAccessChanges}</p>
      ) : (
        <div className="mt-2 space-y-1">
          {comparison.gained.length > 0 ? (
            <p>
              <span className="font-semibold text-[var(--color-panel)]">
                {copy.roleGainedLabel}:
              </span>{" "}
              {labels(comparison.gained).join(copy.listSeparator)}
            </p>
          ) : null}
          {comparison.lost.length > 0 ? (
            <p>
              <span className="font-semibold text-[var(--color-panel)]">{copy.roleLostLabel}:</span>{" "}
              {labels(comparison.lost).join(copy.listSeparator)}
            </p>
          ) : null}
        </div>
      )}
      <details className="mt-3">
        <summary className="inline-flex min-h-11 cursor-pointer items-center text-xs font-semibold text-[var(--color-primary)]">
          {copy.previewRolePages}: {copy.roles[toRole]}
        </summary>
        <div className="mt-2">
          <RoleAccessPreview role={toRole} showDescription={false} />
        </div>
      </details>
    </div>
  );
}
