#!/bin/bash
set -e
export PATH="/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS:/opt/homebrew/bin:/usr/local/bin:$PATH"
lead_worker_root="$(cd -- "$(dirname -- "$0")" && pwd)"
cd "$lead_worker_root"
export OFFICE_WORKER_CONFIG="$lead_worker_root/.local-lead-worker.json"
echo "MR GRAPHAR local worker — research drafts only; no emails sent."
if ! command -v node >/dev/null || ! command -v codex >/dev/null; then
  echo "Node.js 20+ and Codex CLI are required. Install them before starting."
  read -r -p "Press Enter to close. "
  exit 1
fi
if [ ! -f "$OFFICE_WORKER_CONFIG" ]; then
  node scripts/lead-local-worker.mjs --setup
fi
node scripts/lead-local-worker.mjs --check
echo "Watching for requests. Keep this window open. Stop with Ctrl+C."
node scripts/lead-local-worker.mjs
