param(
  [Parameter(Mandatory)][ValidateSet('start','stop')][string]$Action,
  [string]$MySqlBase = 'C:\laragon\bin\mysql\mysql-8.4.3-winx64'
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$instance = Join-Path $root '.mysql-local'
$data = Join-Path $instance 'data'
$config = Join-Path $root '.env.mysql.local'
$bootstrap = Join-Path $instance 'bootstrap.sql'
$binary = (Resolve-Path -LiteralPath (Join-Path $MySqlBase 'bin/mysqld.exe')).Path

Push-Location -LiteralPath $root
try {
  if ($Action -eq 'stop') {
    if (!(Test-Path -LiteralPath (Join-Path $instance 'mysql.pid'))) { throw 'Instance native RIGATA belum berjalan.' }
    $serverId = [int](Get-Content -LiteralPath (Join-Path $instance 'mysql.pid'))
    $server = Get-Process -Id $serverId
    if ($server.Path -ne $binary) { throw 'PID tidak cocok dengan binary MySQL RIGATA.' }
    @'
const mysql = require('mysql2/promise')
async function stop() {
  const connection = await mysql.createConnection({host:'127.0.0.1',port:3308,user:'root',
    password:process.env.RIGATA_MYSQL_ROOT_PASSWORD,allowPublicKeyRetrieval:true})
  try { await connection.query('SHUTDOWN') } finally { connection.destroy() }
}
stop().catch(error=>{console.error(error.code ?? 'SHUTDOWN_FAILED');process.exitCode=1})
'@ | node --env-file=.env.mysql.local -
    if ($LASTEXITCODE) { throw 'Shutdown MySQL gagal.' }
    if (!$server.WaitForExit(10000)) { throw 'MySQL masih dalam proses shutdown.' }
    Write-Output 'MySQL lokal berhenti.'
    return
  }

  if (Test-NetConnection -ComputerName 127.0.0.1 -Port 3308 -InformationLevel Quiet -WarningAction SilentlyContinue) {
    throw 'Port lokal 3308 sudah digunakan.'
  }

  if (!(Test-Path -LiteralPath $data)) {
    if (Test-Path -LiteralPath $config) { throw 'Konfigurasi sudah ada. Gunakan instance yang sesuai.' }
    New-Item -ItemType Directory -Path $data -Force | Out-Null
    & $binary --no-defaults --initialize-insecure "--basedir=$MySqlBase" "--datadir=$data" "--log-error=$instance\mysql.log"
    if ($LASTEXITCODE) { throw 'Inisialisasi direktori data gagal.' }
    $rootPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
    $appPassword = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
    @(
      'RIGATA_STORAGE=mysql'
      'RIGATA_MYSQL_HOST=127.0.0.1'
      'RIGATA_MYSQL_PORT=3308'
      'RIGATA_MYSQL_DATABASE=rigata_local'
      'RIGATA_MYSQL_USER=rigata_local'
      "RIGATA_MYSQL_PASSWORD=$appPassword"
      "RIGATA_MYSQL_ROOT_PASSWORD=$rootPassword"
    ) | Set-Content -LiteralPath $config
    @(
      "ALTER USER 'root'@'localhost' IDENTIFIED BY '$rootPassword';"
      "CREATE USER IF NOT EXISTS 'rigata_local'@'127.0.0.1' IDENTIFIED BY '$appPassword';"
      'CREATE DATABASE IF NOT EXISTS rigata_local CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs;'
      "GRANT ALL ON rigata_local.* TO 'rigata_local'@'127.0.0.1';"
    ) | Set-Content -LiteralPath $bootstrap
  }

  if (!(Test-Path -LiteralPath $config)) { throw 'Konfigurasi untuk instance ini tidak tersedia.' }
  $mysqlArgs = @('--no-defaults',('--basedir="'+$MySqlBase+'"'),('--datadir="'+$data+'"'),
    '--bind-address=127.0.0.1','--port=3308','--mysqlx=OFF','--general-log=OFF',
    ('--log-error="'+$instance+'\mysql.log"'),('--pid-file="'+$instance+'\mysql.pid"'))
  if (Test-Path -LiteralPath $bootstrap) { $mysqlArgs += ('--init-file="'+$bootstrap+'"') }
  $server = Start-Process -FilePath $binary -ArgumentList $mysqlArgs -WindowStyle Hidden -PassThru
  @'
const mysql = require('mysql2/promise')
const { setTimeout: delay } = require('node:timers/promises')
async function waitForMySql() {
  for (let attempt=0;attempt<12;attempt++) {
    try {
      const connection = await mysql.createConnection({host:'127.0.0.1',port:3308,
        user:'rigata_local',password:process.env.RIGATA_MYSQL_PASSWORD,database:'rigata_local',
        allowPublicKeyRetrieval:true,connectTimeout:1000})
      await connection.end()
      return
    } catch {
      await delay(500)
    }
  }
  throw new Error('MySQL lokal belum siap.')
}
waitForMySql().catch(error=>{console.error(error.message);process.exitCode=1})
'@ | node --env-file=.env.mysql.local -
  if ($LASTEXITCODE -or $server.HasExited) { throw 'MySQL gagal dimulai. Periksa status instance lokal.' }
  if (Test-Path -LiteralPath $bootstrap) { Remove-Item -LiteralPath $bootstrap }
  Write-Output "MySQL lokal aktif di 127.0.0.1:3308 (PID $($server.Id))."
} finally {
  Pop-Location
}
