@echo off
chcp 65001 >nul
setlocal

echo ==================================================
echo   Instalador - YouTube Desktop para Windows
echo ==================================================
echo.

set "SRC_EXE="
if exist "%~dp0YouTube.exe" set "SRC_EXE=%~dp0YouTube.exe"
if "%SRC_EXE%"=="" if exist "%~dp0target\release\YouTube.exe" set "SRC_EXE=%~dp0target\release\YouTube.exe"

if "%SRC_EXE%"=="" (
    where cargo >nul 2>&1
    if errorlevel 1 (
        echo [ERRO] YouTube.exe nao encontrado e Rust/cargo nao esta instalado.
        echo Baixe o YouTube.exe pronto na aba Releases do GitHub ou instale o Rust em https://rustup.rs/
        pause
        exit /b 1
    )
    echo Compilando YouTube.exe em modo release...
    pushd "%~dp0"
    cargo build --release
    if errorlevel 1 (
        popd
        echo [ERRO] Falha ao compilar o projeto.
        pause
        exit /b 1
    )
    popd
    set "SRC_EXE=%~dp0target\release\YouTube.exe"
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$src = '%SRC_EXE%';" ^
  "$installDir = Join-Path $env:LOCALAPPDATA 'Programs\YouTubeDesktop';" ^
  "New-Item -ItemType Directory -Force -Path $installDir | Out-Null;" ^
  "$dst = Join-Path $installDir 'YouTube.exe';" ^
  "Get-Process -Name 'YouTube' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $dst } | Stop-Process -Force -ErrorAction SilentlyContinue;" ^
  "Copy-Item -Path $src -Destination $dst -Force;" ^
  "$wsh = New-Object -ComObject WScript.Shell;" ^
  "$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\YouTube.lnk';" ^
  "$sc1 = $wsh.CreateShortcut($startMenu); $sc1.TargetPath = $dst; $sc1.WorkingDirectory = $installDir; $sc1.IconLocation = \"$dst,0\"; $sc1.Description = 'YouTube Desktop (Sem Shorts)'; $sc1.Save();" ^
  "$desktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'YouTube.lnk';" ^
  "$sc2 = $wsh.CreateShortcut($desktop); $sc2.TargetPath = $dst; $sc2.WorkingDirectory = $installDir; $sc2.IconLocation = \"$dst,0\"; $sc2.Description = 'YouTube Desktop (Sem Shorts)'; $sc2.Save();" ^
  "$reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\YouTubeDesktop';" ^
  "New-Item -Path $reg -Force | Out-Null;" ^
  "Set-ItemProperty -Path $reg -Name 'DisplayName' -Value 'YouTube Desktop (Sem Shorts)';" ^
  "Set-ItemProperty -Path $reg -Name 'DisplayIcon' -Value \"$dst,0\";" ^
  "Set-ItemProperty -Path $reg -Name 'Publisher' -Value 'SENPedroVitor';" ^
  "Set-ItemProperty -Path $reg -Name 'DisplayVersion' -Value '0.8.0';" ^
  "Set-ItemProperty -Path $reg -Name 'InstallLocation' -Value $installDir;" ^
  "Set-ItemProperty -Path $reg -Name 'NoModify' -Value 1 -Type DWord;" ^
  "Set-ItemProperty -Path $reg -Name 'NoRepair' -Value 1 -Type DWord;" ^
  "$uninst = \"powershell.exe -NoProfile -WindowStyle Hidden -Command `\"Remove-Item -Force -ErrorAction SilentlyContinue '$startMenu','$desktop'; Remove-Item -Recurse -Force -ErrorAction SilentlyContinue '$installDir','$reg'`\"\";" ^
  "Set-ItemProperty -Path $reg -Name 'UninstallString' -Value $uninst;" ^
  "Write-Host 'Instalado com sucesso em:' $dst"

echo.
echo Pronto! Agora o YouTube Desktop e um aplicativo comum do Windows:
echo  - Aperte a tecla Windows e digite "YouTube" para abrir
echo  - Atalho criado na Area de Trabalho e no Menu Iniciar
echo  - Para fixar na Barra de Tarefas: abra o app, clique com o botao
echo    direito no icone na barra de tarefas e clique em "Fixar na barra de tarefas"
echo.
pause
