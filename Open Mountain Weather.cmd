@echo off
rem Opens Mountain Weather on this PC. Close this window to stop it.
cd /d "%~dp0"
start "" http://localhost:8095/
python -m http.server 8095 --bind 127.0.0.1
