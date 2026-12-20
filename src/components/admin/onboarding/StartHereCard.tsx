import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Compass } from "lucide-react";
import { useContext, useEffect, useRef } from "react";

import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  ONBOARDING_STEPS_BY_ROLE,
  ONBOARDING_STEP_HREF,
  shouldShowOnboarding,
} from "../../../lib/admin/onboarding";
import { clearDashboardQueueSearch } from "../../../lib/operations/queueNavigation";
import { cn } from "../../../lib/utils";
import { AdminQuickNavContext } from "../adminQuickNavContext";
import { useAdminCopy } from "../i18n/copy";
import { LoadFailure } from "../LoadFailure";
import { Button } from "../../ui/button";
import { onboardingCopy } from "./onboardingCopy";
import { useOnboarding } from "./useOnboarding";

export function StartHereCard() {
  const copy = useAdminCopy(onboardingCopy);
  const identity = useQuery(adminIdentityQueryOptions());
  const admin = identity.data?.admin;
  const quickNav = useContext(AdminQuickNavContext);
  const sectionRef = useRef<HTMLElement>(null);
  const onboarding = useOnboarding(admin, Boolean(admin?.status === "active"));
  const query = onboarding.query;
  const response = query.data;
  const responseMatchesRole = Boolean(
    admin &&
    response &&
    response.role === admin.role &&
    Array.isArray(response.completedStepIds) &&
    shouldShowOnboarding(response),
  );
  const hashTarget = typeof window !== "undefined" && window.location.hash === "#admin-start-here";

  useEffect(() => {
    if (!hashTarget || !responseMatchesRole) return;
    sectionRef.current?.scrollIntoView?.({ block: "start" });
    sectionRef.current?.focus({ preventScroll: true });
  }, [hashTarget, responseMatchesRole]);

  if (identity.isPending || !admin || admin.status !== "active") return null;
  if (query.isLoading) return null;
  if (query.isError) {
    return (
      <section
        id="admin-start-here"
        aria-labelledby="admin-start-here-title"
        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
      >
        <h2 id="admin-start-here-title" className="text-lg font-semibold text-[var(--color-panel)]">
          {copy.heading(copy.roles[admin.role])}
        </h2>
        <div className="mt-2">
          <LoadFailure
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        </div>
      </section>
    );
  }

  if (
    !response ||
    response.role !== admin.role ||
    !Array.isArray(response.completedStepIds) ||
    !shouldShowOnboarding(response)
  ) {
    return null;
  }

  const steps = ONBOARDING_STEPS_BY_ROLE[admin.role];
  const completed = new Set(response.completedStepIds);
  const completedCount = steps.filter((stepId) => completed.has(stepId)).length;
  const nextStepId = steps.find((stepId) => !completed.has(stepId)) ?? null;
  const nextStep = nextStepId ? copy.steps[nextStepId] : null;
  const nextHref = nextStepId ? ONBOARDING_STEP_HREF[nextStepId] : null;

  return (
    <section
      ref={sectionRef}
      id="admin-start-here"
      tabIndex={-1}
      aria-labelledby="admin-start-here-title"
      className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 shrink-0 text-[var(--color-primary)]" aria-hidden />
            <h2
              id="admin-start-here-title"
              className="text-lg font-semibold text-[var(--color-panel)]"
            >
              {copy.heading(copy.roles[admin.role])}
            </h2>
          </div>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            {copy.descriptions[admin.role]}
          </p>
          <p className="mt-1 text-xs font-medium text-[var(--color-text-muted)]">
            {copy.progress(completedCount, steps.length)}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={onboarding.dismiss.isPending}
          onClick={() => onboarding.dismiss.mutate()}
        >
          {onboarding.dismiss.isPending ? copy.dismissing : copy.dismiss}
        </Button>
      </div>

      {onboarding.dismiss.isError || onboarding.complete.isError ? (
        <p role="alert" className="mt-2 text-sm text-[var(--color-error)]">
          {copy.actionFailed}
        </p>
      ) : null}

      {nextStep && nextStepId ? (
        <div className="mt-4 rounded-md border border-[var(--color-border)] bg-[var(--color-surface-2)] p-3">
          <p className="text-xs font-bold uppercase tracking-wide text-[var(--color-primary)]">
            {copy.nextStepLabel}
          </p>
          <p className="mt-1 font-semibold text-[var(--color-panel)]">{nextStep.label}</p>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">{nextStep.guidance}</p>
          <div className="mt-3">
            {nextStepId === "quick_nav" ? (
              <div className="flex flex-wrap items-center gap-2">
                {quickNav ? (
                  <Button type="button" size="sm" onClick={quickNav.open}>
                    {copy.tryQuickNav}
                  </Button>
                ) : null}
                <span className="text-xs text-[var(--color-text-muted)]">{nextStep.guidance}</span>
              </div>
            ) : nextHref ? (
              <a
                href={nextHref}
                onClick={() => clearDashboardQueueSearch(nextHref)}
                className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--color-primary)] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
              >
                {copy.openStep}
              </a>
            ) : null}
          </div>
        </div>
      ) : (
        <div role="status" className="mt-4 rounded-md bg-[var(--color-surface-2)] p-3">
          <p className="font-semibold text-[var(--color-panel)]">{copy.allDoneTitle}</p>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">{copy.allDoneDetail}</p>
        </div>
      )}

      <details className="mt-3 text-sm">
        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
          {copy.showAllSteps}
        </summary>
        <ol className="mt-2 space-y-2">
          {steps.map((stepId, index) => {
            const step = copy.steps[stepId];
            const isDone = completed.has(stepId);
            const href = ONBOARDING_STEP_HREF[stepId];
            return (
              <li
                key={stepId}
                className={cn(
                  "flex flex-wrap items-start gap-2 rounded-md border border-[var(--color-border)] p-2",
                  isDone && "bg-[var(--color-surface-2)]",
                )}
              >
                <span
                  aria-hidden
                  className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center text-xs font-bold text-[var(--color-primary)]"
                >
                  {isDone ? <CheckCircle2 className="h-4 w-4" /> : index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-[var(--color-panel)]">
                    {step.label}
                    {isDone ? <span className="sr-only"> — {copy.completedStep}</span> : null}
                  </p>
                  <p className="text-xs text-[var(--color-text-muted)]">{step.guidance}</p>
                </div>
                {!isDone && href ? (
                  <a
                    href={href}
                    onClick={() => clearDashboardQueueSearch(href)}
                    className="inline-flex min-h-11 items-center text-xs font-semibold text-[var(--color-primary)] underline underline-offset-4"
                  >
                    {copy.openStep}
                  </a>
                ) : null}
              </li>
            );
          })}
        </ol>
      </details>
    </section>
  );
}
