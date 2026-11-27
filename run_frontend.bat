@echo off
echo ===================================================
echo Starting Synthetix Intelligence Streamlit Frontend
echo ===================================================

if exist "venv\Scripts\activate.bat" (
    call venv\Scripts\activate.bat
)

echo Launching Streamlit on http://localhost:8501...
streamlit run frontend/app.py --server.port 8501
pause
