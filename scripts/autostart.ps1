# Start the server automatically when the current user signs in. Undo with: autostart.ps1 -Remove
# Runs as the signed-in user so that shared folders and Git credentials work. Keep this file ASCII.
param([switch]$Remove)
$name = 'Youxu PM'
if ($Remove) { Unregister-ScheduledTask -TaskName $name -Confirm:$false; 'Removed.'; exit 0 }
$script = Join-Path $PSScriptRoot 'start.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Force | Out-Null
"Registered: $name"
