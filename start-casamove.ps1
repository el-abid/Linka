# Lance CasaMove en local : installe les prerequis manquants, prepare la base, demarre le serveur.
# Usage : powershell -ExecutionPolicy Bypass -File .\start-casamove.ps1
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
              [Environment]::GetEnvironmentVariable("Path", "User")
}
function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }

# 1. Node.js (>= 22.18 pour executer les scripts .ts du projet)
Step "Verification de Node.js"
$needNode = $true
if (Get-Command node -ErrorAction SilentlyContinue) {
  $v = [version]((node -v).TrimStart("v"))
  if ($v -ge [version]"22.18.0") { $needNode = $false; Write-Host "Node $v OK" }
  else { Write-Host "Node $v trop ancien" }
}
if ($needNode) {
  Write-Host "Installation de Node.js LTS via winget..."
  winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
  Refresh-Path
}

# 2. PostgreSQL 18 (seuls les binaires initdb/pg_ctl sont utilises, cluster dedie sur le port 5544)
Step "Verification de PostgreSQL 18"
$pgBin = "C:\Program Files\PostgreSQL\18\bin"
if (-not (Test-Path "$pgBin\pg_ctl.exe")) {
  Write-Host "Installation de PostgreSQL 18 via winget (accepter la demande administrateur)..."
  winget install --id PostgreSQL.PostgreSQL.18 -e --accept-source-agreements --accept-package-agreements `
    --override "--mode unattended --unattendedmodeui minimal --superpassword postgres --disable-components stackbuilder"
  if (-not (Test-Path "$pgBin\pg_ctl.exe")) { throw "PostgreSQL 18 introuvable dans $pgBin apres installation." }
} else { Write-Host "PostgreSQL 18 OK" }

# 3. Fichier .env.local (reprend NVIDIA_API_KEY de la variable d'environnement si elle existe)
Step "Configuration .env.local"
if (-not (Test-Path ".env.local")) { Copy-Item ".env.example" ".env.local" }
$key = $env:NVIDIA_API_KEY
if (-not $key) { $key = [Environment]::GetEnvironmentVariable("NVIDIA_API_KEY", "User") }
if (-not $key) { $key = [Environment]::GetEnvironmentVariable("NVIDIA_API_KEY", "Machine") }
$content = Get-Content ".env.local"
if ($key -and ($content -match '^\s*NVIDIA_API_KEY\s*=\s*$')) {
  $content = $content -replace '^\s*NVIDIA_API_KEY\s*=\s*$', "NVIDIA_API_KEY=$key"
  Set-Content ".env.local" $content -Encoding UTF8
  Write-Host "Cle NVIDIA ajoutee a .env.local"
} elseif ($content -match '^\s*NVIDIA_API_KEY\s*=\s*\S') { Write-Host "Cle NVIDIA deja presente" }
else { Write-Host "Pas de cle NVIDIA : le chat utilisera le corpus lexical" -ForegroundColor Yellow }

# 4. Dependances npm
Step "npm install"
if (-not (Test-Path "node_modules")) { npm install; if ($LASTEXITCODE) { throw "npm install a echoue" } }
else { Write-Host "node_modules deja present" }

# 5. Base locale : cluster .pgdata sur le port 5544, base casamove_dev (celle lue par l'app)
Step "Base de donnees"
$data = Join-Path $PSScriptRoot ".pgdata"
if (-not (Test-Path "$data\PG_VERSION")) {
  & "$pgBin\initdb.exe" -D $data -U casamove --auth=trust -E UTF8
  if ($LASTEXITCODE) { throw "initdb a echoue" }
}
& "$pgBin\pg_isready.exe" -h 127.0.0.1 -p 5544 | Out-Null
if ($LASTEXITCODE -ne 0) {
  & "$pgBin\pg_ctl.exe" -D $data -o "-p 5544" -l "$data\server.log" start
  Start-Sleep -Seconds 3
}
$exists = & "$pgBin\psql.exe" -h 127.0.0.1 -p 5544 -U casamove -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='casamove_dev'"
if ($exists -ne "1") { & "$pgBin\createdb.exe" -h 127.0.0.1 -p 5544 -U casamove casamove_dev }

# 6. Donnees de demonstration (cree les tables puis charge les dossiers, abonnements et admin)
Step "Jeu de demonstration"
$env:CASAMOVE_DATABASE_URL = "postgresql://casamove@127.0.0.1:5544/casamove_dev"
node scripts/seed-tickets.ts;        if ($LASTEXITCODE) { throw "seed-tickets a echoue" }
node scripts/seed-subscriptions.mjs; if ($LASTEXITCODE) { throw "seed-subscriptions a echoue" }
node scripts/create-admin.mjs admin@casamove.ma "CasaMove2026!" "Admin CasaMove" 0600000000

# 7. Serveur
Step "Demarrage : http://localhost:3000/fr  (Ctrl+C pour arreter)"
npm run dev
