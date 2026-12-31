@echo off
setlocal EnableExtensions DisableDelayedExpansion
title MM Frota - Simulacao privada Supabase
cd /d "%~dp0"
echo MM FROTA - SIMULACAO PRIVADA DA MIGRACAO
echo Apenas le a copia criptografada ja existente no computador.
echo Nao acessa Firebase, Supabase, GitHub ou qualquer servico externo.
echo Nenhuma alteracao real. A senha e digitada aqui, nunca no chat.
set "BACKUP_DIR=%LOCALAPPDATA%\MMFrotaBackups"
set "BACKUP="
for /f "delims=" %%F in ('dir /b /o-d "%BACKUP_DIR%\*.mmfb" 2^>nul') do if not defined BACKUP set "BACKUP=%%F"
if not defined BACKUP goto error
set "MM_FROTA_BACKUP_FILE=%BACKUP_DIR%\%BACKUP%"
echo Copia selecionada: %BACKUP%
node scripts\backup-local.mjs --supabase-preflight
if errorlevel 1 goto error
echo.
echo Etapa privada concluida. Avise o responsavel pela migracao.
pause
exit /b 0
:error
echo.
echo Conferencia interrompida. O arquivo original esta preservado.
pause
exit /b 1
