@echo off
setlocal

title VSCode Dev

node "%~dp0start.ts" %*
exit /b %errorlevel%
