@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "runtime=node.exe"
if exist "runtime\node.exe" set "runtime=%cd%\runtime\node.exe"
call :check
if not errorlevel 1 goto launch
if exist "runtime\node.exe" (
 echo runtime 中的 Node.js 版本不合适。请更新到 22 或更高版本后重试。
 goto end
)
where winget.exe >nul 2>&1
if errorlevel 1 goto manual
echo 需要 Node.js 22 或更高版本。可使用 Windows 程序包管理器安装 Node.js LTS。
choice /c YN /n /m "安装或升级 Node.js LTS？ [Y/N] "
if "%errorlevel%"=="1" goto install
goto end
:install
winget.exe install --id OpenJS.NodeJS.LTS --exact --source winget
set "PATH=%ProgramFiles%\nodejs;%PATH%"
call :check
if errorlevel 1 goto manual
:launch
echo 正在打开 Frame。请在控制中心选择可信网络。
"%runtime%" boot.mjs --lan
if errorlevel 42 goto old
if errorlevel 1 goto end
exit /b 0
:old
echo 请在旧控制中心退出 Frame，再重试。若无法退出，请使用 Repair-and-Start.cmd。
goto end
:manual
echo 请从 https://nodejs.org/ 安装 Node.js LTS 后重新打开 Start.cmd。
echo 也可将可信的 Node.js 22+ 的 node.exe 放到 runtime 文件夹。
:end
pause
exit /b 1
:check
"%runtime%" -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)" >nul 2>&1
exit /b %errorlevel%
