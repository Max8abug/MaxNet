@echo off
rem Double-click to start MaxNet on Windows.
rem Uses Node.js 24 if it is installed, otherwise downloads a private copy.
setlocal
title MaxNet
cd /d "%~dp0"
set "VERSION=v24.24.0"
set "SUM=97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"
set "NODE_HOME=%~dp0tools\node-%VERSION%-win-x64"
set "FOUND="
for /f "delims=" %%v in ('node -p "process.arch+process.versions.node.split('.')[0]" 2^>nul') do set "FOUND=%%v"
if "%FOUND%"=="x6424" goto run
if exist "%NODE_HOME%\node.exe" goto private
echo   Downloading Node.js (once)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; New-Item -ItemType Directory -Force tools | Out-Null; Invoke-WebRequest -UseBasicParsing ('https://nodejs.org/dist/'+$env:VERSION+'/node-'+$env:VERSION+'-win-x64.zip') -OutFile tools\node.zip; if ((Get-FileHash tools\node.zip -Algorithm SHA256).Hash -ne $env:SUM) { Remove-Item tools\node.zip; throw 'The download was damaged.' }; Expand-Archive -Force tools\node.zip tools\unpacking; Move-Item ('tools\unpacking\node-'+$env:VERSION+'-win-x64') $env:NODE_HOME; Remove-Item tools\node.zip"
if errorlevel 1 (
  echo   That did not work. It needs the internet: connect and start again.
  goto failed
)
:private
set "PATH=%NODE_HOME%;%PATH%"
:run
node maxnet.mjs %*
if not errorlevel 1 exit /b 0
:failed
if not defined CI pause
exit /b 1
