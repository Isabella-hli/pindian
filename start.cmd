@echo off
setlocal
cd /d "%~dp0"

echo [评点] 正在启动本地服务...
if "%PINDIAN_API_KEY%"=="" goto :nokey
goto :ready
:nokey
echo [评点] 提示：未检测到 PINDIAN_API_KEY，页面可打开，但分析任务会提示模型调用失败。
echo         请关闭本窗口，设置环境变量 PINDIAN_API_KEY 后重新运行 start.cmd。
:ready
echo [评点] 启动后请在浏览器打开：http://localhost:5177

where node >nul 2>nul
if %errorlevel%==0 goto :run_node
if exist "D:\Program Files\Qoder\Qoder.exe" goto :run_electron

echo [评点] 未找到 node，也未找到 Qoder 内置 Node（D:\Program Files\Qoder\Qoder.exe）。
echo [评点] 请安装 Node.js 20 或以上版本后重试。
pause
exit /b 1

:run_node
chcp 65001 >nul
node src\server.mjs
goto :done

:run_electron
chcp 65001 >nul
set "ELECTRON_RUN_AS_NODE=1"
"D:\Program Files\Qoder\Qoder.exe" src\server.mjs
goto :done

:done
chcp 936 >nul
echo.
echo [评点] 服务已停止，按任意键关闭窗口。
pause
