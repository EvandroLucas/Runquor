@echo off
setlocal
cd /d "%~dp0"
call npm ci
if errorlevel 1 goto error
call npm run bundle
if errorlevel 1 goto error
node scripts\copy-installer.mjs
if errorlevel 1 goto error
echo.
echo Instalador gerado na pasta artifacts.
pause
exit /b 0
:error
echo.
echo Nao foi possivel gerar o instalador. Confira a mensagem acima.
pause
exit /b 1
