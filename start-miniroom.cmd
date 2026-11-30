@echo off
setlocal
pushd "%~dp0" || goto :failed

set "step=Node.js 24 check"
node -e "process.exit(process.versions.node.split('.')[0] === '24' ? 0 : 1)"
if errorlevel 1 (
  echo Install Node.js 24.x and open this file again.
  goto :failed
)

set "step=npm.cmd ci"
echo [1/3] %step%
call npm.cmd ci
if errorlevel 1 goto :failed

set "step=npm.cmd run db:setup"
echo [2/3] %step%
call npm.cmd run db:setup
if errorlevel 1 goto :failed

set "step=npm.cmd start"
echo [3/3] %step%
call npm.cmd start
if errorlevel 1 goto :failed
popd
exit /b 0

:failed
echo Setup stopped: %step%
pause
exit /b 1
