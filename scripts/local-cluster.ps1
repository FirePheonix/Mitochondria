# Boot a local Mitochondria network on one Windows machine: a coordinator plus
# simulated devices (a workstation, a laptop, two Android phones) and the
# real machine. Stop with scripts\local-cluster.ps1 -Stop.
param(
    [int]$Port = 7070,
    [string]$Token = $(if ($env:MITO_TOKEN) { $env:MITO_TOKEN } else { "local-dev-token-change-me" }),
    [string]$State = ".mito/local",
    [switch]$Release,
    [switch]$Stop
)
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
$pidFile = Join-Path $State "pids.txt"

if ($Stop) {
    if (Test-Path $pidFile) {
        Get-Content $pidFile | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }
        Remove-Item $pidFile
    }
    "stopped"
    return
}

$profile = if ($Release) { "release" } else { "debug" }
if ($Release) { cargo build --release --workspace } else { cargo build --workspace }
if ($LASTEXITCODE -ne 0) { throw "build failed" }
$bin = "target/$profile"
New-Item -ItemType Directory -Force (Join-Path $State "logs") | Out-Null
$pids = @()

function Start-Bg($exe, $argList, $log) {
    $p = Start-Process -FilePath $exe -ArgumentList $argList -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput "$log.out" -RedirectStandardError "$log.err"
    return $p.Id
}

$pids += Start-Bg "$bin/mito-coordinator.exe" @("--listen", "0.0.0.0:$Port", "--data-dir", "$State/coordinator", "--token", $Token, "--orphan-grace-secs", "15") "$State/logs/coordinator"
Start-Sleep -Seconds 1

function Start-Worker($name, $extra) {
    $a = @("--coordinator", "127.0.0.1:$Port", "--token", $Token, "--name", $name, "--data-dir", "$State/workers/$name") + $extra
    return Start-Bg "$bin/mito-worker.exe" $a "$State/logs/$name"
}

$pids += Start-Worker $env:COMPUTERNAME.ToLower() @()
$pids += Start-Worker "sim-workstation" @("--sim-mem-mb", "32768", "--sim-cpus", "16", "--reserve-mb", "2048", "--tag", "gpu")
$pids += Start-Worker "sim-laptop" @("--sim-mem-mb", "8192", "--sim-cpus", "8", "--reserve-mb", "1024")
$pids += Start-Worker "sim-pixel" @("--sim-mem-mb", "8192", "--sim-cpus", "8", "--sim-platform", "android", "--reserve-mb", "2730", "--max-jobs", "2")
$pids += Start-Worker "sim-old-phone" @("--sim-mem-mb", "3072", "--sim-cpus", "4", "--sim-platform", "android", "--sim-battery", "14")
$pids | Set-Content $pidFile

@"

  Mitochondria local network is up.
  Dashboard  http://localhost:$Port/#token=$Token
  CLI        cargo run -q -p mito -- login --url localhost:$Port --token $Token
             cargo run -q -p mito -- status
  Logs       $State/logs/
  Stop       scripts\local-cluster.ps1 -Stop

"@
