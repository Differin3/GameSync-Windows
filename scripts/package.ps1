param(
  [string]$Version = "0.1.0"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$stage = Join-Path $root "release2\app"
$out = Join-Path $root "release2"

if (-not (Test-Path (Join-Path $root "sidecar\dist\gamesync-core.exe"))) {
  throw "Сначала соберите sidecar: scripts\build-sidecar.ps1"
}
if (-not (Test-Path (Join-Path $root "apps\ui\dist\index.html"))) {
  throw "Сначала соберите UI: npm run build"
}

Remove-Item -Recurse -Force $stage -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $stage | Out-Null
New-Item -ItemType Directory -Force $out | Out-Null

Copy-Item -Recurse (Join-Path $root "apps\desktop\dist") (Join-Path $stage "dist")
Copy-Item -Recurse (Join-Path $root "apps\ui\dist") (Join-Path $stage "ui-dist")
Copy-Item -Recurse (Join-Path $root "sidecar\dist") (Join-Path $stage "sidecar")
Copy-Item -Recurse (Join-Path $root "apps\desktop\assets") (Join-Path $stage "assets")

$electronDist = (Join-Path $root "node_modules\electron\dist").Replace("\", "/")
$outJson = $out.Replace("\", "/")

$package = @{
  name = "gamesync"
  version = $Version
  description = "GameSync for Windows"
  author = "Differin3"
  main = "dist/main.js"
  build = @{
    appId = "ru.gamesync.windows"
    productName = "GameSync"
    electronVersion = "33.4.11"
    electronDist = $electronDist
    directories = @{ output = $outJson }
    files = @("dist/**", "ui-dist/**", "assets/**", "package.json")
    extraResources = @(@{ from = "sidecar"; to = "sidecar" })
    win = @{
      target = @("nsis")
      artifactName = "GameSync-Windows-Setup-`${version}.`${ext}"
      icon = "assets/icon.ico"
      signAndEditExecutable = $false
    }
    nsis = @{
      oneClick = $false
      allowToChangeInstallationDirectory = $true
      createDesktopShortcut = $true
      createStartMenuShortcut = $true
      installerIcon = "assets/icon.ico"
      uninstallerIcon = "assets/icon.ico"
    }
  }
} | ConvertTo-Json -Depth 8

[System.IO.File]::WriteAllText((Join-Path $stage "package.json"), $package, (New-Object System.Text.UTF8Encoding($false)))

$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
Push-Location $root
try {
  npx electron-builder --project $stage --win nsis --config.npmRebuild=false
} finally {
  Pop-Location
}
