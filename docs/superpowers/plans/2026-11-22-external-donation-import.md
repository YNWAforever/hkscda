# External donation import and receipt issuance

Date: 2026-11-22
Status: approved for implementation
Branch: `feat/external-donation-import`

## Goal

A treasurer or admin uploads a donation export from an external platform (Give Asia,
Alipay), previews every row without writing anything, confirms the import, and then
issues tax-deductible receipt PDFs for the imported donations.

## Samples inspected

| File | Facts that shaped the design |
| --- | --- |
| `Give Asia_Report_HKSCDA_.xls` (OLE2 BIFF) | 61 data rows, `HKD`, gross `Donation` and `Nett Donation` with fees, `ID` values unique (`recur/3394937/BHYI0`), donor name and email present, phone mostly empty |
| `Alipay ...AUG(19).csv` (UTF-8 with BOM) | 67 rows, all `US$`, `Transaction ID` destroyed by Excel scientific notation (only two distinct values), 33 rows without an address, every row has an email |
| `D2627-2242.pdf` | The issued receipt: charity header, `DONATION RECEIPT`, Receipt No, issue date, donor name, **date of donation**, **donation purposes**, HK$ amount, signature and seal, tax-deductibility note |

The Alipay export cannot be deduplicated on `Transaction ID`; the importer treats an
identifier that is not 16–32 digits as absent and falls back to a row fingerprint.

## Existing pieces to reuse

- `record_manual_gift_with_audit(...)` already upserts a supporter by email, then writes
  donation, payment, delivery job and audit in one transaction, with request replay.
- `issue_receipt_with_audit(...)`, `POST /api/admin/receipts` and `issueReceiptForDonation`
  allocate the receipt number, render the PDF and upload it to the receipt bucket.
- `bank-statement-preview` and `BankStatementDryRunPanel` show the house pattern for a
  dry-run import: sha256 of the file, bounded size and rows, per-row statuses.
- `/admin` renders `PaymentsReconcile` inside the `payments` section.

## Decisions

1. Platform profiles: `give_asia` and `alipay`, driven by a data table; `generic` later.
2. Formats: CSV, XLSX and legacy XLS, parsed server side with `xlsx`.
3. Two phases: preview writes nothing; confirm writes through one RPC per row.
4. Identity: supporter upsert by lowercased email. A row without an email is reported
   as `missing_email` and never imported; no synthetic addresses.
5. Amount: the gross `Donation` column, not `Nett Donation`; platform fees stay in the
   row's raw JSON for reconciliation.
6. Foreign currency: the operator supplies one FX rate per batch, stored on the batch
   and in the audit row; amounts are converted and rounded to cents. A batch with
   non-HKD rows and no rate cannot be confirmed.
7. Dedupe: `(platform, provider_ref)` first, after validating the identifier shape;
   otherwise the fingerprint `sha256(platform|email|amount_cents|donation_at)`. The
   whole file is also blocked by sha256 so a re-upload writes nothing.
8. Receipts: one per donation, issued through the existing RPC, tax year from the
   donation date in Hong Kong time. `receipt_requested` defaults to true for rows with
   identity data.
9. Receipt numbers keep the `HKSCDA-YYYY-NNNNNN` allocator; legacy `D-` numbers are not
   reproduced.
10. Permissions: preview for staff; confirm import and issue receipts for treasurer and
    admin, matching the receipt API.
11. Out of scope: automatic emails, ZIP bundles, annual aggregation across donations.

## Schema

```sql
alter table public.payment drop constraint payment_provider_check;
alter table public.payment add constraint payment_provider_check
  check (provider in ('stripe','payme','fps','paypal','manual','give_asia','alipay'));
-- donation.method extended the same way

create table public.donation_import_batch (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('give_asia','alipay')),
  file_sha256 text not null unique,
  file_name text not null,
  fx_rate numeric(12,6),
  row_count integer not null,
  imported_count integer not null default 0,
  status text not null default 'previewed'
    check (status in ('previewed','imported','partially_imported')),
  created_by uuid not null,
  created_at timestamptz not null default now()
);

create table public.donation_import_row (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.donation_import_batch(id) on delete cascade,
  ordinal integer not null,
  fingerprint text not null,
  provider_ref text,
  donor_name text,
  donor_email citext,
  amount_cents integer,
  currency text,
  donation_at timestamptz,
  purpose text,
  purpose_label text,
  raw jsonb not null,
  status text not null check (status in ('pending','imported','skipped','failed')),
  error_code text,
  donation_id uuid references public.donation(id),
  receipt_id uuid references public.receipt(id),
  unique (batch_id, ordinal),
  unique (batch_id, fingerprint)
);
```

The fingerprint is unique per batch rather than globally: the same donation may legitimately
appear in a later export, and the preview is what reports it as `already_imported`. A
separate index on `fingerprint` keeps that lookup cheap.

Both tables enable RLS, revoke everything from `public`, `anon` and `authenticated`, and
grant `select, insert, update` to `service_role`, following
`20260905155357_crm_manual_gift_delivery_jobs.sql`.

`record_imported_donation_with_audit(p_row_id uuid, p_actor uuid)` is `security definer`,
pins `search_path = ''` with schema-qualified references, and is granted only to
`service_role`. In one transaction it: checks the actor is an active treasurer or admin,
locks the import row (a retry returns `replayed = true`), upserts the supporter, inserts
the donation with the CSV donation timestamp, inserts the payment with the platform as
provider and the external identifier as `provider_ref`, writes one `donation.import`
audit row, and marks the row imported. It does not create a delivery job: imported rows
are historical records and must not email donors.

## Service layer

```
src/lib/donations/imports/
  profiles.ts        column mapping and normalisation per platform (pure)
  parseFile.ts       CSV and workbook to rows, sha256, size and row limits (pure)
  preview.ts         per-row validation and dedupe state machine (pure)
  previewService.server.ts  catalog lookups for existing rows and supporters
  apply.server.ts    one RPC per confirmed row, collecting per-row outcomes
  receipts.server.ts bulk receipt issuance through issueReceiptForDonation
```

Row statuses: `ok`, `duplicate_file`, `duplicate_row`, `already_imported`,
`missing_email`, `invalid_amount`, `invalid_date`, `needs_fx_rate`,
`unsupported_type`, `amount_out_of_range`.

## HTTP

- `POST /api/admin/donations/imports/preview` – `{ platform, fileName, content, fxRate? }`,
  2 MB cap, returns the batch preview.
- `POST /api/admin/donations/imports` – `{ batchId, rowIds? }`, confirms the import.
- `GET /api/admin/donations/imports` – recent batches with counts.
- `POST /api/admin/donations/imports/$batchId/receipts` – `{ rowIds? }`, issues receipts.

Every handler authorises with `requireAdmin(['treasurer','admin'])`, sets
`cache-control: no-store` and maps errors to 400/403/409/413/503 like
`bank-statement-preview.ts`.

## Admin UI

`ExternalDonationImportPanel` inside the `payments` section of `/admin`:

1. platform, file, and FX rate when the file is not HKD, then Preview;
2. preview table with row number, donation date, donor, original and HK$ amount, status
   badge and reason; rows can be deselected;
3. confirm, then per-row results and the count of rows that can be receipted;
4. bulk receipt issuance with the receipt number and download link per row.

All copy lives in `importsCopy.ts` built with `defineAdminCopy`; the existing
`adminCopyGuard.test.ts` and zh/en parity checks apply.

## Receipt PDF

`ReceiptPdfInput` gains optional `donationDate`, `purposeLabel` and `donorAddress`. When
present the PDF adds `Date of Donation`, `Donation Purposes`, an HK$ formatted amount and
the seal image, matching the sample. Callers that omit them keep today's output.

## Tests

- Pure functions against de-identified fixtures of both real files: row counts, amounts,
  currency, timestamps, fingerprints; a scientific-notation transaction id is treated as
  absent; USD conversion rounds to cents; duplicates inside one file are found.
- Component tests for the panel states and English copy.
- Database tests for RPC replay, single audit row, provider reference conflict and a
  deleted supporter, following existing `*.database.test.ts` files.
- `supabaseMigrations.test.ts` enforces RLS and the pinned `search_path`.

## Acceptance

1. Give Asia sample imports 61 HKD donations; the Alipay sample imports 67 donations once
   an FX rate is supplied; a second preview of either reports `already_imported`.
2. Issuing receipts for three Give Asia rows produces three PDFs carrying the donation
   date, purpose and HK$ amount.
3. Re-uploading an identical file reports `duplicate_file` and writes nothing.
4. `bunx tsc --noEmit`, `bun run test`, `bun run lint` and `bun run build` pass.
5. Nothing is deployed without explicit release approval.
