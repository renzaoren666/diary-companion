# Copy the local embedding model cache (BAAI/bge-small-zh-v1.5) into electron/resources
# so electron-builder can bundle it as extraResources.
# Prerequisite: the model has been downloaded once into the Hugging Face cache.
param(
    [string]$ModelCache = (Join-Path $env:USERPROFILE '.cache\huggingface')
)
$ErrorActionPreference = 'Stop'

$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$modelRel = 'hub\models--BAAI--bge-small-zh-v1.5'
$src = Join-Path $ModelCache $modelRel
$dst = Join-Path $root "electron\resources\models\huggingface\$modelRel"

if (-not (Test-Path $src)) {
    throw "Embedding model cache not found at $src. Download BAAI/bge-small-zh-v1.5 first (see README)."
}
$snapshot = Get-ChildItem (Join-Path $src 'snapshots') -Directory | Select-Object -First 1
if (-not $snapshot -or -not (Test-Path (Join-Path $snapshot.FullName 'model.safetensors'))) {
    throw "Model snapshot looks incomplete under $src."
}

if (Test-Path $dst) { Remove-Item -Recurse -Force $dst }
New-Item -ItemType Directory -Force -Path (Split-Path $dst -Parent) | Out-Null
Copy-Item -Recurse -Force $src $dst

$mb = [math]::Round(((Get-ChildItem $dst -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1)
Write-Host "Model cache copied to electron\resources\models\huggingface ($mb MB)."
