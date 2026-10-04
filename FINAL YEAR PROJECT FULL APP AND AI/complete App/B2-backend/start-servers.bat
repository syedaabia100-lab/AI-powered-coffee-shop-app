@echo off
echo Starting Coffee Shop App Servers...
echo.

echo Starting Frontend Server...
start "Frontend Server" cmd /k "npm run dev"

echo.
echo Starting Backend Server...
start "Backend Server" cmd /k "cd python_code/api && python start_server.py --mode fastapi"

echo.
echo Servers are starting...
echo Frontend: http://localhost:8081 (or similar)
echo Backend: http://localhost:8000
echo.
echo Press any key to exit this window...
pause > nul
