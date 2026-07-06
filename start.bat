@echo off
title Diary Companion

echo === Diary Companion Startup ===

echo [1/2] Starting backend...
start "Backend" /d "%~dp0backend" cmd /c C:\Python314\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload

echo [2/2] Starting frontend...
start "Frontend" /d "%~dp0frontend" cmd /c npm run dev

echo.
echo Backend:  http://127.0.0.1:8000/docs
echo Frontend: http://localhost:5173
echo.
pause
