@echo off
setlocal
cd /d "%~dp0"

py -3.11 --version >nul 2>nul
if errorlevel 1 (
    echo Python 3.11 is required. Install Python 3.11 and enable the Python Launcher.
    pause
    exit /b 1
)

if not exist ".venv\Scripts\python.exe" (
    echo Creating project environment with Python 3.11...
    py -3.11 -m venv .venv
    if errorlevel 1 exit /b 1
)

echo Checking project dependencies...
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 exit /b 1

echo Starting SENTRY backend and dashboard at http://127.0.0.1:8000
".venv\Scripts\python.exe" server.py
