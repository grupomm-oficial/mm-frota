@echo off
setlocal EnableExtensions DisableDelayedExpansion
title MM Frota - Importacao local privada PostgreSQL
cd /d "%~dp0"
echo MM FROTA - IMPORTACAO E VALIDACAO PRIVADA
echo A copia sera lida do backup criptografado existente.
echo O ensaio grava uma instancia PostgreSQL separada, restrita a este computador.
echo O cluster temporario sera removido ao final; o backup original nao sera alterado.
echo Nao abre conexao com Supabase, GitHub, Vercel ou Firestore.
echo Nenhuma senha de colaborador sera solicitada.
set "MM_FROTA_PG_BIN="
if exist "%ProgramFiles%\PostgreSQL\17\bin\postgres.exe" set "MM_FROTA_PG_BIN=%ProgramFiles%\PostgreSQL\17\bin"
if not defined MM_FROTA_PG_BIN for /f "delims=" %%P in ('where postgres.exe 2^>nul') do if not defined MM_FROTA_PG_BIN set "MM_FROTA_PG_BIN=%%~dpP"
if not defined MM_FROTA_PG_BIN goto no_pg
set "BACKUP_DIR=%LOCALAPPDATA%\MMFrotaBackups"
set "BACKUP="
for /f "delims=" %%F in ('dir /b /o-d "%BACKUP_DIR%\*.mmfb" 2^>nul') do if not defined BACKUP set "BACKUP=%%F"
if not defined BACKUP goto error
set "MM_FROTA_BACKUP_FILE=%BACKUP_DIR%\%BACKUP%"
echo.
echo A conferencia opcional de contas le metadados do Firebase Authentication,
echo sem redefinir senhas, alterar claims, criar usuarios ou fazer login.
choice /C SN /N /M "Autoriza essa consulta SOMENTE DE LEITURA ao Firebase Auth? [S/N] "
set "AUTH_FLAG="
if not errorlevel 2 set "AUTH_FLAG=--read-only-auth-check"
node --import tsx scripts\backup-local.mjs --supabase-private-import %AUTH_FLAG%
if errorlevel 1 goto error
echo.
echo ENSAIO LOCAL CONCLUIDO. Avise o responsavel pela migracao.
pause
exit /b 0
:no_pg
echo PostgreSQL 17 nao localizado. Instale a versao 17 para Windows e reabra este arquivo.
goto error
:error
echo Ensaio interrompido. O backup original e a producao estao preservados.
pause
exit /b 1
