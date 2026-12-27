# Freeze the FastAPI backend into dist/backend/diary-backend using PyInstaller.
# Usage (from anywhere):  powershell -NoProfile -ExecutionPolicy Bypass -File electron\scripts\build-backend.ps1
$ErrorActionPreference = 'Stop'

$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$python = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path $python)) {
    throw "Virtual environment not found: $python. Create it and install backend\requirements.txt first."
}

& $python -c "import PyInstaller" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host 'PyInstaller not found, installing into .venv ...'
    & $python -m pip install "pyinstaller>=6.22,<7"
    if ($LASTEXITCODE -ne 0) { throw 'Failed to install PyInstaller.' }
}

$prompts = Join-Path $root 'backend\prompts'
$backend = Join-Path $root 'backend'
$entry = Join-Path $backend 'launcher.py'

Push-Location $root
try {
    & $python -c "import onnxruntime, tokenizers, numpy"
    if ($LASTEXITCODE -ne 0) { throw 'Install electron/requirements-build.txt first.' }
    & $python -m PyInstaller --noconfirm --clean --onedir --console `
        --name diary-backend `
        --distpath (Join-Path $root 'dist\backend') `
        --workpath (Join-Path $root 'build\pyinstaller') `
        --specpath (Join-Path $root 'build\pyinstaller') `
        --paths $backend `
        --add-data "$prompts;prompts" `
        --collect-all sqlite_vec `
        --collect-all uvicorn `
        --collect-all onnxruntime `
        --collect-all tokenizers `
        --exclude-module sentence_transformers `
        --exclude-module torch `
        --exclude-module transformers `
        --exclude-module scipy `
        --exclude-module sklearn `
        --exclude-module kernels `
        $entry
    if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed with exit code $LASTEXITCODE." }
} finally {
    Pop-Location
}

Write-Host 'Frozen backend ready at dist\backend\diary-backend\diary-backend.exe'
