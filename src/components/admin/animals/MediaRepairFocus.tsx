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
import { FocusShell, FocusStateMessage } from "../FocusShell";
import { useAdminCopy } from "../i18n/copy";
import { LoadFailure } from "../LoadFailure";

export function MediaRepairFocus() {
  const focusCopy = useAdminCopy(backlogCopy).media;
  const identity = useQuery(adminIdentityQueryOptions());
  const actorId = identity.data?.admin.authUserId ?? "";
  const [skipped, setSkipped] = useState<string[]>([]);
  useEffect(() => {
    if (!actorId) {
      setSkipped([]);
      return;
    }
    const stored = readBacklogSkipped("media-failed", actorId);
    setSkipped(stored);
    rememberBacklogProgress("media-failed", { actorId, skipped: stored });
  }, [actorId]);

  if (identity.isLoading) return <p role="status">{focusCopy.loading}</p>;
  if (identity.error) {
    return <LoadFailure error={identity.error} onRetry={() => void identity.refetch()} />;
  }
  if (identity.data?.admin.role !== "admin") {
    return (
      <FocusShell backLabel={focusCopy.dashboard} title={focusCopy.title}>
        <FocusStateMessage kind="unavailable">{focusCopy.roleUnavailable}</FocusStateMessage>
      </FocusShell>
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
