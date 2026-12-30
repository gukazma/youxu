# Start the server in the background. Log: data\server.log. Keep this file ASCII (Windows PowerShell 5.1).
$root = Split-Path $PSScriptRoot -Parent
$data = Join-Path $root 'data'
New-Item -ItemType Directory -Force $data | Out-Null
$port = if ($env:PM_PORT) { $env:PM_PORT } else { 8600 }
if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { "Port $port is already in use. Is the server already running?"; exit 1 }
if (-not (Test-Path (Join-Path $root 'dist\index.html'))) { 'dist is missing. Run: npm install; npm run build'; exit 1 }
$node = (Get-Command node).Source
$cmd = "cmd /c `"`"$node`" --disable-warning=ExperimentalWarning server/index.ts >> data\server.log 2>&1`""
# Created through WMI so that it keeps running after this window or SSH session closes.
$startup = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $cmd; CurrentDirectory = $root; ProcessStartupInformation = $startup }
if ($r.ReturnValue -ne 0) { "Failed to start, code $($r.ReturnValue)"; exit 1 }
for ($i = 0; $i -lt 40; $i++) { try { Invoke-WebRequest "http://127.0.0.1:$port/api/boot" -UseBasicParsing -TimeoutSec 2 | Out-Null; "Started: http://127.0.0.1:$port"; exit 0 } catch { Start-Sleep -Milliseconds 300 } }
"Not responding. See data\server.log"; exit 1
