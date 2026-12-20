@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
    echo Virtual environment not found. Running setup first...
    powershell -ExecutionPolicy Bypass -File "%~dp0scripts\setup.ps1"
)
".venv\Scripts\python.exe" run.py %*
pause
