@echo off
title Catan Online - Servidor Local
cd /d "%~dp0"
set "NODE_EXE=C:\Program Files\nodejs\node.exe"
if not exist "%NODE_EXE%" set "NODE_EXE=node"
start "" http://localhost:3000
"%NODE_EXE%" server.js
pause
