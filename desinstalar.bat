@echo off
chcp 65001 >nul
setlocal

echo Removendo YouTube Desktop do Windows...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$installDir = Join-Path $env:LOCALAPPDATA 'Programs\YouTubeDesktop';" ^
  "$dst = Join-Path $installDir 'YouTube.exe';" ^
  "Get-Process -Name 'YouTube' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $dst } | Stop-Process -Force -ErrorAction SilentlyContinue;" ^
  "$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\YouTube.lnk';" ^
  "$desktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'YouTube.lnk';" ^
  "$reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\YouTubeDesktop';" ^
  "Remove-Item -Force -ErrorAction SilentlyContinue $startMenu, $desktop;" ^
  "Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $installDir, $reg;" ^
  "Write-Host 'YouTube Desktop removido com sucesso! (Sua configuracao em AppData\Local\YouTubeNoShorts foi preservada.)'"

pause
