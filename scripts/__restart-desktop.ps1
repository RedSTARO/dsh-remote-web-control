$ErrorActionPreference = 'Continue'
$log = 'D:\Repo\DeepseekHarnessRemoteControl\__restart-desktop.log'
function Log($m) { "$(Get-Date -Format o) $m" | Out-File -LiteralPath $log -Append -Encoding utf8 }
$exe = 'C:\Users\82285\AppData\Local\Programs\DeepSeek Harness\DeepSeek Harness.exe'
Log 'scheduled restart waiting'
Start-Sleep -Seconds 15
Log 'stopping DeepSeek Harness'
Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 6
$left = @(Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue)
Log "remaining processes: $($left.Count)"
if ($left.Count -gt 0) { $left | Stop-Process -Force; Start-Sleep -Seconds 4 }
Log 'launching DeepSeek Harness'
Start-Process -FilePath $exe
$okG = $false; $okR = $false
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 2
  if (-not $okG) {
    try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:14010/' -TimeoutSec 5 -UseBasicParsing; if ($r.StatusCode -eq 200) { $okG = $true; Log 'gui 14010 up' } } catch { }
  }
  if (-not $okR) {
    try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:3081/__login' -TimeoutSec 5 -UseBasicParsing; if ($r.StatusCode -eq 200) { $okR = $true; Log 'remote listener 3081 up (auto-start works)' } } catch { }
  }
  if ($okG -and $okR) { break }
}
Log "result gui=$okG remote=$okR"
