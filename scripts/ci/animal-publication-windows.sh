#!/usr/bin/env bash
# Run a committed browser regression against local Supabase.
set -euo pipefail

suite=${2:-animal-publication}
if (( $# > 2 )) || [[ "$suite" != animal-publication && "$suite" != sponsorship-reference ]]; then
  echo "Usage: bash scripts/ci/animal-publication-windows.sh [git-revision] [animal-publication|sponsorship-reference]" >&2
  exit 2
fi
cd "$(git rev-parse --show-toplevel)"
commit=$(git rev-parse --verify --end-of-options "${1:-HEAD}^{commit}")
echo "Testing $suite at $commit"

# Keep Linux paths in Docker arguments untouched when running in Git Bash.
dk() { MSYS_NO_PATHCONV=1 docker "$@"; }
stack() { (cd "$scratch" && npx --yes supabase@2.120.0 --agent=no "$@"); }

scratch=$(mktemp -d)
runner=
started_stack=false
cleanup() {
  local result=$?
  trap - EXIT
  if [[ -n "$runner" ]]; then dk rm -f "$runner" >/dev/null || result=1; fi
  if [[ "$started_stack" == true ]]; then stack stop || result=1; fi
  rm -rf -- "$scratch"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Use the selected revision's migrations on the host as well as its app in Linux.
git archive "$commit" supabase | tar -xf - -C "$scratch"
runner=$(dk run -d --name hkscda-animal-publication-windows --shm-size=1g \
  mcr.microsoft.com/playwright:v1.60.0-noble sleep infinity)
active=$(dk ps --filter label=com.supabase.cli.project=hkscda --format '{{.Names}}')
if [[ -n "$active" ]]; then
  echo "The local hkscda stack is in use. Run with its ports reserved and the stack stopped." >&2
  exit 1
fi
started_stack=true
# The CLI's short service-health window can expire during Storage migrations.
# Keep this single start alive and gate the test on the actual services below.
stack start --ignore-health-check --exclude studio,postgres-meta,imgproxy,mailpit,realtime,edge-runtime,logflare,vector,supavisor >/dev/null
stack status -o env > "$scratch/local.env"
source "$scratch/local.env"
if [[ "$API_URL" != http://127.0.0.1:55321 ]]; then
  echo "Expected the local Supabase API on 127.0.0.1:55321." >&2
  exit 1
fi
export SUPABASE_URL="$API_URL" VITE_SUPABASE_URL="$API_URL"
export SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" VITE_SUPABASE_ANON_KEY="$ANON_KEY"

deadline=$((SECONDS + 120))
while :; do
  storage=$(dk inspect --format '{{.State.Health.Status}}' supabase_storage_hkscda)
  if [[ "$storage" == healthy ]] &&
    curl -fsS --max-time 4 -H "apikey: $ANON_KEY" "$API_URL/auth/v1/health" -o /dev/null &&
    curl -fsS --max-time 4 -H "apikey: $ANON_KEY" "$API_URL/rest/v1/" -o /dev/null; then
    echo "Storage is healthy and the local Auth and REST endpoints are ready."
    break
  fi
  if (( SECONDS >= deadline )); then
    echo "Supabase readiness timed out (Storage: $storage)." >&2
    exit 1
  fi
  sleep 2
done

dk exec "$runner" mkdir /work
git archive "$commit" | dk exec -i "$runner" tar -xf - -C /work
dk exec -i -w /work -e SUPABASE_URL -e VITE_SUPABASE_URL \
  -e SUPABASE_SERVICE_ROLE_KEY -e VITE_SUPABASE_ANON_KEY -e "BROWSER_SUITE=$suite" "$runner" bash -se <<'LINUX'
npm install -g "bun@$(cat .bun-version)"
bun install --frozen-lockfile
mkdir -p /opt/google/chrome
ln -s /ms-playwright/chromium-*/chrome-linux64/chrome /opt/google/chrome/chrome

# The regression requires loopback even though Supabase runs on the host.
node -e '
  const net = require("node:net");
  net.createServer(client => {
    const api = net.connect(55321, "host.docker.internal");
    api.on("error", () => client.destroy());
    client.on("error", () => api.destroy());
    client.pipe(api).pipe(client);
  }).listen(55321, "127.0.0.1");' &
proxy=$!
# Build before starting the readiness clock. Serving immutable assets also
# prevents Vite's dependency optimizer from reloading the editor during save.
bun run build
PORT=57440 node scripts/nitro-preview-fast.mjs >/tmp/preview.log 2>&1 &
server=$!
trap 'kill "$server" "$proxy" 2>/dev/null || true' EXIT
trap 'tail -n 30 /tmp/preview.log >&2' ERR
deadline=$((SECONDS + 180))
until curl --fail --silent --max-time 5 http://127.0.0.1:57440/admin/login -o /dev/null; do
  if ! kill -0 "$server" 2>/dev/null || (( SECONDS >= deadline )); then
    echo "Local preview did not serve the admin login page." >&2
    tail -n 30 /tmp/preview.log >&2
    exit 1
  fi
  sleep 1
done
# Historical tests fill the SSR form immediately. Warm its client modules
# before running them unchanged; only the hydrated form enables submit.
node --input-type=module <<'BROWSER'
import { chromium } from "playwright";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:57440/admin/login");
  await page.locator('#admin-login-password').waitFor();
  await page.locator('form button[type=submit]:enabled').waitFor({ timeout: 45000 });
} finally {
  await browser.close();
}
BROWSER
node "scripts/ci/${BROWSER_SUITE}-browser.mjs"
LINUX
