# Stop the test network started by up.ps1: its containers and only the
# processes it started (their ids are in %TEMP%\mito-net\pids.txt).
param([switch]$Wipe)
$data = Join-Path $env:TEMP "mito-net"
$docker = (Get-Command docker -ErrorAction SilentlyContinue).Source
if (-not $docker) { $docker = "$env:LOCALAPPDATA\Programs\DockerDesktop\resources\bin\docker.exe" }
if (-not (Test-Path "$data\pids.txt")) { Write-Host "Nothing to stop."; return }
foreach ($line in Get-Content "$data\pids.txt") {
  $kind, $id = $line -split ' ', 2
  if ($kind -eq "container") {
    & $docker rm -f $id 2>$null | Out-Null; Write-Host "removed container $id"
    # -Wipe also forgets its Claude sign-in.
    if ($Wipe) { & $docker volume rm "mito-$id-claude" 2>$null | Out-Null }
  }
  else { try { Stop-Process -Id ([int]$id) -Force -ErrorAction Stop; Write-Host "stopped $kind ($id)" } catch { Write-Host "$kind ($id) was not running" } }
}
Remove-Item "$data\pids.txt"
if ($Wipe) { Remove-Item -Recurse -Force $data; Write-Host "wiped $data" }
