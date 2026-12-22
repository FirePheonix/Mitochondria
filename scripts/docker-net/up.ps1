# Start a local test network: a coordinator and a worker on this computer,
# plus Linux workers in Docker containers that join it like separate devices.
# Everything is kept apart from a real install: its own port, data folder and
# token, no LAN discovery. scripts/docker-net/down.ps1 stops it.
param(
  [int]$Port = 7171,
  [string]$Bin = "$PSScriptRoot\..\..\target\debug",
  [string]$Image = "mito-net-worker",
  [string[]]$Devices = @("mito-dev-a=1g", "mito-dev-b=640m")
)
$ErrorActionPreference = "Stop"
$data = Join-Path $env:TEMP "mito-net"
New-Item -ItemType Directory -Force $data | Out-Null
$token = "mito-net-local-token"
$env:MITO_URL = "http://127.0.0.1:$Port"
$env:MITO_TOKEN = $token
$docker = (Get-Command docker -ErrorAction SilentlyContinue).Source
if (-not $docker) { $docker = "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin\docker.exe"; $env:PATH = "$(Split-Path $docker);$env:PATH" }

function Start-Logged($name, $exe, $argList, $envPath) {
  $old = $env:PATH
  if ($envPath) { $env:PATH = $envPath }
  try {
    $p = Start-Process -FilePath $exe -ArgumentList $argList -PassThru -WindowStyle Hidden `
      -RedirectStandardOutput "$data\$name.out.log" -RedirectStandardError "$data\$name.err.log"
  } finally { $env:PATH = $old }
  Add-Content "$data\pids.txt" "$name $($p.Id)"
  $p
}

if (Test-Path "$data\pids.txt") { throw "A test network seems to be up already ($data\pids.txt). Run down.ps1 first." }

Start-Logged coordinator "$Bin\mito-coordinator.exe" @("--listen", "0.0.0.0:$Port", "--data-dir", "`"$data\coordinator`"", "--token", $token, "--no-discovery", "--orphan-grace-secs", "20", "--name", "mito-net") | Out-Null
for ($i = 0; $i -lt 40; $i++) {
  try { Invoke-WebRequest "$env:MITO_URL/api/health" -UseBasicParsing -TimeoutSec 1 | Out-Null; break } catch { Start-Sleep -Milliseconds 250 }
}

function New-PairCode {
  $out = & "$Bin\mito.exe" pair-code 2>&1 | Out-String
  if ($out -notmatch '(\d{6})') { throw "no pairing code in: $out" }
  $Matches[1]
}

# This computer, without the real coding agents on PATH, so no test job can
# start them or spend their tokens.
$agentDirs = @("$env:USERPROFILE\.local\bin", "$env:APPDATA\npm")
$safePath = ($env:PATH -split ';' | Where-Object { $p = $_.TrimEnd('\'); -not ($agentDirs | Where-Object { $_.TrimEnd('\') -ieq $p }) }) -join ';'
$code = New-PairCode
Start-Logged laptop "$Bin\mito-worker.exe" @("--coordinator", "127.0.0.1:$Port", "--pair", $code, "--name", "laptop", "--data-dir", "`"$data\laptop`"") $safePath | Out-Null

foreach ($d in $Devices) {
  $name, $mem = $d -split '='
  $code = New-PairCode
  & $docker rm -f $name 2>$null | Out-Null
  # Pair once (the token is saved in the container), then run without the
  # code, so `docker restart` reconnects instead of reusing an expired code.
  $coord = "host.docker.internal:$Port"
  & $docker run -d --name $name --hostname $name --label mito-net=1 --memory $mem --memory-swap $mem -v "mito-$name-claude:/home/dev/.claude" $Image `
    sh -c "test -f /home/dev/.paired || { mito-worker --coordinator $coord --pair $code --pair-only --name $name && touch /home/dev/.paired; }; exec mito-worker --coordinator $coord --name $name" | Out-Null
  Add-Content "$data\pids.txt" "container $name"
}

Start-Sleep -Seconds 6
& "$Bin\mito.exe" status
Write-Host ""
Write-Host "CLI:   `$env:MITO_URL='$env:MITO_URL'; `$env:MITO_TOKEN='$token'"
Write-Host "Logs:  $data"
