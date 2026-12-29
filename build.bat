@echo off
chcp 65001 >nul
setlocal
pushd "%~dp0" || exit /b 1

echo [1/3] 检查依赖...
where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未找到 Node.js，请先安装 Node 20 或更高版本。
  goto :fail
)
if not exist "node_modules\vite" (
  call npm install --no-audit --no-fund
  if errorlevel 1 goto :fail
)

echo [2/3] 构建插件（后端 index.mjs + WebUI + 组装 dist）...
call npm run build
if errorlevel 1 goto :fail

echo [3/3] 打包 zip...
set "PY="
where python >nul 2>nul && set "PY=python"
if not defined PY (
  where py >nul 2>nul && set "PY=py -3"
)
if not defined PY (
  echo [错误] 未找到 Python 3，请安装 Python 或改用 CI 发布打包。
  goto :fail
)
%PY% pack.py
if errorlevel 1 goto :fail

popd
echo 构建并打包完成，产物在源码根目录的 kz-plugin-puppeteer-v*.zip
exit /b 0

:fail
popd
exit /b 1
