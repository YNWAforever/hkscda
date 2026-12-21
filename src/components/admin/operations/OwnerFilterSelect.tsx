import type { CoverageOwner } from "../../../lib/operations/teamCoverage.server";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";

export function OwnerFilterSelect({
  label,
  value,
  onChange,
  owners,
  allLabel,
  unassignedLabel,
  includeUnassigned = false,
  emptyOption,
  fallbackLabel,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  owners: readonly CoverageOwner[];
  allLabel: string;
  unassignedLabel?: string;
  includeUnassigned?: boolean;
  emptyOption?: { value: string; label: string };
  fallbackLabel: string;
  className?: string;
}) {
  const firstValue = emptyOption?.value ?? "all";
  const firstLabel = emptyOption?.label ?? allLabel;
  const knownValues = new Set([
    firstValue,
    ...(includeUnassigned && unassignedLabel ? ["unassigned"] : []),
    ...owners.map((owner) => owner.ownerId),
  ]);
  const showFallback = value !== "" && !knownValues.has(value);
  return (
    <Select value={value || firstValue} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={firstValue}>{firstLabel}</SelectItem>
        {includeUnassigned && unassignedLabel ? (
          <SelectItem value="unassigned">{unassignedLabel}</SelectItem>
        ) : null}
        {owners.map((owner) => (
          <SelectItem key={owner.ownerId} value={owner.ownerId}>
            {owner.email || fallbackLabel}
          </SelectItem>
        ))}
        {showFallback ? <SelectItem value={value}>{fallbackLabel}</SelectItem> : null}
      </SelectContent>
    </Select>
  );
}
