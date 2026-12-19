# Admin Sprint 9A and 9B

## Goal

Make record pages show one obvious next action, and extend QuickNav to find permitted records by safe identifiers without exposing restricted data.

## Sprint 9A

- Add a shared `RecordMoreActions` disclosure for secondary record actions.
- Keep the content editor's Publish action primary and move Refresh and Archive into More actions.
- Give the volunteer registration detail a state-specific next-step summary, one primary status/attendance action, and secondary transitions in More actions.
- Focus the registration result area after a review outcome so keyboard and screen-reader users land on the saved message.
- Move pledge cancellation into More actions while preserving required-reason confirmation.

## Sprint 9B

- Add `GET /api/admin/quick-nav/search?q=…` with a bounded query length and service-role-only reads after active-role authorization.
- Search only role-permitted record families:
  - admin: adoption cases, animals, content, supporters, volunteers
  - staff: adoption cases, animals, content, volunteers
  - treasurer: supporters
- Show record results in a dedicated QuickNav section, with keyboard selection and direct links to the record page.
- Never store record search text or selected record identifiers in QuickNav recent-history storage.

## Guardrails

- No changes to volunteer generation or shift publication.
- Preview tests use fixtures only; no live records are modified.
- Production verification is read-only.
