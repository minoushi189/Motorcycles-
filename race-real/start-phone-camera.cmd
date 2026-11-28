@echo off
REM Demo server + phone camera, with WINDOWS Python: a server inside WSL cannot be reached from the phone.
REM Double-click this file in Explorer (or run it from cmd/PowerShell). Ctrl+C or close the window to stop.
py -3 "%~dp0server.py" --lan
pause
