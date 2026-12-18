# Run the Mitochondria worker in the background on Windows: a Scheduled Task that
# starts at logon as you (so agents see your logins and PATH), hidden, and
# restarts on failure.
#
#   cargo build --release -p mito-worker
#   .\packaging\windows\install-worker.ps1 -Coordinator 192.168.1.20:7070 -Pair 123456
#   .\packaging\windows\install-worker.ps1 -Uninstall
param(
    [string]$Coordinator,
    [string]$Pair,
    [int]$MaxJobs = 4,
    [switch]$Uninstall
)
$ErrorActionPreference = "Stop"
$name = "Mitochondria Worker"
$dir = Join-Path $env:LOCALAPPDATA "Mitochondria"
$exe = Join-Path $dir "mito-worker.exe"

if ($Uninstall) {
    Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue
    "Removed the '$name' task. State in $env:USERPROFILE\.mito\worker is kept."
    return
}

$built = Join-Path $PSScriptRoot "..\..\target\release\mito-worker.exe"
if (-not (Test-Path $built)) { throw "Build first: cargo build --release -p mito-worker" }
New-Item -ItemType Directory -Force $dir | Out-Null

# A re-install must not copy over a running exe: stop the task and wait for
# the worker process to exit first.
Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
$deadline = (Get-Date).AddSeconds(30)
while ((Get-Date) -lt $deadline) {
    $running = Get-Process -Name "mito-worker" -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $exe }
    if (-not $running) { break }
    $running | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 500
}
Copy-Item $built $exe -Force

$workerArgs = @("--max-jobs", "$MaxJobs")
if ($Coordinator) { $workerArgs += @("--coordinator", $Coordinator) }
if ($Pair) {
    # Pair once in the foreground so the token is saved before the task starts.
    & $exe @workerArgs --pair $Pair --pair-only
    if ($LASTEXITCODE -ne 0) { throw "Pairing failed; check the code and address." }
}

# Quote each argument for the task's single command line (CommandLineToArgvW rules).
function Format-TaskArg([string]$a) {
    if ($a -match '^[A-Za-z0-9_.:/\\=@+-]+$') { return $a }
    '"' + (($a -replace '(\\*)"', '$1$1\"') -replace '(\\+)$', '$1$1') + '"'
}
$argLine = ($workerArgs | ForEach-Object { Format-TaskArg $_ }) -join " "
$action = New-ScheduledTaskAction -Execute $exe -Argument $argLine
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Seconds 0) -Hidden
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $name
"Installed and started '$name' ($exe $argLine)."
