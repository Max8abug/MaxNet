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
set "SYS=%SystemRoot%\System32"
if not exist tools\unpacking mkdir tools\unpacking
"%SYS%\curl.exe" -fsSL "https://nodejs.org/dist/%VERSION%/node-%VERSION%-win-x64.zip" -o tools\node.zip
if errorlevel 1 (
  echo   That needs the internet. Connect and start again.
  goto failed
)
"%SYS%\certutil.exe" -hashfile tools\node.zip SHA256 | "%SYS%\findstr.exe" /i /c:"%SUM%" >nul
if errorlevel 1 (
  del tools\node.zip
  echo   The download was damaged. Start again.
  goto failed
)
rem Unpacked under another name first, so a half-finished copy is never used.
"%SYS%\tar.exe" -xf tools\node.zip -C tools\unpacking
if errorlevel 1 (
  echo   Node.js could not be unpacked. Is the disk full?
  goto failed
)
move "tools\unpacking\node-%VERSION%-win-x64" "%NODE_HOME%" >nul
if errorlevel 1 goto failed
del tools\node.zip
:private
set "PATH=%NODE_HOME%;%PATH%"
:run
node maxnet.mjs %*
if not errorlevel 1 exit /b 0
:failed
if not defined CI pause
exit /b 1
