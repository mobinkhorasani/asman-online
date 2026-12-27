@echo off
setlocal
cd /d "%~dp0"
set "ASMAN_PORT=47844"
set "ASMAN_SRC=%~dp0src"
set "ASMAN_DATA_DIR=%~dp0local-data-v2"
if not "%~1"=="" (
  echo Usage: START-ASMAN.cmd
  exit /b 2
)
if not exist "runtime\node.exe" goto incomplete
if not exist "node_modules\@cloudflare\workerd-windows-64\bin\workerd.exe" goto incomplete
set "ASMAN_START_URL=http://127.0.0.1:%ASMAN_PORT%/"
powershell.exe -NoProfile -Command "try { $u=$env:ASMAN_START_URL; $h=Invoke-RestMethod -Uri ($u+'health') -TimeoutSec 2; if($h.ready -and $h.build -eq 'asman-v3.6'){ Start-Process $u; exit 0 } } catch {}; exit 1"
if not errorlevel 1 exit /b 0
start "" /b powershell.exe -NoProfile -Command "$u=$env:ASMAN_START_URL; for($i=0;$i -lt 35;$i++){ try { $h=Invoke-RestMethod -Uri ($u+'health') -TimeoutSec 1; if($h.ready -and $h.build -eq 'asman-v3.6'){ Start-Process $u; break } } catch {}; Start-Sleep -Milliseconds 350 }"
echo Asman Offline V3.6: %ASMAN_START_URL%
echo Leave this window open while working. To stop: Ctrl+C.
"runtime\node.exe" launcher.cjs
if errorlevel 1 pause
exit /b %errorlevel%
:incomplete
echo Please extract the entire ZIP into a writable folder before running.
pause
exit /b 1
