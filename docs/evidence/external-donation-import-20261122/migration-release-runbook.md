# External donation import — migration release packet

Migration: `supabase/migrations/20261122210000_external_donation_import.sql`
Feature: `finance-external-donation-import`
Application commit merged to `main`: `e3f99b50` (PR #255)
Packet prepared: 2026-11-22

**Status: the application is deployed; the production database migration has NOT been
applied.** Until it is, `POST /api/admin/donations/imports/preview` and its siblings answer
`503 Import unavailable` from the handler guard, because the tables and functions they use
do not exist yet. Nothing else on the site depends on this migration.

## What the migration changes

| Object | Change | Reversible by |
| --- | --- | --- |
| `public.donation_method_check` | dropped and re-added with `give_asia` appended | roll-forward only: the old definition is in `20260720100000_cod_alipayhk_payment_support.sql` |
| `public.payment_provider_check` | dropped and re-added with `give_asia`, `alipayhk` appended | same |
| `public.donation_import_batch` | new table, RLS on, `service_role` gets SELECT/INSERT/UPDATE | `drop table` |
| `public.donation_import_row` | new table, RLS on, `service_role` gets SELECT/INSERT/UPDATE | `drop table` |
| `public.record_imported_donation_with_audit(uuid, uuid)` | new `security definer` function, `search_path = ''`, EXECUTE only to `service_role` | `drop function` |
| `public.mark_donation_import_row(uuid, uuid, text, text)` | new function with the same hardening | `drop function` |
| 3 indexes on `donation_import_row` | new | dropped with the table |

Notes that matter to the DB owner:

- Both constraint swaps only widen the accepted value list. No existing row violates them,
  so the `ALTER TABLE ... DROP CONSTRAINT` / `ADD CONSTRAINT` pair validates the table once.
  `donation` and `payment` are small enough for that validation to run in milliseconds; the
  rehearsal below measured the whole file at well under a second.
- No backfill, no data update, no destructive statement, no trigger.
- Both functions pin `search_path = ''` and schema-qualify every reference, matching
  `20260719120000_document_admin_mutation_hardening.sql`. `supabaseMigrations.test.ts`
  enforces RLS, `search_path` and grants, and it passes on this file (`bun test
  src/lib/supabaseMigrations.test.ts`: 73 tests, 0 failures together with the manifest test).
- `record_imported_donation_with_audit` writes the `donation.import` audit row inside the
  same transaction as the donation and payment, so the app never has to write a second one.

## What was rehearsed, and where

Two isolated environments, both loopback only; no production connection was made at any
point.

1. **Empty stand-in schema** (`postgres:17-alpine`, container `hkscda-import-check-1`).
   A stand-in script created `auth.users`, `admin_user`, `supporter`, `supporter_role`,
   `donation`, `payment`, `receipt`, `audit_log` and the two old check constraints, then the
   migration was applied with `psql -v ON_ERROR_STOP=1`. Result: exit 0.
2. **Behaviour checks on that schema** (`pg-rpc-check.sql`): import creates supporter,
   donation, payment and exactly one audit row; a replay returns `replayed: true` with no
   second donation or audit row; a row without an email is refused
   (`import_row_missing_email`); an unconfirmed actor is refused (`import_admin_required`);
   a duplicate `(provider, provider_ref)` raises `import_duplicate_payment` and leaves no
   orphan donation; an imported row cannot be marked failed; the widened constraint accepts
   `give_asia` and still rejects an unknown method. Result: `all import checks passed`.
3. **Real exports end to end** (container `hkscda-import-demo-1`, since removed): the Give
   Asia `.xls` (61 rows) and the Alipay `.csv` (67 rows, batch rate 7.8) were parsed by the
   shipped code, inserted as batches and rows, and imported through the RPC. 128 donations,
   HK$12,241.00 + HK$89,723.40, 128 supporters, 128 `donation.import` audit rows, both
   batches `imported 61/61` and `67/67`, zero duplicate provider references. Replaying one
   row left the donation and audit counts unchanged; a second batch for the same file sha256
   was rejected by the unique constraint. The generated SQL (which contained donor rows) and
   both containers were deleted afterwards.

Both containers were unreachable from production and are gone. Details:
`rehearsal-results.md`.

## What was not rehearsed

- No full-history replay on a real Supabase stack (`bunx supabase start`), so the migration
  has not been executed on top of the complete production catalog. The migration only
  touches objects that already exist in that catalog and adds new ones, but this is the gap
  a DB owner should close if the runbook requires a full-history baseline.
- No production `pg_catalog` capture was taken (no credentials in this session).
- No backup was taken (production database not touched).

## Current production state (checked 2026-11-23)

The API was probed with the public anon key taken from the deployed bundle:

```
GET /rest/v1/donation_import_batch?select=id&limit=1  -> 404 PGRST205
GET /rest/v1/donation_import_row?select=id&limit=1    -> 404 PGRST205
GET /rest/v1/donation?select=id&limit=1               -> 401 42501 (table exists, anon denied)
```

So the two import tables really are absent, and the admin panel answers the generic
"處理失敗，請稍後再試。" because the preview request fails with 503 before parsing the file.
After the migration is applied the same probe must answer `200 []` for both tables.

## Apply procedure

The project runbook (`docs/evidence/audit-remediation-20260927/migration-runbook.md`)
requires a DB owner approval, a verified backup and before/after catalog capture. The steps
below follow it.

```sh
# 1. Backup and record the pre-change catalog (read only).
psql "$PRODUCTION_DATABASE_URL" -f docs/evidence/external-donation-import-20261122/catalog-probe.sql \
  > before.log

# 2. Apply the single reviewed file with a lock timeout.
PGOPTIONS='--lock_timeout=5s' psql "$PRODUCTION_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f supabase/migrations/20261122210000_external_donation_import.sql

# 3. Re-run the probe and compare.
psql "$PRODUCTION_DATABASE_URL" -f docs/evidence/external-donation-import-20261122/catalog-probe.sql \
  > after.log

# 4. Confirm the app-facing contract from the release manifest.
CHECK_RELEASE_SCHEMA_DATABASE_URL="$PRODUCTION_DATABASE_URL" bun scripts/check-release-schema.ts
```

`supabase db push --project-ref iihqjzilgawhfdhdevam` is equivalent if the CLI is linked to
that project; the file is the only pending migration for this feature.

For the SQL editor, wrap the file in `begin;`/`commit;` and end with
`notify pgrst, 'reload schema';` so a failed statement cannot leave half the objects behind.
The file already ends with that notify.

## Verification after applying

1. `bun scripts/check-release-schema.ts` exits 0 with the four new
   `finance-external-donation-import` requirements satisfied.
2. `select * from pg_proc where proname in
   ('record_imported_donation_with_audit','mark_donation_import_row')` shows
   `prosecdef = true` and `proconfig = {search_path=""}`.
3. As a treasurer in the admin UI, preview the Give Asia sample: all 61 rows `可以匯入`,
   total HK$12,241.00. Import, then issue one receipt and open the PDF: it must show
   `Date of Donation` and `Donation Purposes`.
4. `GET /api/admin/donations/imports` with a treasurer token returns
   `{ batches: [...] }` instead of `503 Import unavailable`.

## Rollback boundary

The feature is additive and unused until someone imports: leaving the tables in place is
harmless. If the migration must be undone, drop the two functions, then the two tables, then
restore the two constraint definitions from
`20260720100000_cod_alipayhk_payment_support.sql`. Deleting the tables deletes the audit
trail of imported donations, so prefer rolling forward; `audit_log` rows already written by
the RPC are independent of the tables and stay.
