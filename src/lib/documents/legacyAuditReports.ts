const legacyReportOrigin = "https://hkscda.com";

export const legacyAuditArchiveUrl = `${legacyReportOrigin}/report/audit`;

export const legacyAuditReports = [2019, 2018, 2017].map((year) => ({
  year,
  href: `${legacyReportOrigin}/storage/audit_reports/HKSCDA_Audit_Report_${year}.pdf`,
}));
