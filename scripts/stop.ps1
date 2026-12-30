# Stop the server started by start.ps1. Keep this file ASCII.
$f = Join-Path (Split-Path $PSScriptRoot -Parent) 'data\server.pid'
if (-not (Test-Path $f)) { 'Not running.'; exit 0 }
$p = Get-Process -Id ([int](Get-Content $f)) -ErrorAction SilentlyContinue
if ($p -and $p.ProcessName -eq 'node') { Stop-Process -Id $p.Id -Force; 'Stopped.' } else { 'Not running.' }
Remove-Item $f -Force
