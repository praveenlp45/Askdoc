@echo off
echo ===================================================
echo Starting Synthetix Intelligence FastAPI Backend
echo ===================================================

if not exist "venv" (
    echo Creating virtual environment...
    python -m venv venv
)

echo Activating virtual environment...
call venv\Scripts\activate.bat

echo Installing dependencies...
pip install -r requirements.txt

echo Starting Uvicorn Server on http://localhost:8000...
uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
pause
