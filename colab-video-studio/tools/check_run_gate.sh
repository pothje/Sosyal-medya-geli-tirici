#!/usr/bin/env bash
set -euo pipefail

# CU harcayan api.batch() ve api.start() cagrilarinin yalniz RunApprovalDialog.tsx icinde
# (BYOK "cloud" cagrisi haric) yer aldigini dogrular.
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
UI_SRC="$ROOT/ui/src"

VIOLATIONS="$(python3 - "$UI_SRC" <<'PY'
import sys
from pathlib import Path

ui_src = Path(sys.argv[1])
allowed = {"RunApprovalDialog.tsx", "api.ts"}
bad = []

for path in sorted(ui_src.rglob("*.ts*")):
    if path.name in allowed:
        continue
    text = path.read_text(encoding="utf-8", errors="ignore")
    lines = text.splitlines()
    for i, line in enumerate(lines, 1):
        if "api.batch(" in line:
            bad.append(f"{path.relative_to(ui_src)}:{i}: {line.strip()}")
        elif "api.start(" in line:
            snippet = "\n".join(lines[i - 1 : min(len(lines), i + 2)])
            if '"cloud"' not in snippet and "'cloud'" not in snippet:
                bad.append(f"{path.relative_to(ui_src)}:{i}: {line.strip()}")

if bad:
    print("\n".join(bad))
    sys.exit(1)
PY
)" || {
  echo "CU run gate violation — direct api.start/api.batch outside RunApprovalDialog.tsx:"
  echo "$VIOLATIONS"
  exit 1
}

echo "check_run_gate: OK (tum Colab CU cagriları RunApprovalDialog üzerinden geçiyor)"
