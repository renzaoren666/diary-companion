#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
python="${DIARY_BUILD_PYTHON:-$root/.venv/bin/python}"
if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Build the macOS backend on macOS." >&2
  exit 1
fi
if [[ ! -x "$python" ]]; then
  echo "Python not found: $python" >&2
  exit 1
fi
cd "$root"
"$python" -m PyInstaller --noconfirm --clean --onedir --console \
  --name diary-backend \
  --distpath "$root/dist/backend" \
  --workpath "$root/build/pyinstaller" \
  --specpath "$root/build/pyinstaller" \
  --paths "$root/backend" \
  --add-data "$root/backend/prompts:prompts" \
  --collect-all sqlite_vec \
  --collect-all uvicorn \
  --collect-all onnxruntime \
  --collect-all tokenizers \
  --exclude-module sentence_transformers \
  --exclude-module torch \
  --exclude-module transformers \
  --exclude-module scipy \
  --exclude-module sklearn \
  "$root/backend/launcher.py"
echo "Frozen backend: $root/dist/backend/diary-backend"
