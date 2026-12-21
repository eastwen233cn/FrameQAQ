@echo off
cd /d "%~dp0"
set "runtime=node.exe"
if exist "runtime\node.exe" set "runtime=%cd%\runtime\node.exe"
chcp 65001 >nul
"%runtime%" --version
if errorlevel 1 (
 echo 未找到 Node.js。请安装 Node.js 22 或更高版本，或将 node.exe 放入 runtime 目录。
 pause
 exit /b 1
)
"%runtime%" -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)"
if errorlevel 1 echo 当前 Node.js 版本较旧，建议升级至 22 或更高版本。
"%runtime%" boot.mjs --lan
pause
