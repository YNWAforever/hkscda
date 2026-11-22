# Approval checklist — external donation import migration

Migration: `20261122210000_external_donation_import.sql`
Packet: `docs/evidence/external-donation-import-20261122/`

Tick each line before applying to project `iihqjzilgawhfdhdevam`.

## Reviewed

- [ ] Read the migration file end to end (109 lines of DDL, no backfill, no destructive
      statement, no trigger).
- [ ] Confirmed the two constraint swaps only widen the accepted values and match the
      definitions in `20260720100000_cod_alipayhk_payment_support.sql` plus `give_asia` /
      `alipayhk`.
- [ ] Confirmed both functions are `security definer`, pin `search_path = ''`, and grant
      EXECUTE only to `service_role`.
- [ ] Confirmed both tables enable RLS and grant only `service_role`.
- [ ] Confirmed `releaseManifest.ts` lists the two tables and two functions under
      `finance-external-donation-import`.

## Rehearsed

- [ ] Applied on an empty stand-in schema (`rehearsal-results.md` §1).
- [ ] Ran the behaviour checks (`rehearsal-results.md` §2, 13 assertions).
- [ ] Imported the two real exports and reproduced the aggregates in
      `rehearsal-results.md` §3 (128 donations, 128 audit rows).
- [ ] Decided whether a full migration-history replay on a Supabase stack is required for
      this file; it was **not** performed.

## Before applying to production

- [ ] DB owner approval recorded in the release ticket.
- [ ] Verified backup taken and restore path confirmed.
- [ ] Pre-change catalog captured: `catalog-probe.sql` → `before.log`.
- [ ] Maintenance window / lock timeout agreed (`PGOPTIONS='--lock_timeout=5s'`).

## After applying

- [ ] Post-change catalog captured → `after.log`, diffed against `before.log`.
- [ ] `CHECK_RELEASE_SCHEMA_DATABASE_URL=... bun scripts/check-release-schema.ts` exits 0
      and reports the four `finance-external-donation-import` requirements satisfied.
- [ ] As a treasurer: preview the Give Asia export (61 rows, HK$12,241.00), import,
      issue one receipt, open the PDF and confirm it shows `Date of Donation` and
      `Donation Purposes`.
- [ ] `GET /api/admin/donations/imports` with a treasurer token returns batches, not
      `503 Import unavailable`.
- [ ] Migration ledger row recorded.

## Rollback

- [ ] Agreed that rollback means dropping the two functions and two tables and restoring
      the two constraint definitions, and that dropping the tables also drops the import
      ledger while `audit_log` rows already written stay.
