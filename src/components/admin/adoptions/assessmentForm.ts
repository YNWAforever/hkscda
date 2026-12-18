export type CaseAssessmentFields = {
  summary: string;
  homeEnvironment: string;
  householdAgreement: string;
  petExperience: string;
  carePlan: string;
  note: string;
};

const STORED_FIELDS = [
  "summary",
  "homeEnvironment",
  "householdAgreement",
  "petExperience",
  "carePlan",
] as const;

export function emptyAssessmentFields(): CaseAssessmentFields {
  return {
    summary: "",
    homeEnvironment: "",
    householdAgreement: "",
    petExperience: "",
    carePlan: "",
    note: "",
  };
}

export function assessmentFieldsFromRecord(
  record: Record<string, unknown> | null | undefined,
): CaseAssessmentFields {
  const fields = emptyAssessmentFields();
  if (!record) return fields;
  for (const key of STORED_FIELDS) {
    const value = record[key];
    if (typeof value === "string") fields[key] = value;
  }
  return fields;
}

export function assessmentPayload(fields: CaseAssessmentFields) {
  return {
    summary: fields.summary.trim(),
    homeEnvironment: fields.homeEnvironment.trim(),
    householdAgreement: fields.householdAgreement.trim(),
    petExperience: fields.petExperience.trim(),
    carePlan: fields.carePlan.trim(),
    note: fields.note.trim(),
  };
}

export function assessmentFormIssue(fields: CaseAssessmentFields): "summary" | "note" | null {
  if (!fields.summary.trim()) return "summary";
  if (!fields.note.trim()) return "note";
  return null;
}
