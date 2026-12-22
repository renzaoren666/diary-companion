@echo off
setlocal
title Diary Companion

echo === Diary Companion Startup ===

set "VENV_PY=%~dp0.venv\Scripts\python.exe"

if not exist "%VENV_PY%" (
  echo [ERROR] Python virtual environment not found:
  echo         %VENV_PY%
  echo.
  echo Create it once with Python 3.11+:
  echo   py -3 -m venv .venv
  echo   .venv\Scripts\python.exe -m pip install -r backend\requirements.txt
  echo.
  pause
  exit /b 1
)

"%VENV_PY%" -c "import fastapi, uvicorn, openai, aiosqlite, pydantic_settings, sentence_transformers, sqlite_vec" >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Backend dependencies are missing or the virtual environment is broken.
  echo.
  echo Rebuild it with:
  echo   rmdir /s /q .venv
  echo   py -3 -m venv .venv
  echo   .venv\Scripts\python.exe -m pip install -r backend\requirements.txt
  echo.
  pause
  exit /b 1
)

echo [1/2] Starting backend on http://127.0.0.1:8000 ...
start "Backend" /d "%~dp0backend" cmd /k ""%VENV_PY%" -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload"

echo [2/2] Starting frontend on http://localhost:5173 ...
start "Frontend" /d "%~dp0frontend" cmd /k "npm run dev"

echo.
echo Backend:  http://127.0.0.1:8000/docs
echo Frontend: http://localhost:5173
echo.
pause
