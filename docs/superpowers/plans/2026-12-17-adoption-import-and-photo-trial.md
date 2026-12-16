# Adoption CSV Import and Photo Trial Implementation Plan

**Goal:** Import the association's 20 verified monthly figures and evaluate automatic framing on both species before changing catalog photos.

- [x] Add a strict CSV parser. Check duplicate months, missing counts, totals, and the verified 20-row source.
- [x] Add a staff-authorized preview and transactional import on the adoption-impact API. Preserve species counts and reject stale revisions. Keep the public rolling chart and manual editor behavior.
- [x] Add a bilingual CSV upload, change preview, and confirmation to the historical adoption figures screen. Verify parser, authorization, database writes, and retry behavior.
- [x] Backfill the verified CSV into production with an audit trail and verify monthly and period totals.
- [x] Trial head detection and crop/zoom on a mixed sample. Inspect original and proposed card crops before making a rollout decision.

The production ledger records the schema as `20261216181412`. The backfill added 20 monthly records and 20 operator audit entries. The live public chart showed 12 months with 11 labeled as association-provided, including 52 adoptions in November 2026. The admin importer is implemented locally.

The six-photo trial ran on three published cats and three published dogs. All three dog crops were acceptable on visual review. Two cat crops were flagged for ambiguous head detections or clipping, and the third retained poster text after the face was enlarged. The trial covered square listing cards. Catalog rollout remains pending broader testing, including poster images, multiple animals and the detail-page presentation.

## Release and expanded trial

- [x] Verify the actual CSV in a fixture-backed browser, including 20 identical rows, an invalid total, stale replacement and retry, a new month, and archive refresh.
- [x] Stage and promote importer deployment `dpl_FbpL1Migbs2E6S8obSa7HfvqjEYN`. Confirm the production alias, Singapore region, signed-in importer heading, chart data, and anonymous preview and import refusals.
- [x] Generate a local 24-photo review prototype and test it at 390 pixels. Visual review excluded two of the 11 automatic candidates. The resulting queue has 9 bulk candidates and 15 exceptions.
- [x] Connect the trial to the cat and dog admin lists through the exported proposal JSON. Keep poster and low-confidence rows out of bulk selection, and require an explicit approval to save. Keep a database batch history for undo.
- [x] Verify browser approval and undo after reload on a fixture. Verify the database migration, live-role grants, transactional conflicts, retry idempotency, and public card metadata in a rolled-back local transaction.
- [ ] Release the photo workflow and apply any reviewed production batch after authorization. The production rollout in PR #324 covered only the CSV importer.
