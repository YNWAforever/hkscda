import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { adminIdentityQueryOptions } from "../../../lib/admin/identity";
import {
  clearBacklogSkips,
  readBacklogSkipped,
  rememberBacklogProgress,
} from "../../../lib/operations/backlogProgress";
import { MediaRepairQueue } from "../MediaRepairQueue";
import { backlogCopy } from "../content/backlogCopy";
import { useAdminCopy } from "../i18n/copy";
import { LoadFailure } from "../LoadFailure";

export function MediaRepairFocus() {
  const focusCopy = useAdminCopy(backlogCopy).media;
  const identity = useQuery(adminIdentityQueryOptions());
  const actorId = identity.data?.admin.authUserId ?? "";
  const [skipped, setSkipped] = useState<string[]>([]);
  useEffect(() => {
    setSkipped(actorId ? readBacklogSkipped("media-failed", actorId) : []);
  }, [actorId]);

  if (identity.isLoading) return <p role="status">{focusCopy.loading}</p>;
  if (identity.error) {
    return <LoadFailure error={identity.error} onRetry={() => void identity.refetch()} />;
  }
  if (identity.data?.admin.role !== "admin") {
    return (
      <section className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
        <a href="/admin/tasks" className="inline-flex min-h-11 items-center underline">
          {focusCopy.dashboard}
        </a>
        <h1 className="text-2xl font-bold">{focusCopy.title}</h1>
        <p role="alert">{focusCopy.roleUnavailable}</p>
      </section>
    );
  }

  function skipCurrent(key: string) {
    const next = [...skipped, key].slice(-100);
    setSkipped(next);
    rememberBacklogProgress("media-failed", { actorId, skipped: next });
  }

  function restart() {
    setSkipped([]);
    clearBacklogSkips("media-failed", { actorId });
  }

  return (
    <MediaRepairQueue
      focus={{
        skipped,
        onSkip: skipCurrent,
        onRestart: restart,
        onRetried: () => rememberBacklogProgress("media-failed", { actorId, skipped }),
      }}
    />
  );
}
