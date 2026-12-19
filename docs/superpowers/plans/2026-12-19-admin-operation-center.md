# Admin Action Center — Sprint 8B

## Goal

Give administrators and staff one place to review recent bulk-operation outcomes, see partial failures and affected items, retry pending work, and safely undo supported ownership/tag changes.

## Scope

- Add a shared `/admin/operations` page reachable from Today and QuickNav.
- Read recent operations from the existing bulk-operation tables without changing their preview/apply contracts.
- Show per-operation totals for pending, succeeded, skipped, conflict, and failed items.
- Show affected-item details with before/after values and user labels where available.
- Let the actor retry pending items through the existing domain apply endpoints when the preview has not expired.
- Support all-or-nothing undo for:
  - CRM supporter tag additions
  - CRM supporter follow-up owner changes
  - Volunteer reviewer assignments
  - Adoption case owner assignments
- Undo must lock the operation, check a reversal record for idempotency, reject any item changed since application, discard still-pending items when partial work is undone, and write audit rows in the same transaction.
- Keep payment bank matching, content/animal review actions, and other non-reversible actions non-undoable. Show their outcome and a link back to their workspace instead.

## Role boundaries

- `admin`: all eight operation domains.
- `treasurer`: CRM tag and assignment operations plus payment bank matching.
- `staff`: sponsorship follow-up assignment operations.
- Every read and undo remains scoped to operations created by the current actor and rechecks active role eligibility.

## Guardrails

- No changes to volunteer generation settings or policy versions.
- No shift publication, scheduler enablement, or live volunteer sign-up writes.
- Preview verification uses local fixtures for admin, staff, and treasurer sessions; production changes are out of scope for this sprint.
