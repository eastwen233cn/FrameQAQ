@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "runtime=node.exe"
if exist "runtime\node.exe" set "runtime=%cd%\runtime\node.exe"
echo 正在检查本机 8765 和 8767，仅停止当前用户的 Frame 服务。保留 ComfyUI。
"%runtime%" --input-type=module -e "import {recover} from './recover.mjs';await recover()"
if errorlevel 1 (
echo 清理未完成，请保留上面的错误信息。
pause
exit /b 1
)
echo 检查结束，正在启动 Frame 1.1.0-beta.2。
start "" "%SystemRoot%\System32\wscript.exe" "%cd%\Frame.vbs"
timeout /t 5 >nul
