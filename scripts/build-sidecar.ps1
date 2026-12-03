$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

Push-Location (Join-Path $root "sidecar")
try {
  python -m pip install --upgrade pyinstaller | Out-Host
  pyinstaller --clean --noconfirm gamesync-core.spec
  Write-Host "Sidecar собран: sidecar\dist\gamesync-core.exe"
} finally {
  Pop-Location
}
