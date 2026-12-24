$ErrorActionPreference = "Stop"

$postgresBin = "C:\Program Files\PostgreSQL\17\bin"
$localRoot = Join-Path $env:LOCALAPPDATA "Othmar\PostgreSQL\17"
$dataDirectory = Join-Path $localRoot "data"
$logFile = Join-Path $localRoot "postgres.log"
$temporaryPasswordFile = Join-Path $localRoot "initdb-password.tmp"
$projectRoot = Split-Path -Parent $PSScriptRoot
$localEnvFile = Join-Path $projectRoot ".env.local"
$testEnvFile = Join-Path $projectRoot ".env.test.local"
$clusterEnvFile = Join-Path $projectRoot ".env.pgcluster.local"
$projectEnvFile = Join-Path $projectRoot ".env"

function New-UrlSafeSecret([int]$byteCount) {
  $bytes = New-Object byte[] $byteCount
  $generator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $generator.GetBytes($bytes)
  } finally {
    $generator.Dispose()
  }
  return [Convert]::ToBase64String($bytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")
}

function Protect-LocalFile([string]$path) {
  $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
  $acl = Get-Acl -LiteralPath $path
  $acl.SetAccessRuleProtection($true, $false)
  $acl.SetOwner($identity.User)
  $rule = [System.Security.AccessControl.FileSystemAccessRule]::new(
    $identity.User,
    [System.Security.AccessControl.FileSystemRights]::FullControl,
    [System.Security.AccessControl.AccessControlType]::Allow
  )
  $acl.SetAccessRule($rule)
  Set-Acl -LiteralPath $path -AclObject $acl
}

function Write-LocalEnvFile([string]$path, [string[]]$lines) {
  $encoding = [System.Text.UTF8Encoding]::new($false)
  [System.IO.File]::WriteAllText($path, ($lines -join "`n") + "`n", $encoding)
  Protect-LocalFile $path
}

function Invoke-LocalPsql([string]$database, [string]$user, [string]$password, [string]$query) {
  $previousPassword = $env:PGPASSWORD
  $env:PGPASSWORD = $password
  try {
    $result = & (Join-Path $postgresBin "psql.exe") -X -w -h "127.0.0.1" -p 5433 -U $user -d $database -Atc $query
    if ($LASTEXITCODE -ne 0) {
      throw "Local PostgreSQL verification query failed."
    }
    return ($result -join "").Trim()
  } finally {
    $env:PGPASSWORD = $previousPassword
  }
}

foreach ($binary in @("initdb.exe", "pg_ctl.exe", "createdb.exe", "psql.exe", "pg_isready.exe", "postgres.exe")) {
  if (-not (Test-Path -LiteralPath (Join-Path $postgresBin $binary))) {
    throw "Required PostgreSQL 17 binary is missing: $binary"
  }
}

if (-not $env:LOCALAPPDATA) {
  throw "LOCALAPPDATA is not available for the current Windows user."
}
if (Test-Path -LiteralPath $dataDirectory) {
  throw "The isolated cluster data directory already exists. Use the documented recovery commands; it will not be overwritten."
}
foreach ($path in @($localEnvFile, $testEnvFile, $clusterEnvFile)) {
  if (Test-Path -LiteralPath $path) {
    throw "A local environment file already exists. Review it before running setup; it will not be overwritten."
  }
}

foreach ($environmentFile in @(".env.local", ".env.test.local", ".env.pgcluster.local")) {
  $null = & git -C $projectRoot check-ignore --quiet -- $environmentFile
  if ($LASTEXITCODE -ne 0) {
    throw "Local environment file is not ignored by Git: $environmentFile"
  }
}

$portProbe = New-Object System.Net.Sockets.TcpClient
try {
  $connect = $portProbe.BeginConnect("127.0.0.1", 5433, $null, $null)
  if ($connect.AsyncWaitHandle.WaitOne(500) -and $portProbe.Connected) {
    throw "Port 5433 is already in use. No cluster was started."
  }
} finally {
  $portProbe.Dispose()
}

$adminUser = "othmar_local_admin"
$appUser = "othmar_app"
$adminPassword = New-UrlSafeSecret 48
$appPassword = New-UrlSafeSecret 48
$sessionSecret = New-UrlSafeSecret 48
$developmentUrl = "postgresql://${appUser}:${appPassword}@127.0.0.1:5433/othmar_dev?schema=public"
$testUrl = "postgresql://${appUser}:${appPassword}@127.0.0.1:5433/othmar_test?schema=public"

New-Item -ItemType Directory -Path $localRoot -Force | Out-Null
New-Item -ItemType Directory -Path $dataDirectory | Out-Null

Write-LocalEnvFile $clusterEnvFile @(
  "OTHMAR_PG_ADMIN_USER=`"$adminUser`""
  "OTHMAR_PG_ADMIN_PASSWORD=`"$adminPassword`""
  "OTHMAR_PG_DATA_DIR=`"$dataDirectory`""
)
Write-LocalEnvFile $localEnvFile @(
  "DATABASE_URL=`"$developmentUrl`""
  "DIRECT_URL=`"$developmentUrl`""
  "SESSION_SECRET=`"$sessionSecret`""
)
Write-LocalEnvFile $testEnvFile @(
  "TEST_DATABASE_URL=`"$testUrl`""
)

$temporaryEncoding = [System.Text.UTF8Encoding]::new($false)
[System.IO.File]::WriteAllText($temporaryPasswordFile, $adminPassword + "`n", $temporaryEncoding)
Protect-LocalFile $temporaryPasswordFile

try {
  & (Join-Path $postgresBin "initdb.exe") `
    --pgdata $dataDirectory `
    --username $adminUser `
    --pwfile $temporaryPasswordFile `
    --auth-local=scram-sha-256 `
    --auth-host=scram-sha-256 `
    --encoding=UTF8 `
    --data-checksums `
    --no-instructions
  if ($LASTEXITCODE -ne 0) {
    throw "PostgreSQL cluster initialization failed."
  }
} finally {
  if (Test-Path -LiteralPath $temporaryPasswordFile) {
    [System.IO.File]::Delete($temporaryPasswordFile)
  }
}

$configuration = Join-Path $dataDirectory "postgresql.conf"
Add-Content -LiteralPath $configuration -Value @(
  ""
  "listen_addresses = '127.0.0.1'"
  "port = 5433"
  "password_encryption = 'scram-sha-256'"
)

& (Join-Path $postgresBin "pg_ctl.exe") `
  -D $dataDirectory `
  -l $logFile `
  -o "-h 127.0.0.1 -p 5433" `
  -w start
if ($LASTEXITCODE -ne 0) {
  throw "The isolated PostgreSQL cluster did not start. See the local cluster log."
}

$previousPassword = $env:PGPASSWORD
$env:PGPASSWORD = $adminPassword
try {
  $roleSql = @(
    "SET password_encryption = 'scram-sha-256';"
    "CREATE ROLE othmar_app LOGIN CREATEDB PASSWORD '$appPassword';"
  ) -join "`n"
  $roleSql | & (Join-Path $postgresBin "psql.exe") -X -w -v ON_ERROR_STOP=1 -h "127.0.0.1" -p 5433 -U $adminUser -d postgres
  if ($LASTEXITCODE -ne 0) {
    throw "The isolated Othmar database role could not be created."
  }

  & (Join-Path $postgresBin "createdb.exe") -h "127.0.0.1" -p 5433 -U $adminUser -w -O $appUser othmar_dev
  if ($LASTEXITCODE -ne 0) {
    throw "The local development database could not be created."
  }
  & (Join-Path $postgresBin "createdb.exe") -h "127.0.0.1" -p 5433 -U $adminUser -w -O $appUser othmar_test
  if ($LASTEXITCODE -ne 0) {
    throw "The local integration-test database could not be created."
  }
} finally {
  $env:PGPASSWORD = $previousPassword
}

$ready = & (Join-Path $postgresBin "pg_isready.exe") -h "127.0.0.1" -p 5433
if ($LASTEXITCODE -ne 0) {
  throw "The isolated PostgreSQL cluster is not accepting local connections."
}

foreach ($database in @("othmar_dev", "othmar_test")) {
  $reachable = Invoke-LocalPsql $database $appUser $appPassword "SELECT current_database();"
  if ($reachable -ne $database) {
    throw "A local Othmar database failed its connection check."
  }
}

$scramVerified = Invoke-LocalPsql "postgres" $adminUser $adminPassword @"
SELECT
  (SELECT setting FROM pg_settings WHERE name = 'password_encryption') = 'scram-sha-256'
  AND EXISTS (
    SELECT 1 FROM pg_hba_file_rules
    WHERE type = 'host' AND address = '127.0.0.1' AND auth_method = 'scram-sha-256'
  )
  AND EXISTS (
    SELECT 1 FROM pg_authid
    WHERE rolname = 'othmar_app' AND rolpassword LIKE 'SCRAM-SHA-256$%'
  );
"@
if ($scramVerified -ne "t") {
  throw "SCRAM-SHA-256 authentication verification failed."
}

if (Test-Path -LiteralPath $projectEnvFile) {
  $keptLines = New-Object System.Collections.Generic.List[string]
  foreach ($line in Get-Content -LiteralPath $projectEnvFile) {
    if ($line -match '^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=') {
      $name = $Matches[1]
      $isManagedVariable = $name -in @("DATABASE_URL", "DIRECT_URL", "TEST_DATABASE_URL", "SESSION_SECRET", "AUTH_MODE", "APP_ENV", "VERCEL_OIDC_TOKEN")
      $isProductionAlias = $name.StartsWith("OTHMAR_PRODUCTION_")
      if ($isManagedVariable -or $isProductionAlias) {
        continue
      }
    }
    $keptLines.Add($line)
  }
  $encoding = [System.Text.UTF8Encoding]::new($false)
  [System.IO.File]::WriteAllLines($projectEnvFile, $keptLines, $encoding)
}

Write-Output "Local PostgreSQL 17 cluster initialized on 127.0.0.1:5433 with SCRAM-SHA-256."
Write-Output "Development and integration-test databases are reachable."
Write-Output "Local production database aliases and Vercel OIDC token were removed from the ignored .env file."
