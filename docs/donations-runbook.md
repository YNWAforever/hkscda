# Donations MVP Runbook

This build is sandbox-only until the separate production approval gates below
are completed. Do not activate a live payment method from this runbook.

## Required Environment

Copy `.env.example` to `.env.local` and fill test-mode values only:

- Supabase URL, anon key, and service role key.
- Stripe test secret key and webhook signing secret.
- PayPal sandbox client id and secret.
- Resend API key for a verified test domain.
- `APP_URL` matching the local or preview origin used by payment redirects.

Do not commit real keys. Do not put service role or provider secrets in `VITE_*`
variables.

## COD AlipayHK Sandbox Setup

Direct COD is the processor for AlipayHK; Stripe remains card-only. Copy
`.env.example` to `.env.local`, then set only sandbox values for these six
server-only variables:

- `COD_ENV=sandbox`
- `COD_MERCHANT_ID`
- `COD_SEGMENT_ID`
- `COD_AES_SECRET_BASE64`
- `COD_PRIVATE_KEY_BASE64`
- `COD_NOTIFICATION_PUBLIC_KEY_BASE64`

The values ending in `_BASE64` are encoded server secrets or keys, not browser
configuration. `COD_PRIVATE_KEY_BASE64` is the merchant private key used to
sign outbound COD requests. `COD_NOTIFICATION_PUBLIC_KEY_BASE64` is the
separate COD notification public key used to verify inbound notifications.
Never substitute one for the other, commit either value, log their decoded
contents, or expose any COD value through a `VITE_*` variable.

Configure COD to send signed notifications to `POST {APP_URL}/api/webhooks/cod`
only after the webhook-registration gate is approved. The route verifies and
deduplicates notifications before reconciliation. A browser return cannot mark
a donation paid: it remains pending until a verified notification or server-side
status refresh confirms the transaction.

## Soepay hosted payment page (credit card and Alipay)

Credit-card (`stripe` method code, labelled 信用卡 / Card in payment method
settings) and AlipayHK (`alipayhk` method code) donations are processed by
Soepay's Hosted Payment Page (SPECTRA Ecommerce Web API). Card data is entered
on Soepay's hosted page and never reaches this application. New card and
Alipay payments store provider `soepay`; the Stripe, PayPal and COD providers
and webhook routes remain for historical rows.

Required server-only variables (never expose them as `VITE_*` variables):

- `SOEPAY_ENV` — `demo` or `production`; selects the documented API base
  (`https://api.spectra.team/` for demo, `https://api.soepay.com/` for production).
- `SOEPAY_API_TOKEN` — the `x-soepay-api-token` header value SPECTRA issues.
- `SOEPAY_API_USER_ID` — the `x-soepay-api-userid` header value SPECTRA issues.
- `SOEPAY_WEBHOOK_HASH_KEY` — the HMAC-SHA256 key SPECTRA issues for callback
  signatures. Use the UAT key from the vendor integration document for demo only.

Demo mode is allowed only outside production deployments. When Vercel sets
`VERCEL_ENV=production`, Soepay checkout and callbacks require
`SOEPAY_ENV=production`; otherwise checkout fails closed and the webhook
returns `503 soepay_webhook_unconfigured`.

Checkout calls `POST {BASE_URL}ecommerce/order/public/create`, stores the returned
order ID and hosted-page URL on the payment, then redirects the donor to the HPP.
The card method leaves the card scheme unforced so the HPP can offer every
merchant-enabled card scheme (Visa and Mastercard); the Alipay method forces
`ALIPAY`. Soepay sends status callbacks to `POST {APP_URL}/api/webhooks/soepay`
with a Base64 HMAC-SHA256 signature over the raw request body in the `sign`
header. The route verifies the signature before reconciling a paid order or
marking a cancelled/expired/failed order as failed. `GET
/api/donations/{donationId}/status` also refreshes pending Soepay orders through
`GET {BASE_URL}ecommerce/order/public/info/{orderId}`, so a browser return
cannot mark a donation paid by itself. The HPP tokenization / "Pay with Token"
flow is not enabled; only one-time donations are integrated.

## Supabase

Apply the repository's full ordered migration chain, not only the original
donations migration. In particular, COD AlipayHK requires both:

- `supabase/migrations/20260720100000_cod_alipayhk_payment_support.sql`
- `supabase/migrations/20260816120000_cod_payment_order_reference.sql`

After verifying the linked Supabase project identity, review the pending list
and SQL before applying it:

```bash
supabase migration list --linked
supabase db push --linked --dry-run
bun run deploy:db
```

The deployment command waits for the linked push and its catalog export to finish,
then checks the full migration history with `--include-all --dry-run`. Run one
linked deployment at a time for this project. For a standalone catalog refresh,
`bun run deploy:db --after <refresh-command> [args...]` runs the same check after
the refresh command exits successfully.

The earlier `20260623160506_phase_2_donations_mvp.sql` migration creates the
donation, supporter, consent, receipt, message, webhook, audit, and admin-role
tables with RLS enabled. The later lifecycle migrations and both COD migrations
must be applied in timestamp order by the normal CLI flow above.

Admin users are mapped by inserting rows into `admin_user`:

```sql
insert into public.admin_user (auth_user_id, email, role, status)
values ('<supabase-auth-user-id>', 'treasurer@example.com', 'treasurer', 'active');
```

The receipt bucket is private. Receipt PDF links are generated by server code as
signed URLs when needed.

## Required animal publication check

Pull requests into `main` require `animal-publication-browser` from GitHub Actions. The job applies the repository migrations to a runner-local Supabase database and creates a synthetic cat, 測試貓米粒. Chrome opens the admin editor as a staff user and the adoption page in a separate signed-out session. [Workflow](../.github/workflows/ci.yml) · [Browser assertions](../scripts/ci/animal-publication-browser.mjs)

| Staff action | What the test verifies |
| --- | --- |
| Save an edited description and reload the editor | The edit persists in the editor and in `animal_draft.body`. The signed-out page and the published `animals.description` still show the original. |
| Preview the saved draft | The preview shows the edit. The signed-out page and published row still show the original. |
| Publish | The signed-out page and published row both show the edited description. |
| Save, preview, and republish the original | Visitors continue to see the edit while the restoration is a draft. After republication, the public page and database row match the original exactly. |

### Reproduce a failure locally

Use Bash, Docker, Node 24, the Bun version in `.bun-version`, and Google Chrome. Use a disposable local environment with the repository's Supabase ports and app port 57440 free. For a current failure, run the commands below from a checkout of the failing PR head. To reproduce the intentional failure from PR #297, first create a separate worktree from its recorded failing commit:

```bash
git fetch origin refs/pull/297/head
git worktree add --detach ../hkscda-pr297-repro 4d0b0810ac0a135859c45a4ecc5b2ffe2dc8be76
cd ../hkscda-pr297-repro
```

Run the same migration and browser steps as CI. The URL check ensures the fixture is created in the local database. The subshell stops Vite on either success or failure.

```bash
(
  set -euo pipefail
  bun install --frozen-lockfile
  bunx supabase@2.120.0 --agent=no start --exclude studio,postgres-meta,imgproxy,inbucket,realtime,edge-runtime,logflare,vector,supavisor
  source <(bunx supabase@2.120.0 status --agent=no -o env)
  test "$API_URL" = "http://127.0.0.1:55321"
  export VITE_SUPABASE_URL="$API_URL" SUPABASE_URL="$API_URL"
  export VITE_SUPABASE_ANON_KEY="$ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY"
  node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 57440 --strictPort &
  server=$!
  trap 'kill "$server" 2>/dev/null || true' EXIT
  curl --fail --silent --show-error --retry 25 --retry-delay 1 --retry-connrefused \
    http://127.0.0.1:57440/admin/login -o /dev/null
  node scripts/ci/animal-publication-browser.mjs
)
```

On the failing revision of #297, the log confirms draft privacy before stopping at `Intentional failure probe: edited draft still equals original`. The probe deliberately expected the *editor* to contain the original after saving the edit. In the example worktree, run `git switch --detach a6a019ccd32043950bec6e6c782368b03cdeddd9` and repeat the block. The fixed revision should print `Verified restored revision` and exit successfully. When finished with the local stack, run `bunx supabase@2.120.0 stop`. [Failed run](https://github.com/YNWAforever/hkscda/actions/runs/47509867029/job/145642446936) · [Fixed run](https://github.com/YNWAforever/hkscda/actions/runs/47510109462/job/145643263605)

### Windows fallback using Docker Desktop

From Git Bash at the repository root, use Docker Desktop in Linux-container mode and Node/npm on the host. Reserve the local Supabase ports and start with the `hkscda` stack stopped. The script starts local Supabase, runs the committed app and Chromium in Linux, then removes its runner and stops the stack. Supabase retains its local data volume.

On a cold start, the Vite development server could exceed the old readiness window before accepting a connection. It could also discover dependencies while the editor was open and trigger a page reload just as Playwright reloaded the saved draft, causing `ERR_ABORTED`. The fallback now finishes `bun run build` before starting the local Nitro preview and its 180-second readiness window. Chromium tests the built assets, so dependency optimization cannot trigger a second navigation during the save check.

Run `bash scripts/ci/animal-publication-windows.sh` to test the current commit, or pass a fetched Git revision. For [PR #297](https://github.com/YNWAforever/hkscda/pull/297), run these commands individually from the checkout containing the script:

```bash
git fetch origin refs/pull/297/head
bash scripts/ci/animal-publication-windows.sh 4d0b0810ac0a135859c45a4ecc5b2ffe2dc8be76
```

Expect exit **1** after the browser confirms the saved edit appeared in preview while the signed-out page and published row retained the original. Look for the exact assertion `Intentional failure probe: edited draft still equals original`. A setup error or Playwright timeout is a different failure.

```bash
bash scripts/ci/animal-publication-windows.sh a6a019ccd32043950bec6e6c782368b03cdeddd9
```

Expect exit **0** with `Verified edited description publicly visible` followed by `Verified restored revision 3 in the public browser and database`. Each run creates a new synthetic animal.

#### Verified first-attempt results

From a fresh checkout of `main` at `b129aef3`, the merged fallback ran each revision once against local Supabase. Both runs completed with one stack start and one login, without rerunning the browser test.

| PR #297 revision | Exit | Observed result |
| --- | --- | --- |
| Intentional failure `4d0b0810` | `1` | Revision 2 appeared in preview while the signed-out page and published database row retained the original. The test then stopped at `Intentional failure probe: edited draft still equals original`. |
| Fixed commit `a6a019cc` | `0` | For test animal `26ce0a48-f2f0-47f1-a6e5-10c6e018895d`, revision 2 stayed private through save and preview and appeared publicly only after publishing. Republishing the original restored it on the signed-out page and in the database at revision 3. |

### Confirm GitHub clears the merge block

After pushing the fix to the same open PR, check that `headRefOid` matches the commit you pushed. Wait for the required job, then read GitHub's merge state again. Substitute your open PR number below.

```bash
pr=123
gh pr view "$pr" --json headRefOid,mergeStateStatus
gh pr checks "$pr" --required --watch
gh pr checks "$pr" --required --json name,state,link
gh pr view "$pr" --json headRefOid,mergeable,mergeStateStatus
```

On #297, the failing job reported `FAILURE` and GitHub reported `BLOCKED` despite a conflict-free diff. On the fixed head, the required job reported `SUCCESS` and the merge state moved from `BLOCKED` to `UNSTABLE` while other CI jobs were pending. If your PR still shows `BLOCKED` after this job passes, check the PR merge panel for another unmet requirement. The example PR was closed without merging. [PR #297](https://github.com/YNWAforever/hkscda/pull/297)

## Payment Test Checklist

- Stripe: use Checkout in test mode with cards only. Do not enable Stripe
  Alipay or AlipayHK for this donation flow.
- AlipayHK: use direct COD sandbox checkout. Mobile uses COD `WAP`; desktop
  uses COD `PC2MOBILE` and the hosted QR flow. Both return the donor to a
  pending confirmation screen until the server confirms payment.
- PayPal: use sandbox buyer approval and capture.
- FPS/PayMe: use assisted-manual flow and confirm through admin reconciliation.
- Webhooks: verify Stripe, PayPal, and COD notifications before processing and
  dedupe every provider event id. COD notifications are signed and must be
  idempotent; do not process unverified or mismatched payment data.
- Status refresh: while a COD return remains pending, the public status route
  can request the provider status from the server. It is a recovery path, not
  browser authority to change payment state.
- Refunds: a verified full COD refund reverses the payment through the existing
  lifecycle. Partial refunds require manual review and must not be automatically
  credited or reversed.
- Receipts: only issue for requested gifts of HK$100 or more.

## COD receipt and acknowledgement recovery (D2)

Channels/checkout still gated; no live COD activation. Keep
`VITE_PUBLIC_DONATION_CHECKOUT_ENABLED=false`. A-04 sponsorship terms remain
unavailable; A-05 preview environment setup remains an external gate.

Verified COD `payment.paid` notifications and fully bound paid order refreshes
use the existing reconciliation lifecycle. The donation success transaction
queues the existing `donation_delivery_job`; the immediate receipt/email attempt
now claims that job through the same worker as cron and finance retry. Replayed
notifications and public status polling respect its lease, backoff and
`attention_required` state. A completed job does not send again. Payment success
remains committed when PDF storage or mail fails.

Receipt eligibility uses the retained gift amount after refunds: a receipt must
be requested and the amount must be at least HK$100 (10,000 integer HKD cents).
`issue_receipt` allocates one issued receipt per donation; a PDF repair reuses its
number and private storage path `{tax_year}/{receipt_no}.pdf`. Acknowledgement
email includes the receipt number when eligible; this is the existing email
format, without a new PDF attachment or bulk-mail product. Provider acceptance
(`sent`) and confirmed delivery (`delivered`) remain distinct. Missing Resend
configuration leaves the message queued and the job retryable, not complete.

An existing active `treasurer` or `admin` can recover delivery:

1. Open the failed delivery worklist in finance (`/api/admin/finance/delivery-jobs`).
   It includes COD jobs without a provider filter, and shows the payment ID,
   failure code, attempts and next attempt time. There is no bulk-retry action.
   The separate finance payment list/export supports the `AlipayHK (COD)`
   provider filter (`provider=cod`) to locate its receipt actions; COD still
   requires verified provider settlement rather than manual bank reconciliation.
2. For a missing PDF, use the existing receipt issue action
   (`POST /api/admin/receipts`, JSON `{ "donationId": "<uuid>" }`; optional
   `supporterId` must match). It uses the audited receipt RPC and repairs the
   existing number. Issuance alone does not send email.
3. After correcting the cause, confirm retry of the existing delivery job
   (`POST /api/admin/donations/delivery/<jobId>/retry`). The audited retry rechecks
   current Auth/admin eligibility and requires both payment and donation to
   remain succeeded. The worker reuses the receipt and acknowledgement key.
   Staff, unauthenticated, banned and unconfirmed users cannot retry.

Automatic dispatch still requires `CRON_SECRET` and the existing donation cron.
This change does not configure it or install credentials. The ordered migration
chain must include the existing delivery-success trigger and receipt RPC grants;
a missing job is reported as incomplete recovery, never bypassed by an unleased
send. Fixture proof and UAT limitations are recorded in
`docs/evidence/2026-10-28-d2-alipay-receipt.md`.

## External Payment Gates

Keep real payment activity disabled by default. A real sandbox smoke test needs
explicit local sandbox credentials and separate network authorization; do not
run it from CI or a preview deployment. Before any sandbox smoke test, approve
the sandbox credential install, merchant public-key registration, and COD
notification endpoint registration.

Production remains a separate review: approve the production endpoint and
credentials, production key registration, webhook registration, deployment,
and activation independently. Confirm the public HTTPS `APP_URL` and the
registered notification URL before activating COD in production.

The public form is additionally gated by
`VITE_PUBLIC_DONATION_CHECKOUT_ENABLED=false`. Keep it false in local,
preview, and production environments until every provider intended for public
display has passed the production review above. Setting the flag to `true`
only reveals the existing checkout UI; it does not replace provider,
webhook, reconciliation, or merchant activation checks.

## Verification

Run:

```bash
bun run test
bun run typecheck
bun run lint
bun run build
```

Only after the deployment gate is approved, upgrade the Vercel CLI before
deployment work:

```bash
npm i -g vercel@latest
```
