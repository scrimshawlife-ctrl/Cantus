@echo off
setlocal
where python.exe >nul 2>nul
if errorlevel 1 goto try_py
python.exe -B "%~dp0Cantus.pyw"
if not errorlevel 1 exit /b 0
goto failed
:try_py
py -3 -B "%~dp0Cantus.pyw"
if not errorlevel 1 exit /b 0
:failed
echo Could not run Cantus. Check the Python and Tk instructions in Guide.html.
pause
exit /b 1
