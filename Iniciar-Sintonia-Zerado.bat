@echo off
rem Zera o Sintonia (pareamento, privacidade, recibos) e liga o servidor do zero.
rem A IA roda no PC pelo Ollama (qwen3.5:4b + nomic-embed-text).
title Sintonia - TV 3.0
cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
  echo [ERRO] Node.js nao encontrado. Instale o Node 24+ e tente de novo.
  pause
  exit /b 1
)

echo [1/4] Fechando servidor anterior na porta 3000...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /r /c:":3000 .*LISTENING"') do (
  taskkill /F /PID %%p >nul 2>&1
)

echo [2/4] Apagando estado salvo (pareamento, privacidade e recibos)...
if exist "data\state.json" del /f /q "data\state.json"

if not exist "node_modules" (
  echo [3/4] Instalando dependencias pela primeira vez...
  call npm install
  if errorlevel 1 (
    echo [ERRO] Falha no npm install.
    pause
    exit /b 1
  )
) else (
  echo [3/4] Dependencias ok.
)

curl -s -m 3 http://127.0.0.1:11434/api/tags >nul 2>&1
if errorlevel 1 (
  echo.
  echo [AVISO] Ollama nao respondeu em 127.0.0.1:11434. Abra o Ollama antes da demo,
  echo         senao o resumo e as perguntas no celular vao falhar.
  echo.
)

echo [4/4] Ligando o Sintonia. A TV abre no navegador em instantes.
echo        Celular: escaneie o QR Code em "Conectar celular" na TV.
echo        Para desligar, feche esta janela ou aperte Ctrl+C.
echo.
start "" cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:3000/tv"
node server\index.js

echo.
echo O servidor parou.
pause
