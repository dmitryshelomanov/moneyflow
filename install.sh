#!/usr/bin/env bash
# Compatibility entrypoint. Canonical installer: deploy/install.sh
# Prefer:
#   bash <(curl -Ls https://raw.githubusercontent.com/dmitryshelomanov/moneyflow/main/deploy/install.sh)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" 2>/dev/null && pwd)" || ROOT=""
if [[ -n "$ROOT" && -f "$ROOT/deploy/install.sh" ]]; then
  exec bash "$ROOT/deploy/install.sh" "$@"
fi

GITHUB_REPO="${GITHUB_REPO:-dmitryshelomanov/moneyflow}"
GITHUB_REF="${GITHUB_REF:-main}"
exec bash <(curl -fsSL "https://raw.githubusercontent.com/${GITHUB_REPO}/${GITHUB_REF}/deploy/install.sh") "$@"
