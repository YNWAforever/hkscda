#!/usr/bin/env bash
# Run a committed revision of animal-publication-browser against local Supabase.
set -euo pipefail

if (( $# > 1 )); then
  echo "Usage: bash scripts/ci/animal-publication-windows.sh [git-revision]" >&2
  exit 2
fi
cd "$(git rev-parse --show-toplevel)"
commit=$(git rev-parse --verify --end-of-options "${1:-HEAD}^{commit}")
echo "Testing animal publication at $commit"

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
stack start --exclude studio,postgres-meta,imgproxy,mailpit,realtime,edge-runtime,logflare,vector,supavisor >/dev/null
stack status -o env > "$scratch/local.env"
source "$scratch/local.env"
if [[ "$API_URL" != http://127.0.0.1:55321 ]]; then
  echo "Expected the local Supabase API on 127.0.0.1:55321." >&2
  exit 1
fi
export SUPABASE_URL="$API_URL" VITE_SUPABASE_URL="$API_URL"
export SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" VITE_SUPABASE_ANON_KEY="$ANON_KEY"

dk exec "$runner" mkdir /work
git archive "$commit" | dk exec -i "$runner" tar -xf - -C /work
dk exec -i -w /work -e SUPABASE_URL -e VITE_SUPABASE_URL \
  -e SUPABASE_SERVICE_ROLE_KEY -e VITE_SUPABASE_ANON_KEY "$runner" bash -se <<'LINUX'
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
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 57440 --strictPort >/tmp/vite.log 2>&1 &
server=$!
trap 'kill "$server" "$proxy" 2>/dev/null || true' EXIT
trap 'tail -n 30 /tmp/vite.log >&2' ERR
curl --fail --silent --show-error --retry 25 --retry-delay 1 --retry-connrefused \
  http://127.0.0.1:57440/admin/login -o /dev/null
node scripts/ci/animal-publication-browser.mjs
LINUX
