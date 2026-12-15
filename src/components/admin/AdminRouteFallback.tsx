import { useAdminCopy } from "./i18n/copy";
import { sharedPageCopy } from "./pageCopy/sharedCopy";

export function AdminRouteFallback() {
  const copy = useAdminCopy(sharedPageCopy);
  return (
    <p role="status" aria-busy="true">
      {copy.common.loading}
    </p>
  );
}
