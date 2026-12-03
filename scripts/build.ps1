param(
  [switch]$SkipInstall
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

Push-Location $root
try {
  if (-not $SkipInstall) {
    npm install
  }

  npm run build
  node scripts/copy-ui.mjs

  python -m compileall -q sidecar
  Write-Host "Сборка приложения готова."
} finally {
  Pop-Location
}
