import type { DocumentAsset } from "./types";

export const annualReportErratum = {
  assetId: "3e4ef40e-0625-4d38-86b5-f2a6cf6b4a1b",
  objectPath: "annual-reports/2025-26.pdf",
  checksumSha256: "02556f166cd85dba5619366708fea984a63f97d251dae4e045ed5486d11394e7",
  downloadPath: "/reports/annual-report-2025-26-erratum.pdf",
  sourcePath: "/stories/hkscda-annual-report-2025-26",
  titleZh: "2025–26 年報勘誤",
  titleEn: "2025–26 Annual Report erratum",
  detailZh:
    "PDF 第 3 及第 4 頁的英文統計截止年份誤列為 2025 年。協會自 2007 年成立至 2026 年 3 月 31 日，累計為 7,072 隻動物安排領養，包括 5,192 隻貓及 1,880 隻狗。",
  detailEn:
    "The English text on PDF pages 3 and 4 gives the cutoff year as 2025. The cumulative adoption total from the Association’s founding in 2007 through 31 March 2026 was 7,072 animals: 5,192 cats and 1,880 dogs.",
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
