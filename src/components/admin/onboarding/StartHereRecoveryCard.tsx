import { useNavigate } from "@tanstack/react-router";

import { ONBOARDING_STEPS_BY_ROLE } from "../../../lib/admin/onboarding";
import { Button } from "../../ui/button";
import { useAdminCopy } from "../i18n/copy";
import { LoadFailure } from "../LoadFailure";
import { onboardingCopy } from "./onboardingCopy";
import { useOnboarding, type OnboardingAdmin } from "./useOnboarding";

export function StartHereRecoveryCard({ admin }: { admin: OnboardingAdmin }) {
  const copy = useAdminCopy(onboardingCopy);
  const navigate = useNavigate();
  const onboarding = useOnboarding(admin, Boolean(admin?.status === "active"));
  const query = onboarding.query;

  if (!admin || admin.status !== "active") return null;

  const steps = ONBOARDING_STEPS_BY_ROLE[admin.role];
  const data = query.data?.role === admin.role ? query.data : null;
  const completedCount = data
    ? steps.filter((stepId) => data.completedStepIds.includes(stepId)).length
    : 0;

  async function openGuide() {
    try {
      await onboarding.reopen.mutateAsync();
      await navigate({ to: "/admin/tasks", hash: "admin-start-here" });
    } catch (error) {
      console.error("Opening Start Here failed", error);
    }
  }

  return (
    <section
      aria-labelledby="setup-start-here-heading"
      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            id="setup-start-here-heading"
            className="text-base font-semibold text-[var(--color-panel)]"
          >
            {copy.recovery.heading}
          </h2>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">{copy.recovery.description}</p>
          {data ? (
            <p className="mt-1 text-xs font-medium text-[var(--color-text-muted)]">
              {data.started
                ? copy.recovery.progress(completedCount, steps.length)
                : copy.recovery.notStarted}
            </p>
          ) : null}
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={onboarding.reopen.isPending}
          onClick={() => void openGuide()}
        >
          {onboarding.reopen.isPending ? copy.recovery.opening : copy.recovery.open}
        </Button>
      </div>
      {onboarding.reopen.isError ? (
        <p role="alert" className="mt-2 text-sm text-[var(--color-error)]">
          {copy.recovery.failed}
        </p>
      ) : null}
      {query.isError ? (
        <div className="mt-3">
          <LoadFailure
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        </div>
      ) : null}
    </section>
  );
}
