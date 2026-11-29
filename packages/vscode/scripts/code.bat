@echo off
setlocal

title VSCode Dev

node "%~dp0start.mts" %*
exit /b %errorlevel%
