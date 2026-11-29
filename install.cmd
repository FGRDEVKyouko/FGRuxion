@echo off
setlocal
chcp 65001 >nul 2>&1

set "SRC=%~dp0app"
set "DST=%LOCALAPPDATA%\Programs\FGRuxion"

if not exist "%SRC%\LunarForRoblox.exe" (
  echo [FGRuxion] app\LunarForRoblox.exe not found. Run this file from the FGRuxion folder.
  pause
  exit /b 1
)

echo [FGRuxion] Installing to %DST%
if exist "%DST%" (
  echo [FGRuxion] Existing copy found, removing old files...
  rd /s /q "%DST%"
)
mkdir "%DST%" 2>nul
robocopy "%SRC%" "%DST%" /E /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 (
  echo [FGRuxion] Copy failed. Close the running FGRuxion and try again.
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$s=(New-Object -ComObject WScript.Shell); $l=$s.CreateShortcut([IO.Path]::Combine([Environment]::GetFolderPath('Desktop'),'FGRuxion.lnk')); $l.TargetPath='%DST%\LunarForRoblox.exe'; $l.WorkingDirectory='%DST%'; $l.IconLocation='%DST%\LunarForRoblox.exe,0'; $l.Save()"

echo [FGRuxion] Done. Shortcut created on the desktop.
pause
endlocal
