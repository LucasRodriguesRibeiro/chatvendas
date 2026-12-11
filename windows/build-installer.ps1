$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
$WinDir = $PSScriptRoot
$StageDir = Join-Path $WinDir "stage"
$ReleaseDir = Join-Path $RootDir "release"

Write-Host "==> 1/6 Compilando frontend e backend..." -ForegroundColor Cyan
Push-Location $RootDir
npm run build
if ($LASTEXITCODE -ne 0) { throw "Falha no npm run build" }
Pop-Location

Write-Host "==> 2/6 Gerando icone zapcrm.ico..." -ForegroundColor Cyan
$IconPath = Join-Path $WinDir "zapcrm.ico"
& powershell -ExecutionPolicy Bypass -File (Join-Path $WinDir "generate-icon.ps1") -OutPath $IconPath
if ($LASTEXITCODE -ne 0) { throw "Falha ao gerar icone" }

Write-Host "==> 3/6 Preparando pasta de empacotamento (stage)..." -ForegroundColor Cyan
if (Test-Path $StageDir) { Remove-Item -Recurse -Force $StageDir }
New-Item -ItemType Directory -Path $StageDir | Out-Null
New-Item -ItemType Directory -Path (Join-Path $StageDir "runtime") | Out-Null
New-Item -ItemType Directory -Path (Join-Path $StageDir "server") | Out-Null
New-Item -ItemType Directory -Path (Join-Path $StageDir "web") | Out-Null
if (-not (Test-Path $ReleaseDir)) { New-Item -ItemType Directory -Path $ReleaseDir | Out-Null }

# Copy portable Node.exe
$NodeExe = (Get-Command node).Source
Copy-Item $NodeExe (Join-Path $StageDir "runtime\node.exe")

# Copy icon and .env.example
Copy-Item $IconPath (Join-Path $StageDir "zapcrm.ico")
Copy-Item (Join-Path $RootDir ".env.example") (Join-Path $StageDir ".env.example")

# Copy built web & server
Copy-Item -Recurse (Join-Path $RootDir "web\dist") (Join-Path $StageDir "web\dist")
Copy-Item -Recurse (Join-Path $RootDir "server\dist") (Join-Path $StageDir "server\dist")
Copy-Item (Join-Path $RootDir "server\package.json") (Join-Path $StageDir "server\package.json")
Copy-Item (Join-Path $RootDir "server\package-lock.json") (Join-Path $StageDir "server\package-lock.json")

Write-Host "==> 4/6 Instalando dependencias de producao do servidor..." -ForegroundColor Cyan
npm --prefix (Join-Path $StageDir "server") ci --omit=dev
if ($LASTEXITCODE -ne 0) { throw "Falha no npm ci --omit=dev" }

Write-Host "==> 5/6 Compilando launcher nativo de bandeja (ZapCRM-IA.exe)..." -ForegroundColor Cyan
$CscExe = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $CscExe)) {
  throw "Compilador C# (.NET Framework) nao encontrado em $CscExe"
}
$TrayExe = Join-Path $StageDir "ZapCRM-IA.exe"
$TraySrc = Join-Path $WinDir "ZapCRMTray.cs"
& $CscExe /nologo /target:winexe /optimize+ "/win32icon:$IconPath" "/out:$TrayExe" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll $TraySrc
if ($LASTEXITCODE -ne 0) { throw "Falha ao compilar ZapCRMTray.cs" }

Write-Host "==> 6/6 Gerando instalador Windows com Inno Setup..." -ForegroundColor Cyan
$IsccCandidates = @(
  "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
  "${env:ProgramFiles}\Inno Setup 6\ISCC.exe",
  "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
)
$IsccExe = $IsccCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $IsccExe) {
  $cmd = Get-Command iscc -ErrorAction SilentlyContinue
  if ($cmd) { $IsccExe = $cmd.Source }
}
if (-not $IsccExe) {
  throw "Inno Setup 6 (ISCC.exe) nao encontrado. Instale via: winget install JRSoftware.InnoSetup"
}

& $IsccExe (Join-Path $WinDir "ZapCRM-IA.iss")
if ($LASTEXITCODE -ne 0) { throw "Falha ao gerar instalador no Inno Setup" }

$InstallerPath = Join-Path $ReleaseDir "ZapCRM-IA-Setup-1.0.0.exe"
Write-Host ""
Write-Host "INSTALADOR CRIADO COM SUCESSO!" -ForegroundColor Green
Write-Host "Arquivo: $InstallerPath" -ForegroundColor Yellow
