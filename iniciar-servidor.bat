@echo off
setlocal
pushd "%~dp0" || exit /b 1

where npm.cmd >nul 2>&1
if errorlevel 1 (
    echo npm nao encontrado. Instale o Node.js e abra o arquivo novamente.
    pause
    popd
    exit /b 1
)

if not exist "node_modules\.bin\vite.cmd" (
    echo Dependencias ausentes. Execute npm ci nesta pasta e tente novamente.
    pause
    popd
    exit /b 1
)

call npm.cmd run dev -- %*
set "server_exit_code=%errorlevel%"
if not "%server_exit_code%"=="0" pause
popd
exit /b %server_exit_code%
