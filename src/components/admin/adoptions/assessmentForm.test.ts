import { expect, test } from "bun:test";

import {
  assessmentFieldsFromRecord,
  assessmentFormIssue,
  assessmentPayload,
  emptyAssessmentFields,
} from "./assessmentForm";

test("loads stored assessment strings and ignores unknown or non-text fields", () => {
  const fields = assessmentFieldsFromRecord({
    summary: "Suitable home",
    homeEnvironment: "Spacious",
    householdAgreement: "Agreed",
    petExperience: "Cats",
    carePlan: "Daily",
    note: "old note is not loaded",
    unexpected: 123,
  });
  expect(fields).toEqual({
    summary: "Suitable home",
    homeEnvironment: "Spacious",
    householdAgreement: "Agreed",
    petExperience: "Cats",
    carePlan: "Daily",
    note: "",
  });
  expect(assessmentFieldsFromRecord({ summary: 5 })).toEqual(emptyAssessmentFields());
});

test("requires a summary and next-step note, then trims the payload", () => {
  expect(assessmentFormIssue(emptyAssessmentFields())).toBe("summary");
  expect(assessmentFormIssue({ ...emptyAssessmentFields(), summary: "  Suitable  " })).toBe("note");
  expect(
    assessmentPayload({
      ...emptyAssessmentFields(),
      summary: "  Suitable  ",
      carePlan: "  Daily care  ",
      note: "  Move to home visit  ",
    }),
  ).toEqual({
    summary: "Suitable",
    homeEnvironment: "",
    householdAgreement: "",
    petExperience: "",
    carePlan: "Daily care",
    note: "Move to home visit",
  });
});
