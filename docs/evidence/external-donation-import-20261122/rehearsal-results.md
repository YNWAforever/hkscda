# Rehearsal results — external donation import migration

Captured 2026-11-22 while preparing the release packet. Both environments were loopback
only, in disposable Docker containers, with no production credentials or connections. The
containers and every generated file containing donor rows were deleted afterwards; only the
aggregates below remain.

## 1. Empty stand-in schema

Environment: `postgres:17-alpine`, container `hkscda-import-check-1`, stand-in script that
creates `auth.users`, `admin_user`, `supporter`, `supporter_role`, `donation`, `payment`,
`receipt`, `audit_log`, the old `donation_method_check` / `payment_provider_check`
definitions and the Supabase roles `anon`, `authenticated`, `service_role`.

| Step | Command | Exit |
| --- | --- | --- |
| stand-in schema | `psql -v ON_ERROR_STOP=1 -f standin.sql` | 0 |
| migration | `psql -v ON_ERROR_STOP=1 -f 20261122210000_external_donation_import.sql` | 0 |

The first attempt failed on `role "anon" does not exist`, which is a property of plain
Postgres, not of the migration; adding the Supabase roles fixed it.

## 2. Behaviour checks (`pg-rpc-check.sql`)

Result line: `all import checks passed`. What was asserted:

1. First import returns `replayed: false` and creates a donation with the export's amount,
   `method = 'give_asia'`, `status = 'succeeded'`, `receipt_requested = true`,
   `custom_purpose = 'General Donation'`, and `created_at` equal to the export timestamp.
2. The payment row carries `provider = 'give_asia'`, `provider_ref = 'recur/3394937/BHYI0'`
   and `received_at` equal to the export timestamp.
3. The supporter is created with the export email, `source = 'import:give_asia'` and a
   `donor` role.
4. Exactly one `donation.import` audit row exists for that donation.
5. A replay returns `replayed: true`, does not create a second donation and does not write a
   second audit row.
6. A row without a provider reference still imports and reuses the existing supporter by
   email.
7. An Alipay batch stores `provider = 'alipayhk'`.
8. Batch counters and status advance (`imported_count`, `status = 'imported'`).
9. A row without an email is refused with `import_row_missing_email`.
10. An unconfirmed actor is refused with `import_admin_required`.
11. An imported row cannot be marked failed (`import_row_already_imported`); a pending row
    can be marked with an error code.
12. A duplicate provider reference raises `import_duplicate_payment` and leaves **no**
    donation behind (the function body rolls back as one transaction).
13. The widened constraint accepts `give_asia` and still rejects `bogus`.

## 3. Real exports end to end

Environment: `postgres:17-alpine`, container `hkscda-import-demo-1`, same stand-in schema
plus the migration. The two real exports were parsed by the shipped parser/preview code and
imported through `record_imported_donation_with_audit`.

| Metric | Value |
| --- | --- |
| Give Asia donations | 61 |
| Give Asia total | HK$12,241.00 |
| Alipay donations (rate 7.8) | 67 |
| Alipay total | HK$89,723.40 |
| Total donations | 128 |
| Supporter rows | 128 |
| `donor` roles | 128 |
| `donation.import` audit rows | 128 |
| Batch 1 | `imported 61/61` |
| Batch 2 | `imported 67/67` |
| Duplicate `(provider, provider_ref)` pairs | 0 |

Replaying one imported row returned `{"replayed": true, ...}` and left the donation count
and audit count at 128. Inserting a second batch with the same `file_sha256` failed on
`donation_import_batch_file_sha256_key`, which the API maps to `409 duplicate_file`.

## 4. Static checks on the file

| Check | Result |
| --- | --- |
| `bun test src/lib/supabaseMigrations.test.ts` | 73 tests (with the manifest test), 0 failures |
| `bun test src/lib/operations/releaseManifest.test.ts` | guard updated to 30 tables and the two new RPCs, 0 failures |
| `bunx tsc --noEmit` | 0 |
| `bun run lint` | 0 errors |
| CI `rls-matrix` job on PR #255 | success |

### Release schema check against a migrated catalog

A third disposable container (`hkscda-import-manifest-1`) applied the stand-in schema, the
migration and a `supabase_migrations.schema_migrations` row, then ran
`checkReleaseSchema` with the manifest filtered to `finance-external-donation-import`:

```json
{ "requirements": 4, "state": "compatible", "issues": [] }
```

That is the four manifest entries (two tables, two functions) verified against real
`pg_catalog` output: columns and types, RLS enabled, `service_role` grants, function
identity arguments, return types and `EXECUTE` roles. The full manifest against production
still belongs to the DB owner's run.

## 5. Not covered

- Full migration-history replay on a Supabase stack; the migration was applied to a
  stand-in catalog, not to the real 140+ file history.
- The complete `releaseManifest` (120+ requirements) has not been checked against a
  database, because only the four import requirements can pass on a stand-in catalog. The
  DB owner's post-apply run covers the rest.
- Receipt PDF issuance against real storage (the `issue_receipt` RPC and bucket exist only in
  the project). Covered instead by unit tests with an injected issuer, and by a local PDF
  render that shows `Date of Donation` and `Donation Purposes`.
