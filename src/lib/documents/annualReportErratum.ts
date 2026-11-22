import type { DocumentAsset } from "./types";

export const annualReportErratum = {
  assetId: "3e4ef40e-0625-4d38-86b5-f2a6cf6b4a1b",
  objectPath: "annual-reports/2025-26.pdf",
  checksumSha256: "02556f166cd85dba5619366708fea984a63f97d251dae4e045ed5486d11394e7",
  downloadPath: "/reports/annual-report-2025-26-erratum.pdf",
  sourcePath: "/stories/hkscda-annual-report-2025-26",
} as const;

export function hasAnnualReportErratum(
  document: Pick<DocumentAsset, "id" | "objectPath" | "checksumSha256">,
) {
  return (
    document.id === annualReportErratum.assetId &&
    document.objectPath === annualReportErratum.objectPath &&
    document.checksumSha256 === annualReportErratum.checksumSha256
  );
}
